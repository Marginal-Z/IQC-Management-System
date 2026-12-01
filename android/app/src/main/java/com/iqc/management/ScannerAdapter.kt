package com.iqc.management
import android.content.*
import androidx.core.content.ContextCompat

/** Normalizes OEM Intent output. Keyboard wedge output is handled by the bundled UI. */
class ScannerAdapter(private val context:Context,private val onScan:(String)->Unit) {
    private var registered=false
    private val receiver=object:BroadcastReceiver(){override fun onReceive(c:Context,i:Intent){
        val prefs=Session.get(c).prefs;val field=prefs.getString("scan_extra","barcode_string")!!
        val raw=i.getStringExtra(field)?:i.getByteArrayExtra(field)?.toString(Charsets.UTF_8)?:return
        val value=raw.trim().take(4000);if(value.isNotEmpty())onScan(value)
    }}
    fun start(){stop();val action=Session.get(context).prefs.getString("scan_action","")!!;if(action.isEmpty())return;ContextCompat.registerReceiver(context,receiver,IntentFilter(action),ContextCompat.RECEIVER_EXPORTED);registered=true}
    fun stop(){if(registered){context.unregisterReceiver(receiver);registered=false}}
}
