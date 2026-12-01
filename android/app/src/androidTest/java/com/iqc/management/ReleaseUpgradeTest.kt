package com.iqc.management

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Test
import org.junit.Assume.assumeTrue
import org.junit.Assert.*
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReleaseUpgradeTest {
    @Test fun signedUpgradePreservesPreferencesAndKeystoreIdentity() {
        val args=InstrumentationRegistry.getArguments();assumeTrue(args.containsKey("upgradePhase"))
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val session=Session.get(context)
        @Suppress("DEPRECATION") val version=context.packageManager.getPackageInfo(context.packageName,0).versionCode
        if(args.getString("upgradePhase")=="prepare"){
            session.prefs.edit().putString("upgrade.test.marker","iqc-upgrade-fixture").putInt("upgrade.test.version",version).commit()
            session.saveTokens(JSONObject().put("accessToken","upgrade-fixture-token").put("refreshToken","upgrade-fixture-refresh").put("user",JSONObject().put("id","upgrade-fixture-user")))
            assertFalse(session.prefs.getString("session","")!!.contains("upgrade-fixture-token"))
        }else{
            assertEquals("iqc-upgrade-fixture",session.prefs.getString("upgrade.test.marker",null))
            assertTrue(version>session.prefs.getInt("upgrade.test.version",Int.MAX_VALUE))
            assertEquals("upgrade-fixture-token",session.accessToken())
            assertEquals("upgrade-fixture-user",session.tokens().getJSONObject("user").getString("id"))
            session.clear();session.prefs.edit().remove("upgrade.test.marker").remove("upgrade.test.version").commit()
        }
    }
}
