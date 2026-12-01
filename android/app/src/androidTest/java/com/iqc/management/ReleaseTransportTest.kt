package com.iqc.management

import android.content.pm.ApplicationInfo
import android.security.NetworkSecurityPolicy
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.*
import org.json.JSONObject
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

@RunWith(AndroidJUnit4::class)
class ReleaseTransportTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val session = Session.get(context)
    private val args = InstrumentationRegistry.getArguments()
    private var previousServer: String? = null
    @Before fun configure() {
        assertFalse("Run this against the release variant", context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        previousServer = session.prefs.getString("server", null)
        session.prefs.edit().putString("server", args.getString("serverUrl", "https://10.0.2.2:3444")).commit()
    }
    @After fun restore() { session.clear();session.prefs.edit().putString("server",previousServer).commit() }
    @Test fun trustedTlsLoginEncryptedSessionRefreshAndWss() {
        session.request("/api/v1/health","GET",JSONObject(),byteArrayOf()).use { assertEquals(200,it.code) }
        val body=JSONObject().put("username","warehouse").put("password","UiTestPass!123").toString().toByteArray()
        session.request("/api/v1/auth/login","POST",JSONObject(),body).use { response ->
            assertEquals(200,response.code);session.saveTokens(JSONObject(response.body!!.string()).getJSONObject("data"))
        }
        val first=session.accessToken();assertTrue(first.isNotEmpty())
        assertFalse(session.prefs.getString("session","")!!.contains(first))
        assertEquals(200,session.refresh().getInt("status"));assertNotEquals(first,session.accessToken())
        val received=CountDownLatch(1);var failure:Throwable?=null
        val socket=session.client.newWebSocket(Request.Builder().url(session.baseUrl().replaceFirst("https://","wss://")+"/api/v1/events").build(),object:WebSocketListener(){
            override fun onOpen(webSocket:WebSocket,response:Response){webSocket.send(JSONObject().put("type","auth").put("token",session.accessToken()).toString())}
            override fun onMessage(webSocket:WebSocket,text:String){if(JSONObject(text).optString("type")=="notifications")received.countDown()}
            override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?){failure=t;received.countDown()}
        })
        try{assertTrue("WSS must respond",received.await(10,TimeUnit.SECONDS));failure?.let{throw AssertionError("WSS failed",it)}}finally{socket.close(1000,"test complete")}
        session.request("/api/v1/auth/logout","POST",JSONObject().put("authorization","Bearer "+session.accessToken()),"{}".toByteArray()).use { assertEquals(200,it.code) }
    }
    @Test fun releaseRejectsCleartext() {
        assertFalse(NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted("10.0.2.2"))
        session.prefs.edit().putString("server","http://10.0.2.2:3121").commit()
        try{session.request("/api/v1/health","GET",JSONObject(),byteArrayOf()).close();fail("Cleartext was accepted")}
        catch(error:java.io.IOException){assertTrue(error.message.orEmpty().contains("CLEARTEXT",ignoreCase=true))}
    }
    @Test fun releaseRejectsUntrustedCertificate() { assertTlsRejected(args.getString("untrustedUrl","https://10.0.2.2:3445")!!) }
    @Test fun releaseRejectsWrongHostname() { assertTlsRejected(args.getString("wrongHostUrl","https://10.0.2.2:3446")!!) }
    private fun assertTlsRejected(url:String){
        session.prefs.edit().putString("server",url).commit()
        try{session.request("/api/v1/health","GET",JSONObject(),byteArrayOf()).close();fail("Invalid TLS identity was accepted")}
        catch(error:java.io.IOException){assertTrue("Must fail certificate validation: $error",error is SSLException)}
    }
}
