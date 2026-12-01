package com.iqc.management
import android.app.*
import android.content.*
import android.content.res.Configuration
import android.os.*
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.*
import okhttp3.*
import org.json.JSONObject
import java.time.Instant
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.min

object Notifications {
    private fun localized(context:Context):Context {
        val language=Session.get(context).prefs.getString("locale",null)?:return context
        val config=Configuration(context.resources.configuration);config.setLocale(Locale.forLanguageTag(language));return context.createConfigurationContext(config)
    }
    fun channels(context:Context){val c=localized(context);val manager=context.getSystemService(NotificationManager::class.java);manager.createNotificationChannel(NotificationChannel("iqc.connection",c.getString(R.string.channel_service),NotificationManager.IMPORTANCE_LOW));manager.createNotificationChannel(NotificationChannel("iqc.messages",c.getString(R.string.channel_messages),NotificationManager.IMPORTANCE_HIGH))}
    fun openIntent(context:Context,orderId:String?=null):PendingIntent {
        val intent=Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP);if(orderId!=null)intent.putExtra("orderId",orderId)
        return PendingIntent.getActivity(context,orderId?.hashCode()?:0,intent,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    fun connection(context:Context,reconnect:Boolean=false):Notification{channels(context);val c=localized(context);return NotificationCompat.Builder(context,"iqc.connection").setSmallIcon(R.drawable.ic_notification).setContentTitle(c.getString(R.string.service_title)).setContentText(c.getString(if(reconnect)R.string.reconnect_text else R.string.service_text)).setContentIntent(openIntent(context)).setOngoing(!reconnect).build()}
    fun show(context:Context,data:JSONObject){
        channels(context);val session=Session.get(context);val account=session.tokens().optJSONObject("user")?.optString("id")?:return
        val key="seen.$account.${session.baseUrl().hashCode()}";val seen=session.prefs.getStringSet(key,emptySet())!!.toMutableSet();val messages=data.optJSONArray("messages")?:return;val c=localized(context)
        for(i in 0 until messages.length()){val message=messages.getJSONObject(i);val id=message.getString("id");if(id in seen)continue
            val resource=when(message.optString("type")){"new_order"->R.string.new_order;"overdue"->R.string.overdue;"escalation"->R.string.escalation;"assigned"->R.string.assigned;"judgment"->R.string.judgment;"approval_requested"->R.string.approval_requested;"approval_result"->R.string.approval_result;else->R.string.service_title}
            val notification=NotificationCompat.Builder(context,"iqc.messages").setSmallIcon(R.drawable.ic_notification).setContentTitle(c.getString(resource)).setContentText(c.getString(R.string.message_body)).setContentIntent(openIntent(context,message.optString("orderId"))).setAutoCancel(true).build()
            notification.extras.putString("iqc.messageId",id)
            try{NotificationManagerCompat.from(context).notify(id.hashCode(),notification);seen.add(id)}catch(_:SecurityException){/* Unread messages remain persisted on the server. */}
        }
        session.prefs.edit().putStringSet(key,seen.toList().takeLast(2000).toSet()).apply()
        if(data.optInt("unread",-1)==messages.length()){val current=(0 until messages.length()).map{messages.getJSONObject(it).getString("id")}.toSet();val manager=context.getSystemService(NotificationManager::class.java);for(notification in manager.activeNotifications){val messageId=notification.notification.extras.getString("iqc.messageId");if(messageId!=null&&messageId !in current)manager.cancel(notification.id)}}
    }
    fun broadcast(context:Context,data:JSONObject){context.sendBroadcast(Intent("${context.packageName}.NOTIFICATIONS").setPackage(context.packageName).putExtra("payload",data.toString()))}
}
class NotificationService:Service(){
    companion object {@Volatile var connected=false}
    private val session by lazy{Session.get(this)}
    private val executor=Executors.newSingleThreadScheduledExecutor()
    private var socket:WebSocket?=null
    @Volatile private var stopped=false
    @Volatile private var connecting=false
    private var attempt=0
    override fun onBind(intent:Intent?):IBinder?=null
    override fun onCreate(){super.onCreate();startForeground(1,Notifications.connection(this))}
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        if(session.accessToken().isEmpty()||!session.prefs.getBoolean("background",true)){stopSelf();return START_NOT_STICKY}
        if(!connecting&&socket==null){connecting=true;executor.execute{connect()}}
        return START_STICKY
    }
    private fun connect(){
        if(stopped)return
        try {
            val tokens=session.tokens();val expires=tokens.optString("expiresAt");if(expires.isEmpty()||Instant.parse(expires).toEpochMilli()<System.currentTimeMillis()+30000)session.refresh()
            if(session.accessToken().isEmpty()){stopSelf();return}
            val url=session.baseUrl().replaceFirst("https://","wss://").replaceFirst("http://","ws://")+"/api/v1/events"
            socket=session.client.newWebSocket(Request.Builder().url(url).header("Authorization","Bearer "+session.accessToken()).build(),object:WebSocketListener(){
                override fun onOpen(ws:WebSocket,response:Response){connected=true;connecting=false;attempt=0;Notifications.broadcast(this@NotificationService,JSONObject().put("connection","connected"))}
                override fun onMessage(ws:WebSocket,text:String){try{val data=JSONObject(text);Notifications.show(this@NotificationService,data);Notifications.broadcast(this@NotificationService,data.put("connection","connected"))}catch(_:Exception){}}
                override fun onClosing(ws:WebSocket,code:Int,reason:String){ws.close(code,reason)}
                override fun onClosed(ws:WebSocket,code:Int,reason:String){retry()}
                override fun onFailure(ws:WebSocket,t:Throwable,response:Response?){response?.close();retry()}
            })
        }catch(_:Exception){retry()}
    }
    private fun retry(){connected=false;if(stopped)return;socket=null;connecting=true;Notifications.broadcast(this,JSONObject().put("connection","offline"));val seconds=min(60L,2L shl min(attempt++,5));executor.schedule({connect()},seconds,TimeUnit.SECONDS)}
    override fun onTimeout(startId:Int,fgsType:Int){SyncWorker.schedule(this);try{NotificationManagerCompat.from(this).notify(2,Notifications.connection(this,true))}catch(_:SecurityException){};stopSelf()}
    override fun onDestroy(){connected=false;stopped=true;socket?.cancel();executor.shutdownNow();Notifications.broadcast(this,JSONObject().put("connection","offline"));super.onDestroy()}
}
class SyncWorker(context:Context,params:WorkerParameters):Worker(context,params){
    override fun doWork():Result {
        val session=Session.get(applicationContext);if(!session.prefs.getBoolean("background",true)||session.accessToken().isEmpty())return Result.success()
        return try{session.refresh();if(session.accessToken().isEmpty())return Result.success();session.request("/api/v1/notifications?pageSize=100","GET",JSONObject().put("authorization","Bearer "+session.accessToken()),byteArrayOf()).use{response->
            if(!response.isSuccessful)return Result.retry();val data=JSONObject(response.body!!.string()).getJSONObject("data");val unread=org.json.JSONArray();val items=data.getJSONArray("items");for(i in 0 until items.length()){val item=items.getJSONObject(i);if(item.isNull("readAt"))unread.put(item)};Notifications.show(applicationContext,JSONObject().put("messages",unread));Result.success()
        }}catch(_:Exception){Result.retry()}
    }
    companion object{fun schedule(context:Context){val work=PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build();WorkManager.getInstance(context).enqueueUniquePeriodicWork("iqc.reminders",ExistingPeriodicWorkPolicy.KEEP,work)}}
}
class BootReceiver:BroadcastReceiver(){override fun onReceive(context:Context,intent:Intent){if(intent.action!=Intent.ACTION_BOOT_COMPLETED)return;val session=Session.get(context);if(!session.prefs.getBoolean("background",true)||session.accessToken().isEmpty())return;SyncWorker.schedule(context)
    if(Build.VERSION.SDK_INT<35){try{androidx.core.content.ContextCompat.startForegroundService(context,Intent(context,NotificationService::class.java))}catch(_:Exception){}}
    else{try{NotificationManagerCompat.from(context).notify(2,Notifications.connection(context,true))}catch(_:SecurityException){}}
}}
