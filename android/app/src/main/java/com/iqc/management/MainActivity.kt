package com.iqc.management
import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.*
import android.provider.MediaStore
import android.util.Base64
import android.view.*
import android.webkit.*
import android.widget.*
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import com.google.zxing.integration.android.IntentIntegrator
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class MainActivity:Activity() {
    private lateinit var web:WebView
    private lateinit var scanner:ScannerAdapter
    private val session by lazy {Session.get(this)}
    private val executor=Executors.newFixedThreadPool(3)
    private var chooser:ValueCallback<Array<Uri>>?=null
    private var cameraUri:Uri?=null
    private val updates=object:BroadcastReceiver(){override fun onReceive(c:Context,i:Intent){val payload=i.getStringExtra("payload")?:return;js("window.dispatchEvent(new CustomEvent('iqc:nativeNotifications',{detail:$payload}));")}}
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        web=WebView(this);web.setBackgroundColor(Color.WHITE);setContentView(web)
        window.decorView.setOnApplyWindowInsetsListener { view,insets ->
            if(Build.VERSION.SDK_INT>=30){val bars=insets.getInsets(WindowInsets.Type.systemBars());view.setPadding(bars.left,bars.top,bars.right,bars.bottom)}
            insets
        }
        web.settings.apply{javaScriptEnabled=true;domStorageEnabled=true;allowFileAccess=false;allowContentAccess=false;mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW;textZoom=100}
        if(BuildConfig.DEBUG)WebView.setWebContentsDebuggingEnabled(true)
        val loader=WebViewAssetLoader.Builder().addPathHandler("/",WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.webViewClient=object:WebViewClient(){
            override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest):WebResourceResponse? {
                if(request.url.host!="appassets.androidplatform.net")return WebResourceResponse("text/plain","UTF-8",403,"Forbidden",emptyMap(),"".byteInputStream())
                return loader.shouldInterceptRequest(request.url)
            }
            override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest)=request.url.host!="appassets.androidplatform.net"
            override fun onPageFinished(view:WebView,url:String){val language=session.prefs.getString("locale","")!!;if(language.isNotEmpty())js("localStorage.setItem('iqc.locale',${JSONObject.quote(language)});");handleIntent(intent)}
        }
        web.webChromeClient=object:WebChromeClient(){
            override fun onJsAlert(view:WebView,url:String,message:String,result:JsResult):Boolean {AlertDialog.Builder(this@MainActivity).setMessage(message).setPositiveButton(android.R.string.ok){_,_->result.confirm()}.setOnCancelListener{result.cancel()}.show();return true}
            override fun onJsConfirm(view:WebView,url:String,message:String,result:JsResult):Boolean {AlertDialog.Builder(this@MainActivity).setMessage(message).setPositiveButton(android.R.string.ok){_,_->result.confirm()}.setNegativeButton(android.R.string.cancel){_,_->result.cancel()}.setOnCancelListener{result.cancel()}.show();return true}
            override fun onShowFileChooser(view:WebView,callback:ValueCallback<Array<Uri>>,params:FileChooserParams):Boolean {
                chooser?.onReceiveValue(null);chooser=callback
                val pick=Intent(Intent.ACTION_GET_CONTENT).apply{type="image/*";addCategory(Intent.CATEGORY_OPENABLE)}
                val intents=mutableListOf<Intent>()
                if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED){val folder=File(cacheDir,"photos").apply{mkdirs()};val file=File.createTempFile("iqc-",".jpg",folder);cameraUri=FileProvider.getUriForFile(this@MainActivity,"$packageName.files",file);val capture=Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,cameraUri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION);if(capture.resolveActivity(packageManager)!=null)intents.add(capture)}else requestPermissions(arrayOf(Manifest.permission.CAMERA),102)
                try{startActivityForResult(Intent.createChooser(pick,getString(R.string.choose_photo)).putExtra(Intent.EXTRA_INITIAL_INTENTS,intents.toTypedArray()),103)}catch(_:Exception){chooser?.onReceiveValue(null);chooser=null};return true
            }
        }
        web.addJavascriptInterface(Bridge(),"IqcAndroid")
        scanner=ScannerAdapter(this){value->scanResult(value)}
        ContextCompat.registerReceiver(this,updates,IntentFilter("$packageName.NOTIFICATIONS"),ContextCompat.RECEIVER_NOT_EXPORTED)
        web.loadUrl("https://appassets.androidplatform.net/index.html")
        if(session.baseUrl().isEmpty())Handler(mainLooper).post{showSettings()}
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),101)
    }
    override fun onResume(){super.onResume();if(::scanner.isInitialized)scanner.start();if(session.accessToken().isNotEmpty())startReminders()}
    override fun onPause(){scanner.stop();super.onPause()}
    override fun onDestroy(){scanner.stop();unregisterReceiver(updates);web.removeJavascriptInterface("IqcAndroid");web.destroy();executor.shutdown();super.onDestroy()}
    override fun onNewIntent(value:Intent){super.onNewIntent(value);intent=value;handleIntent(value)}
    private fun handleIntent(value:Intent){val orderId=value.getStringExtra("orderId")?:return;intent.removeExtra("orderId");js("window.dispatchEvent(new CustomEvent('iqc:openOrder',{detail:${JSONObject.quote(orderId)}}));")}
    private fun js(source:String){runOnUiThread{if(!isDestroyed)web.evaluateJavascript(source,null)}}
    private fun scanResult(value:String){js("window.dispatchEvent(new CustomEvent('iqc:nativeScan',{detail:${JSONObject.quote(value)}}));")}
    private fun scan(){if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){requestPermissions(arrayOf(Manifest.permission.CAMERA),102);Toast.makeText(this,R.string.scan_permission,Toast.LENGTH_LONG).show();return};IntentIntegrator(this).setPrompt(getString(R.string.scan_prompt)).setBeepEnabled(true).setOrientationLocked(false).initiateScan()}
    private fun startReminders(){if(!session.prefs.getBoolean("background",true))return;try{ContextCompat.startForegroundService(this,Intent(this,NotificationService::class.java));SyncWorker.schedule(this)}catch(_:Exception){SyncWorker.schedule(this)}}
    private fun showSettings(){
        val view=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(40,16,40,8)}
        fun field(label:Int,value:String)=EditText(this).apply{hint=getString(label);setText(value);minHeight=64;view.addView(this)}
        view.addView(TextView(this).apply{text=getString(R.string.server_changed);setPadding(0,0,0,16)})
        val server=field(R.string.server_url,session.baseUrl());val action=field(R.string.scan_action,session.prefs.getString("scan_action","")!!);val extra=field(R.string.scan_extra,session.prefs.getString("scan_extra","barcode_string")!!)
        val background=Switch(this).apply{text=getString(R.string.background);isChecked=session.prefs.getBoolean("background",true);view.addView(this)}
        val dialog=AlertDialog.Builder(this).setTitle(R.string.native_settings).setView(view).setPositiveButton(R.string.save,null).setNegativeButton(R.string.cancel,null).create()
        dialog.setOnShowListener {dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener{
            val value=server.text.toString().trim().trimEnd('/');val uri=Uri.parse(value)
            if(uri.host.isNullOrEmpty()||uri.userInfo!=null||!uri.query.isNullOrEmpty()||!uri.fragment.isNullOrEmpty()||(!uri.path.isNullOrEmpty()&&uri.path!="/")||(uri.scheme!="https"&&!(BuildConfig.DEBUG&&uri.scheme=="http"))){server.error=getString(R.string.invalid_url);return@setOnClickListener}
            val changed=value!=session.baseUrl();if(changed){session.clear();stopService(Intent(this,NotificationService::class.java));web.clearCache(true);web.evaluateJavascript("sessionStorage.clear();localStorage.removeItem('iqc.session');",null)}
            session.prefs.edit().putString("server",value).putString("scan_action",action.text.toString().trim()).putString("scan_extra",extra.text.toString().trim()).putBoolean("background",background.isChecked).apply();scanner.start()
            if(!background.isChecked)stopService(Intent(this,NotificationService::class.java)) else if(session.accessToken().isNotEmpty())startReminders()
            dialog.dismiss();if(changed)web.reload()
        }};dialog.show()
    }
    @Deprecated("Legacy scanner activity uses activity result")
    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){super.onActivityResult(requestCode,resultCode,data);if(requestCode==103){chooser?.onReceiveValue(if(resultCode==RESULT_OK)arrayOf(data?.data?:cameraUri?:return)else null);chooser=null;return};val result=IntentIntegrator.parseActivityResult(requestCode,resultCode,data);if(result?.contents!=null)scanResult(result.contents)}
    inner class Bridge {
        @JavascriptInterface fun scan(){runOnUiThread{this@MainActivity.scan()}}
        @JavascriptInterface fun settings(){runOnUiThread{showSettings()}}
        @JavascriptInterface fun setLocale(value:String){if(value in listOf("zh-CN","en","th"))session.prefs.edit().putString("locale",value).apply()}
        @JavascriptInterface fun connectNotifications(){runOnUiThread{startReminders()};executor.execute{try{session.request("/api/v1/notifications?pageSize=1","GET",JSONObject().put("authorization","Bearer "+session.accessToken()),byteArrayOf()).use{response->if(response.isSuccessful){val data=JSONObject(response.body!!.string()).getJSONObject("data");Notifications.broadcast(this@MainActivity,JSONObject().put("unread",data.optInt("unread")).put("connection",if(NotificationService.connected)"connected" else "connecting"))}}}catch(_:Exception){Notifications.broadcast(this@MainActivity,JSONObject().put("connection","offline"))}}}
        @JavascriptInterface fun offlineIdentity():String=session.tokens().optJSONObject("user")?.toString()?:"null"
        @JavascriptInterface fun http(callbackId:String,path:String,method:String,headers:String,body:String){
            if(callbackId.length>80||body.length>8*1024*1024)return
            executor.execute {val result=try{
                if(path=="/api/v1/auth/refresh")session.refresh() else session.request(path,method,JSONObject(headers),Base64.decode(body,Base64.NO_WRAP)).use { response ->
                    val bytes=response.body?.bytes()?:byteArrayOf();if(response.isSuccessful&&path=="/api/v1/auth/login"){session.saveTokens(JSONObject(String(bytes)).getJSONObject("data"));runOnUiThread{startReminders()}}
                    if(response.isSuccessful&&(path=="/api/v1/auth/logout"||path=="/api/v1/auth/password")){session.clear();stopService(Intent(this@MainActivity,NotificationService::class.java))}
                    val responseHeaders=JSONObject();response.header("Content-Type")?.let{responseHeaders.put("content-type",it)}
                    JSONObject().put("status",response.code).put("body",Base64.encodeToString(bytes,Base64.NO_WRAP)).put("headers",responseHeaders)
                }
            }catch(_:Exception){JSONObject().put("error","error.network")}
            js("window._iqcHttpResult?.(${JSONObject.quote(callbackId)},${JSONObject.quote(result.toString())});")}
        }
    }
}
