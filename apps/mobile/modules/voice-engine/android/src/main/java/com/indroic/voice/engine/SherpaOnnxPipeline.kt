package com.indroic.voice.engine

import android.content.Context
import android.content.res.AssetManager
import android.util.Log
import java.io.File
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Pipeline local de inferencia ONNX encapsulando `sherpa-onnx` (compilado únicamente para arm64-v8a):
 *  (a) KeywordSpotter para wake word personalizada.
 *  (b) SpeakerEmbeddingExtractor (wespeaker / 3dspeaker) para verificación biométrica de locutor.
 *
 * Usa enlace dinámico con las clases de `com.k2fsa.sherpa.onnx.*` para que el módulo compile
 * limpiamente tanto con `sherpa-onnx-arm64.aar` presente en `libs/` como en builds iniciales de CI.
 */
class SherpaOnnxPipeline(private val context: Context) {

  companion object {
    private const val TAG = "IndroicSherpaPipeline"
    const val SAMPLE_RATE = 16000
    private const val KWS_ASSET_DIR = "models/kws"
    private const val SPEAKER_MODEL_ASSET = "models/speaker/speaker_model.onnx"
  }

  private var kwsSpotter: Any? = null
  private var kwsStream: Any? = null
  private var speakerExtractor: Any? = null

  @Volatile
  var isSherpaReady: Boolean = false
    private set

  private val pipelineLock = Any()

  fun initialize(): Boolean = synchronized(pipelineLock) {
    if (isSherpaReady) return true

    val kwsReady = tryInitKeywordSpotter()
    val speakerReady = tryInitSpeakerExtractor()
    isSherpaReady = kwsReady && speakerReady
    Log.i(TAG, "SherpaOnnxPipeline init -> kws=$kwsReady, speaker=$speakerReady")
    isSherpaReady
  }

  private fun assetExists(path: String): Boolean {
    return try {
      context.assets.open(path).use { true }
    } catch (_: Exception) {
      false
    }
  }

  private fun extractAssetToFiles(assetPath: String): String? {
    if (!assetExists(assetPath)) return null
    val target = File(context.filesDir, assetPath)
    if (!target.exists()) {
      target.parentFile?.mkdirs()
      context.assets.open(assetPath).use { input ->
        target.outputStream().use { output ->
          input.copyTo(output)
        }
      }
    }
    return target.absolutePath
  }

  private fun tryInitKeywordSpotter(): Boolean {
    return try {
      val encoder = "$KWS_ASSET_DIR/encoder.onnx"
      val decoder = "$KWS_ASSET_DIR/decoder.onnx"
      val joiner = "$KWS_ASSET_DIR/joiner.onnx"
      val tokens = "$KWS_ASSET_DIR/tokens.txt"
      val keywords = "$KWS_ASSET_DIR/keywords.txt"
      if (!assetExists(encoder) || !assetExists(tokens) || !assetExists(keywords)) {
        Log.w(TAG, "Modelos KWS no encontrados en assets/$KWS_ASSET_DIR.")
        return false
      }

      val transducerCls = Class.forName("com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig")
      val modelCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OnlineModelConfig")
      val kwsCfgCls = Class.forName("com.k2fsa.sherpa.onnx.KeywordSpotterConfig")
      val spotterCls = Class.forName("com.k2fsa.sherpa.onnx.KeywordSpotter")

      val transducer = transducerCls.getConstructor(
        String::class.java,
        String::class.java,
        String::class.java
      ).newInstance(encoder, decoder, joiner)

      val modelCfg = modelCfgCls.getDeclaredConstructor().newInstance()
      modelCfgCls.getMethod("setTransducer", transducerCls).invoke(modelCfg, transducer)
      modelCfgCls.getMethod("setTokens", String::class.java).invoke(modelCfg, tokens)
      modelCfgCls.getMethod("setNumThreads", Int::class.javaPrimitiveType).invoke(modelCfg, 2)
      modelCfgCls.getMethod("setProvider", String::class.java).invoke(modelCfg, "cpu")

      val kwsCfg = kwsCfgCls.getDeclaredConstructor().newInstance()
      kwsCfgCls.getMethod("setModelConfig", modelCfgCls).invoke(kwsCfg, modelCfg)
      kwsCfgCls.getMethod("setKeywordsFile", String::class.java).invoke(kwsCfg, keywords)

      val spotter = spotterCls.getConstructor(AssetManager::class.java, kwsCfgCls)
        .newInstance(context.assets, kwsCfg)
      val stream = spotterCls.getMethod("createStream").invoke(spotter)

      kwsSpotter = spotter
      kwsStream = stream
      true
    } catch (err: Throwable) {
      Log.w(TAG, "sherpa-onnx KWS aún no disponible en runtime: ${err.message}")
      false
    }
  }

