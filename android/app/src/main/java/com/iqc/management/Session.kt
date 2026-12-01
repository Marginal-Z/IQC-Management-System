package com.iqc.management

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class Session private constructor(private val context: Context) {
    val prefs = context.getSharedPreferences("iqc.device", Context.MODE_PRIVATE)
    val client = OkHttpClient.Builder().connectTimeout(12,TimeUnit.SECONDS).readTimeout(30,TimeUnit.SECONDS).callTimeout(40,TimeUnit.SECONDS).followRedirects(false).build()
    private val key: SecretKey by lazy {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("iqc.session",null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("iqc.session",KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    @Synchronized fun tokens(): JSONObject { return try {
        val raw=prefs.getString("session",null) ?: return JSONObject()
        val parts=raw.split(":"); val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)))
        JSONObject(String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),Charsets.UTF_8))
    } catch (_:Exception) { JSONObject() } }
    @Synchronized fun saveTokens(value:JSONObject) {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key)
        val raw=Base64.encodeToString(cipher.iv,Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(value.toString().toByteArray(Charsets.UTF_8)),Base64.NO_WRAP)
        prefs.edit().putString("session",raw).apply()
    }
    @Synchronized fun clear(){prefs.edit().remove("session").apply()}
    fun baseUrl()=prefs.getString("server",BuildConfig.SERVER_ORIGIN)!!.trimEnd('/')
    fun accessToken()=tokens().optString("accessToken")
    fun request(path:String,method:String,headers:JSONObject,bytes:ByteArray):Response {
        require(path.startsWith("/api/v1/")&&!path.contains("..")&&!path.contains('\\'))
        val base=baseUrl();require(base.isNotEmpty())
        val builder=Request.Builder().url(base+path).header("X-Client-Type","android")
        for(key in headers.keys())if(key.lowercase() !in setOf("host","origin","cookie","x-client-type","connection"))builder.header(key,headers.getString(key))
        val contentType=headers.optString("content-type",headers.optString("Content-Type","application/json"))
        val body=if(method=="GET"||method=="HEAD")null else bytes.toRequestBody(contentType.toMediaType())
        return client.newCall(builder.method(method,body).build()).execute()
    }
    @Synchronized fun refresh():JSONObject {
        val value=tokens();val refresh=value.optString("refreshToken");if(refresh.isEmpty())return JSONObject().put("error","error.unauthorized")
        val body=JSONObject().put("refreshToken",refresh).toString().toByteArray()
        return request("/api/v1/auth/refresh","POST",JSONObject().put("content-type","application/json"),body).use { response ->
            val raw=response.body?.string()?:"{}";val result=JSONObject(raw)
            if(response.isSuccessful)saveTokens(result.getJSONObject("data")) else if(response.code==401)clear()
            JSONObject().put("status",response.code).put("body",Base64.encodeToString(raw.toByteArray(),Base64.NO_WRAP)).put("headers",JSONObject().put("content-type","application/json"))
        }
    }
    companion object {
        @Volatile private var instance:Session?=null
        fun get(context:Context):Session=instance?:synchronized(this){instance?:Session(context.applicationContext).also{instance=it}}
    }
}
