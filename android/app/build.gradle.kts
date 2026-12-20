import java.net.URI
import java.util.Properties
import java.util.zip.ZipInputStream

plugins {
    id("com.android.application")
}

// Release imzası: android/keystore.properties varsa onu kullanır (depoya girmez), yoksa debug anahtarıyla imzalar.
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "ai.qai.debater"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "ai.qai.debater"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "1.0.2"
        // llama.cpp yalnızca 64-bit ARM için gelir; x86_64 (emülatör, Chromebook) bulut yapay zekâyla çalışır.
        ndk {
            abiFilters += listOf("arm64-v8a", "x86_64")
        }
    }

    signingConfigs {
        if (keystoreProps.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            optimization {
                enable = false
            }
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        buildConfig = true
    }
    packaging {
        // llama-server çalıştırılabilir dosyası diske çıkarılmalı (APK içinden çalıştırılamaz).
        jniLibs { useLegacyPackaging = true }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.19.0")
    implementation("androidx.activity:activity-ktx:1.12.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.alphacephei:vosk-android:0.3.75")
}

// Ortak arayüz (Windows ile aynı HTML/JS) her derlemede shared/www'den kopyalanır.
val syncWww by tasks.registering(Sync::class) {
    from(rootProject.file("../shared/www"))
    into(file("src/main/assets/www"))
}

// Çevrimdışı Vosk modelleri: "Hey Debater" için İngilizce, evet/hayır ve yedek komut tanıma için Türkçe.
// assets'te yoksa ilk derlemede alphacephei.com'dan bir kez indirilip açılır.
fun registerVosk(taskName: String, model: String, dir: String) = tasks.register(taskName) {
    group = "debater"
    val target = file("src/main/assets/$dir")
    onlyIf { !File(target, "am/final.mdl").exists() && !File(target, "final.mdl").exists() }
    doLast {
        val zip = File(temporaryDir, "$model.zip")
        URI("https://alphacephei.com/vosk/models/$model.zip").toURL().openStream().use { input -> zip.outputStream().use { input.copyTo(it) } }
        val root = target.canonicalFile
        ZipInputStream(zip.inputStream().buffered()).use { zis ->
            var entry = zis.nextEntry
            while (entry != null) {
                val rel = entry.name.substringAfter('/', "")
                if (rel.isNotEmpty()) {
                    val out = File(root, rel).canonicalFile
                    require(out.path.startsWith(root.path)) { "Geçersiz zip girdisi: ${entry.name}" }
                    if (entry.isDirectory) out.mkdirs() else {
                        out.parentFile.mkdirs()
                        out.outputStream().use { zis.copyTo(it) }
                    }
                }
                entry = zis.nextEntry
            }
        }
    }
}
val voskEn = registerVosk("voskEn", "vosk-model-small-en-us-0.15", "model-en")
val voskTr = registerVosk("voskTr", "vosk-model-small-tr-0.3", "model-tr")

tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(syncWww, voskEn, voskTr) }