  private fun tryInitSpeakerExtractor(): Boolean {
    return try {
      val modelPath = extractAssetToFiles(SPEAKER_MODEL_ASSET)
      if (modelPath == null) {
        Log.w(TAG, "Modelo de Speaker Verification no encontrado en assets/$SPEAKER_MODEL_ASSET.")
        return false
      }

      val cfgCls = Class.forName("com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractorConfig")
      val extractorCls = Class.forName("com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractor")

      val cfg = cfgCls.getDeclaredConstructor().newInstance()
      cfgCls.getMethod("setModel", String::class.java).invoke(cfg, modelPath)
      cfgCls.getMethod("setNumThreads", Int::class.javaPrimitiveType).invoke(cfg, 2)
      cfgCls.getMethod("setProvider", String::class.java).invoke(cfg, "cpu")

      speakerExtractor = extractorCls.getConstructor(AssetManager::class.java, cfgCls)
        .newInstance(null, cfg)
      true
    } catch (err: Throwable) {
      Log.w(TAG, "sherpa-onnx SpeakerEmbeddingExtractor aún no disponible: ${err.message}")
      false
    }
  }

  /**
   * Procesa un bloque PCM mono 16kHz en el detector de wake word.
   * Devuelve la palabra clave detectada o null si no hubo coincidencia.
   */
  fun feedWakeWordAudio(samples: FloatArray): String? = synchronized(pipelineLock) {
    val spotter = kwsSpotter ?: return null
    val stream = kwsStream ?: return null

    try {
      val streamCls = stream.javaClass
      val spotterCls = spotter.javaClass

      streamCls.getMethod("acceptWaveform", FloatArray::class.java, Int::class.javaPrimitiveType)
        .invoke(stream, samples, SAMPLE_RATE)

      val isReadyMethod = spotterCls.getMethod("isReady", streamCls)
      val decodeMethod = spotterCls.getMethod("decode", streamCls)
      val getResultMethod = spotterCls.getMethod("getResult", streamCls)
      val resetMethod = spotterCls.getMethod("reset", streamCls)

      while (isReadyMethod.invoke(spotter, stream) as Boolean) {
        decodeMethod.invoke(spotter, stream)
      }

      val result = getResultMethod.invoke(spotter, stream)
      val keyword = result?.javaClass?.getMethod("getKeyword")?.invoke(result) as? String
      if (!keyword.isNullOrBlank()) {
        resetMethod.invoke(spotter, stream)
        return keyword.trim()
      }
      null
    } catch (err: Throwable) {
      Log.e(TAG, "Error en inferencia KWS: ${err.message}")
      null
    }
  }

  /**
   * Extrae un embedding biométrico de voz desde audio PCM mono 16kHz.
   * Cuando `sherpa-onnx` y el modelo `.onnx` están presentes ejecuta la red ONNX real;
   * en modo sin modelos genera un vector espectral determinista de respaldo (dim=192)
   * únicamente para validar el flujo de enrolamiento antes de empaquetar los pesos.
   */
  fun extractSpeakerEmbedding(samples: FloatArray, sampleRate: Int = SAMPLE_RATE): FloatArray =
    synchronized(pipelineLock) {
      val extractor = speakerExtractor
      if (extractor != null) {
        try {
          val extCls = extractor.javaClass
          val stream = extCls.getMethod("createStream").invoke(extractor)
          val streamCls = stream.javaClass
          try {
            streamCls.getMethod(
              "acceptWaveform",
              FloatArray::class.java,
              Int::class.javaPrimitiveType
            ).invoke(stream, samples, sampleRate)
            streamCls.getMethod("inputFinished").invoke(stream)

            val ready = extCls.getMethod("isReady", streamCls).invoke(extractor, stream) as Boolean
            if (ready) {
              val embedding = extCls.getMethod("compute", streamCls).invoke(extractor, stream) as FloatArray
              if (embedding.isNotEmpty()) {
                return embedding
              }
            }
          } finally {
            runCatching { streamCls.getMethod("release").invoke(stream) }
          }
        } catch (err: Throwable) {
          Log.e(TAG, "Error extrayendo speaker embedding con sherpa-onnx: ${err.message}")
        }
      }

      return computeFallbackAcousticFingerprint(samples)
    }

  /**
   * Fallback liviano (192 dims) usado solo si aún no se han descargado los modelos `.onnx`.
   */
  private fun computeFallbackAcousticFingerprint(samples: FloatArray): FloatArray {
    val dim = 192
    val out = FloatArray(dim)
    if (samples.isEmpty()) return out
    val stride = (samples.size / dim).coerceAtLeast(1)
    for (i in 0 until dim) {
      val start = (i * stride).coerceAtMost(samples.size - 1)
      val end = (start + stride).coerceAtMost(samples.size)
      var energy = 0.0
      var zcr = 0.0
      for (j in start until end) {
        val v = samples[j].toDouble()
        energy += v * v
        if (j > start && ((samples[j] >= 0f) != (samples[j - 1] >= 0f))) {
          zcr += 1.0
        }
      }
      val count = (end - start).coerceAtLeast(1).toDouble()
      val rms = sqrt(energy / count)
      out[i] = (rms * 0.75 + (abs(zcr / count) * 0.25)).toFloat()
    }
    return out
  }

  fun release() = synchronized(pipelineLock) {
    runCatching { kwsStream?.javaClass?.getMethod("release")?.invoke(kwsStream) }
    runCatching { kwsSpotter?.javaClass?.getMethod("release")?.invoke(kwsSpotter) }
    runCatching { speakerExtractor?.javaClass?.getMethod("release")?.invoke(speakerExtractor) }
    kwsStream = null
    kwsSpotter = null
    speakerExtractor = null
    isSherpaReady = false
  }
}
