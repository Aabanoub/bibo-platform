plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreFilePath: String? = System.getenv("ANDROID_KEYSTORE_FILE")
val hasReleaseSigning = !keystoreFilePath.isNullOrBlank() &&
    !System.getenv("ANDROID_KEYSTORE_PASSWORD").isNullOrBlank() &&
    !System.getenv("ANDROID_KEY_ALIAS").isNullOrBlank() &&
    !System.getenv("ANDROID_KEY_PASSWORD").isNullOrBlank()

android {
    namespace = "com.evolve.lifeos"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.evolve.lifeos"
        minSdk = 24
        targetSdk = 35
        versionCode = (System.getenv("APK_VERSION_CODE")?.toIntOrNull() ?: 1)
        versionName = (System.getenv("APK_VERSION_NAME") ?: "1.0.0")

        buildConfigField("String", "BASE_WEB_URL", "\"https://bibo-platform.vercel.app\"")
    }

    if (hasReleaseSigning) {
        signingConfigs {
            create("release") {
                storeFile = file(keystoreFilePath!!)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
