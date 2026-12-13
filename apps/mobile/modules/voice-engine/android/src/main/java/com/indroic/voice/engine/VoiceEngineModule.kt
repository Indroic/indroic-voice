package com.indroic.voice.engine

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Módulo Expo Modules API encapsulado en Kotlin (`VoiceEngine`).
 * Expone a TypeScript únicamente la interfaz de captura/biometría local;
 * toda la lógica de producto y UI vive en TypeScript.
 */
class VoiceEngineModule : Module() {

  private val appContextSafe
    get() = appContext.reactContext
      ?: throw IllegalStateException("Contexto de Android no inicializado.")

  private val profileStore: SpeakerProfileStore by lazy {
    SpeakerProfileStore.getInstance(appContextSafe.applicationContext)
  }

  private val enrollmentPipeline: SherpaOnnxPipeline by lazy {
    SherpaOnnxPipeline(appContextSafe.applicationContext).also { it.initialize() }
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceEngine")

    Events("onWakeWordVerified", "onWakeWordRejected", "onAudioLevel")

    OnCreate {
      VoiceTriggerService.onAudioLevelCallback = { level, dbfs, ts ->
        sendEvent(
          "onAudioLevel",
          mapOf(
            "level" to level,
            "dbfs" to dbfs,
            "timestampMs" to ts
          )
        )
      }

      VoiceTriggerService.onWakeWordVerifiedCallback = { keyword, similarity, threshold, ts ->
        sendEvent(
          "onWakeWordVerified",
          mapOf(
            "keyword" to keyword,
            "similarity" to similarity,
            "threshold" to threshold,
            "timestampMs" to ts
          )
        )
      }

      VoiceTriggerService.onWakeWordRejectedCallback = { keyword, similarity, threshold, ts ->
        sendEvent(
          "onWakeWordRejected",
          mapOf(
            "keyword" to keyword,
            "similarity" to similarity,
            "threshold" to threshold,
            "timestampMs" to ts
          )
        )
      }
    }

    OnDestroy {
      VoiceTriggerService.onAudioLevelCallback = null
      VoiceTriggerService.onWakeWordVerifiedCallback = null
      VoiceTriggerService.onWakeWordRejectedCallback = null
      enrollmentPipeline.release()
    }

    AsyncFunction("startService") {
      VoiceTriggerService.start(appContextSafe.applicationContext)
    }

    AsyncFunction("stopService") {
      VoiceTriggerService.stop(appContextSafe.applicationContext)
    }

    AsyncFunction("enrollVoiceSample") { audioPath: String ->
      val decoded = WavReader.readPcm16Mono(audioPath)
      val embedding = enrollmentPipeline.extractSpeakerEmbedding(decoded.samples, decoded.sampleRate)
      val count = profileStore.addEnrollmentEmbedding(embedding)
      mapOf(
        "sampleCount" to count,
        "embeddingDim" to embedding.size,
        "durationMs" to decoded.durationMs
      )
    }

    AsyncFunction("resetEnrollment") {
      profileStore.clearPendingSamples()
    }

    AsyncFunction("saveVoiceProfile") {
      val (file, count) = profileStore.savePendingAsOwnerProfile()
      mapOf(
        "profilePath" to file.absolutePath,
        "sampleCount" to count,
        "embeddingDim" to ((file.length() - 8L) / 4L).toInt().coerceAtLeast(1),
        "savedAtMs" to System.currentTimeMillis()
      )
    }

    AsyncFunction("setSimilarityThreshold") { value: Double ->
      profileStore.updateThreshold(value.toFloat())
    }

    AsyncFunction("getStatus") {
      val primaryAbi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
      mapOf(
        "running" to VoiceTriggerService.isRunning,
        "hasOwnerProfile" to profileStore.hasOwnerProfile(),
        "similarityThreshold" to profileStore.similarityThreshold.toDouble(),
        "pendingSamples" to profileStore.pendingSampleCount(),
        "sherpaReady" to enrollmentPipeline.isSherpaReady,
        "abi" to primaryAbi
      )
    }
  }
}
