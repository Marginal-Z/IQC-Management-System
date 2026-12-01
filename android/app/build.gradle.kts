import java.util.Properties
import java.net.URI

plugins { id("com.android.application") }
val releaseVersion = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }
val serverProfile = groovy.json.JsonSlurper().parse(rootProject.file("../config/local-server.json")) as Map<*, *>
val serverOrigin = serverProfile["origin"].toString()
val localSigning = providers.gradleProperty("iqcLocalSigning").orNull == "true"
require(URI(serverOrigin).let { it.scheme == "https" && it.host != null && it.userInfo == null && it.rawQuery == null && it.fragment == null && it.path.isNullOrEmpty() }) { "A plain HTTPS server origin is required." }
android {
    namespace = "com.iqc.management"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.iqc.management"
        minSdk = 26
        targetSdk = 36
        versionCode = releaseVersion.getProperty("versionCode").toInt()
        versionName = releaseVersion.getProperty("versionName")
        buildConfigField("String", "SERVER_ORIGIN", "\"$serverOrigin\"")
        manifestPlaceholders["cleartext"] = "false"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    if (localSigning) {
        val credentials = groovy.json.JsonSlurper().parse(rootProject.file("../.secrets/signing/credentials.json")) as Map<*, *>
        signingConfigs.create("localProduction") {
            storeFile = rootProject.file("../.secrets/signing/iqc-release.p12")
            storePassword = credentials["storePassword"].toString()
            keyAlias = credentials["alias"].toString()
            keyPassword = credentials["keyPassword"].toString()
        }
    }
    buildTypes {
        debug { applicationIdSuffix = ".debug"; manifestPlaceholders["cleartext"] = "true" }
        release { isMinifyEnabled = false; if (localSigning) signingConfig = signingConfigs.getByName("localProduction") }
    }
    testBuildType = providers.gradleProperty("iqcTestBuildType").orElse("debug").get()
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { buildConfig = true }
}
dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test:runner:1.7.0")
}
