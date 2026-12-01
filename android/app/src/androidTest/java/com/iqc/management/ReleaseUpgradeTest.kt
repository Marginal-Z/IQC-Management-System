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
            assertEquals("upgrade-fixture-token",session.accessToken())
            // Instrumentation can finish without an Activity lifecycle transition.
            // Flush the fixture before the installer kills the target process.
            assertTrue(session.prefs.edit().putBoolean("upgrade.test.flushed",true).commit())
        }else{
            assertEquals("iqc-upgrade-fixture",session.prefs.getString("upgrade.test.marker",null))
            assertNotNull("Encrypted session was not persisted",session.prefs.getString("session",null))
            if(args.getString("upgradePhase")=="verify")assertTrue(version>session.prefs.getInt("upgrade.test.version",Int.MAX_VALUE))
            assertEquals("upgrade-fixture-token",session.accessToken())
            assertEquals("upgrade-fixture-user",session.tokens().getJSONObject("user").getString("id"))
            if(args.getString("upgradePhase")=="verify"){
                session.clear();session.prefs.edit().remove("upgrade.test.marker").remove("upgrade.test.version").remove("upgrade.test.flushed").commit()
            }
        }
    }
}
