package com.indroic.voice.engine

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * ForegroundService de bajo consumo que captura audio PCM a 16000Hz mono,
 * ejecuta el pipeline local de wake word + verificación de locutor (owner_embedding.bin)
 * y descarta en silencio cualquier detección cuya similitud sea inferior al umbral.
 */
class VoiceTriggerService : Service() {

  companion object {
    private const val TAG = "IndroicVoiceService"
    private const val CHANNEL_ID = "indroic_voice_engine_channel"
    private const val NOTIFICATION_ID = 4107

    const val SAMPLE_RATE = 16000
    private const val FRAME_SAMPLES = 1600 // 100ms chunks
    private const val RING_BUFFER_SECONDS = 2.5
    private const val RING_BUFFER_SIZE = (SAMPLE_RATE * RING_BUFFER_SECONDS).toInt()
    private const val LEVEL_EMIT_INTERVAL_MS = 50L
    private const val WAKE_COOLDOWN_MS = 2500L

    @Volatile
    var isRunning: Boolean = false
      private set

    @Volatile
    var onAudioLevelCallback: ((level: Double, dbfs: Double, ts: Long) -> Unit)? = null

    @Volatile
    var onWakeWordVerifiedCallback: ((keyword: String, similarity: Double, threshold: Double, ts: Long) -> Unit)? = null

    /**
     * Evento de diagnóstico para la prueba en vivo de /enroll. Se emite también cuando la
     * similitud no alcanza el umbral, pero NUNCA abre el overlay ni interrumpe al usuario.
     */
    @Volatile
    var onWakeWordRejectedCallback: ((keyword: String, similarity: Double, threshold: Double, ts: Long) -> Unit)? = null

    fun start(context: Context) {
      val intent = Intent(context, VoiceTriggerService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, VoiceTriggerService::class.java))
    }
  }

  private val runningFlag = AtomicBoolean(false)
  private var workerThread: Thread? = null
  private var audioRecord: AudioRecord? = null
  private lateinit var pipeline: SherpaOnnxPipeline
  private lateinit var profileStore: SpeakerProfileStore

  override fun onCreate() {
    super.onCreate()
    pipeline = SherpaOnnxPipeline(applicationContext)
    profileStore = SpeakerProfileStore.getInstance(applicationContext)
    ensureNotificationChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
      != PackageManager.PERMISSION_GRANTED
    ) {
      Log.e(TAG, "Permiso RECORD_AUDIO no concedido; deteniendo servicio.")
      stopSelf()
      return START_NOT_STICKY
    }

    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    startAudioLoop()
    return START_STICKY
  }

  private fun startAudioLoop() {
    if (!runningFlag.compareAndSet(false, true)) return
    isRunning = true

    workerThread = Thread({
      android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO)
      pipeline.initialize()

      val minBufferBytes = AudioRecord.getMinBufferSize(
        SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT
      ).coerceAtLeast(FRAME_SAMPLES * 4)

      val recorder = AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        minBufferBytes
      )

      if (recorder.state != AudioRecord.STATE_INITIALIZED) {
        Log.e(TAG, "No se pudo inicializar AudioRecord a 16000Hz mono.")
        recorder.release()
        stopSelf()
        return@Thread
      }

      audioRecord = recorder
      val pcmShorts = ShortArray(FRAME_SAMPLES)
      val floatChunk = FloatArray(FRAME_SAMPLES)
      val ringBuffer = FloatArray(RING_BUFFER_SIZE)
      var ringCursor = 0
      var ringFilled = 0
      var lastLevelEmitMs = 0L
      var lastDetectionMs = 0L

      try {
        recorder.startRecording()
        while (runningFlag.get()) {
          val read = recorder.read(pcmShorts, 0, FRAME_SAMPLES)
          if (read <= 0) continue

          var sumSq = 0.0
          for (i in 0 until read) {
            val sample = (pcmShorts[i].toFloat() / 32768.0f).coerceIn(-1.0f, 1.0f)
            floatChunk[i] = sample
            sumSq += (sample * sample).toDouble()

            ringBuffer[ringCursor] = sample
            ringCursor = (ringCursor + 1) % RING_BUFFER_SIZE
            if (ringFilled < RING_BUFFER_SIZE) ringFilled++
          }

          val nowMs = System.currentTimeMillis()
          if (nowMs - lastLevelEmitMs >= LEVEL_EMIT_INTERVAL_MS) {
            lastLevelEmitMs = nowMs
            val rms = sqrt(sumSq / read.toDouble())
            val dbfs = (20.0 * log10(rms.coerceAtLeast(1e-5))).coerceIn(-60.0, 0.0)
            val normalized = ((dbfs + 60.0) / 60.0).coerceIn(0.0, 1.0)
            onAudioLevelCallback?.invoke(normalized, dbfs, nowMs)
          }

          val activeSlice = if (read == FRAME_SAMPLES) floatChunk else floatChunk.copyOf(read)
          val detectedKeyword = pipeline.feedWakeWordAudio(activeSlice)
          if (detectedKeyword != null && nowMs - lastDetectionMs >= WAKE_COOLDOWN_MS) {
            lastDetectionMs = nowMs
            val verificationWindow = snapshotRingBuffer(ringBuffer, ringCursor, ringFilled)
            val candidateEmbedding = pipeline.extractSpeakerEmbedding(verificationWindow, SAMPLE_RATE)
            val (verified, similarity) = profileStore.verifySpeaker(candidateEmbedding)

            if (verified) {
              val threshold = profileStore.similarityThreshold.toDouble()
              onWakeWordVerifiedCallback?.invoke(
                detectedKeyword,
                similarity.toDouble(),
                threshold,
                nowMs
              )
              launchAssistantOverlay(detectedKeyword, similarity.toDouble())
            } else {
              // Descarte silencioso si la voz no coincide con owner_embedding.bin.
              // Solo se notifica al JS para la pantalla de calibración de /enroll.
              val threshold = profileStore.similarityThreshold.toDouble()
              onWakeWordRejectedCallback?.invoke(
                detectedKeyword,
                similarity.toDouble(),
                threshold,
                nowMs
              )
              Log.d(
                TAG,
                "Wake word '$detectedKeyword' descartada en silencio (sim=$similarity < ${profileStore.similarityThreshold})."
              )
            }
          }
        }
      } catch (err: Throwable) {
        Log.e(TAG, "Error en bucle de captura PCM: ${err.message}")
      } finally {
        runCatching { recorder.stop() }
        runCatching { recorder.release() }
        audioRecord = null
        isRunning = false
        runningFlag.set(false)
      }
    }, "IndroicVoiceCaptureThread").also { it.start() }
  }

  private fun snapshotRingBuffer(ring: FloatArray, cursor: Int, filled: Int): FloatArray {
    if (filled <= 0) return FloatArray(0)
    val out = FloatArray(filled)
    val start = if (filled < ring.size) 0 else cursor
    for (i in 0 until filled) {
      out[i] = ring[(start + i) % ring.size]
    }
    return out
  }

  private fun launchAssistantOverlay(keyword: String, similarity: Double) {
    try {
      val deepLink = Uri.parse(
        "indroicvoice://assistant?trigger=wakeword&keyword=${Uri.encode(keyword)}&similarity=$similarity"
      )
      val intent = Intent(Intent.ACTION_VIEW, deepLink).apply {
        setPackage(packageName)
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
      }
      startActivity(intent)
    } catch (err: Throwable) {
      Log.w(TAG, "No se pudo abrir el overlay directamente desde background: ${err.message}")
    }
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Indroic Voice — Escucha local",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Detección local de wake word y biometría de voz"
        setShowBadge(false)
      }
      val nm = getSystemService(NotificationManager::class.java)
      nm?.createNotificationChannel(channel)
    }
  }

  private fun buildNotification(): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pendingIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
    } else null

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("Indroic Voice activo")
      .setContentText("Escuchando wake word con verificación biométrica local")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setOngoing(true)
      .setSilent(true)
      .setContentIntent(pendingIntent)
      .build()
  }

  override fun onDestroy() {
    runningFlag.set(false)
    isRunning = false
    runCatching { workerThread?.join(1000L) }
    workerThread = null
    pipeline.release()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
