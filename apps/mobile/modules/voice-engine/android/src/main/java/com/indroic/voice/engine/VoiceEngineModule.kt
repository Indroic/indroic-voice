package com.indroic.voice.engine

import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

class VoiceEngineModule : Module() {

  private val mainHandler = Handler(Looper.getMainLooper())
  private var speechRecognizer: SpeechRecognizer? = null

  @Volatile
  private var lastSpeechLevelMs = 0L

  @Volatile
  private var pendingAssistLaunch = false

  private val appContextSafe
    get() = appContext.reactContext
      ?: throw IllegalStateException("Contexto de Android no inicializado.")

  private val profileStore: SpeakerProfileStore by lazy {
    SpeakerProfileStore.getInstance(appContextSafe.applicationContext)
  }

  private val enrollmentPipeline: SherpaOnnxPipeline by lazy {
    SherpaOnnxPipeline(appContextSafe.applicationContext).also { it.initialize() }
  }

  private fun destroySpeechRecognizerOnMain() {
    speechRecognizer?.let { recognizer ->
      runCatching { recognizer.cancel() }
      runCatching { recognizer.destroy() }
    }
    speechRecognizer = null
  }

  private fun isAssistIntent(intent: Intent?): Boolean =
    intent?.action == Intent.ACTION_ASSIST

  private fun speechErrorMessage(code: Int): String = when (code) {
    SpeechRecognizer.ERROR_AUDIO -> "Error grabando audio del micrófono."
    SpeechRecognizer.ERROR_CLIENT -> "Reconocimiento cancelado por el cliente."
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Falta permiso de micrófono (RECORD_AUDIO)."
    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
      "Sin conexión de red para el servicio de dictado."
    SpeechRecognizer.ERROR_NO_MATCH -> "No se entendió ninguna frase."
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "El reconocedor de voz está ocupado."
    SpeechRecognizer.ERROR_SERVER -> "Error del servicio de reconocimiento de voz."
    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No se detectó voz a tiempo."
    else -> "Error en SpeechRecognizer (código $code)."
  }

  private fun emitAudioLevel(rmsdB: Float) {
    val now = SystemClock.elapsedRealtime()
    if (now - lastSpeechLevelMs < 48L) return
    lastSpeechLevelMs = now
    val normalized = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f).toDouble()
    sendEvent(
      "onAudioLevel",
      mapOf(
        "level" to normalized,
        "dbfs" to rmsdB.toDouble(),
        "timestampMs" to System.currentTimeMillis()
      )
    )
  }

  override fun definition() = ModuleDefinition {
    Name("VoiceEngine")

    Events(
      "onWakeWordVerified",
      "onWakeWordRejected",
      "onAudioLevel",
      "onSpeechResult",
      "onSpeechError",
      "onAssistTriggered"
    )

    OnCreate {
      pendingAssistLaunch = isAssistIntent(appContext.currentActivity?.intent)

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

    OnNewIntent { intent ->
      if (isAssistIntent(intent)) {
        pendingAssistLaunch = true
        sendEvent(
          "onAssistTriggered",
          mapOf(
            "trigger" to "assist",
            "autoListen" to true,
            "timestampMs" to System.currentTimeMillis()
          )
        )
      }
    }

    OnDestroy {
      VoiceTriggerService.onAudioLevelCallback = null
      VoiceTriggerService.onWakeWordVerifiedCallback = null
      VoiceTriggerService.onWakeWordRejectedCallback = null
      mainHandler.post { destroySpeechRecognizerOnMain() }
      enrollmentPipeline.release()
    }

    AsyncFunction("startService") {
      VoiceTriggerService.start(appContextSafe.applicationContext)
    }

    AsyncFunction("stopService") {
      VoiceTriggerService.stop(appContextSafe.applicationContext)
    }

    AsyncFunction("isDefaultAssistant") {
      val context = appContextSafe.applicationContext
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val roleManager = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager
        if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
          return@AsyncFunction roleManager.isRoleHeld(RoleManager.ROLE_ASSISTANT)
        }
      }
      val assistant = Settings.Secure.getString(context.contentResolver, "assistant")
      assistant?.startsWith(context.packageName) == true
    }

    AsyncFunction("openAssistantSettings") {
      val context = appContextSafe.applicationContext
      val activity = appContext.currentActivity
      val launch = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      val fallback = Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        if (activity != null) {
          activity.startActivity(launch)
        } else {
          context.startActivity(launch)
        }
      } catch (primary: Throwable) {
        try {
          if (activity != null) {
            activity.startActivity(fallback)
          } else {
            context.startActivity(fallback)
          }
        } catch (secondary: Throwable) {
          throw IllegalStateException(
            "No se pudo abrir los ajustes de asistente del sistema.",
            secondary
          )
        }
      }
      true
    }

    AsyncFunction("consumePendingAssistLaunch") {
      val value = pendingAssistLaunch
      pendingAssistLaunch = false
      value
    }

    AsyncFunction("startSpeechRecognition") { language: String? ->
      val context = appContextSafe.applicationContext
      val localeTag = language?.takeIf { it.isNotBlank() } ?: Locale.getDefault().toLanguageTag()

      mainHandler.post {
        destroySpeechRecognizerOnMain()
        lastSpeechLevelMs = 0L

        if (!SpeechRecognizer.isRecognitionAvailable(context)) {
          sendEvent(
            "onSpeechError",
            mapOf(
              "code" to -1,
              "message" to "Reconocimiento de voz nativo no disponible en este dispositivo.",
              "timestampMs" to System.currentTimeMillis()
            )
          )
          return@post
        }

        val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
        speechRecognizer = recognizer

        recognizer.setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) {}
          override fun onBeginningOfSpeech() {}

          override fun onRmsChanged(rmsdB: Float) {
            emitAudioLevel(rmsdB)
          }

          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}

          override fun onError(error: Int) {
            sendEvent(
              "onSpeechError",
              mapOf(
                "code" to error,
                "message" to speechErrorMessage(error),
                "timestampMs" to System.currentTimeMillis()
              )
            )
            destroySpeechRecognizerOnMain()
          }

          override fun onResults(results: Bundle?) {
            val text = results
              ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              ?.firstOrNull()
              ?.trim()
              .orEmpty()
            sendEvent(
              "onSpeechResult",
              mapOf(
                "text" to text,
                "isFinal" to true,
                "timestampMs" to System.currentTimeMillis()
              )
            )
            destroySpeechRecognizerOnMain()
          }

          override fun onPartialResults(partialResults: Bundle?) {
            val text = partialResults
              ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
              ?.firstOrNull()
              ?.trim()
              .orEmpty()
            if (text.isNotEmpty()) {
              sendEvent(
                "onSpeechResult",
                mapOf(
                  "text" to text,
                  "isFinal" to false,
                  "timestampMs" to System.currentTimeMillis()
                )
              )
            }
          }

          override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
          putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
          putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
          putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
          putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        }
        recognizer.startListening(intent)
      }
    }

    AsyncFunction("stopSpeechRecognition") {
      mainHandler.post { destroySpeechRecognizerOnMain() }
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
