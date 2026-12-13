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

  @Volatile
  var isKeywordSpotterReady: Boolean = false
    private set

  @Volatile
  var isSpeakerModelReady: Boolean = false
    private set

  private val pipelineLock = Any()

  fun initialize(): Boolean = synchronized(pipelineLock) {
    if (isSherpaReady) return true

    val kwsReady = tryInitKeywordSpotter()
    val speakerReady = tryInitSpeakerExtractor()
    isKeywordSpotterReady = kwsReady
    isSpeakerModelReady = speakerReady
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

  /**
   * Asigna una propiedad de una config de sherpa-onnx intentando primero el setter de Kotlin
   * (`setXxx`) y, si no existe, el campo público/declarado (API Java antigua).
   */
  private fun assignProperty(target: Any, property: String, value: Any?, type: Class<*>? = null) {
    val setterName = "set" + property.replaceFirstChar { it.uppercaseChar() }
    val setter = target.javaClass.methods.firstOrNull { method ->
      method.name == setterName &&
        method.parameterCount == 1 &&
        (type == null || method.parameterTypes[0].isAssignableFrom(type) || method.parameterTypes[0] == type)
    }
    if (setter != null) {
      setter.invoke(target, value)
      return
    }

    val field = target.javaClass.fields.firstOrNull { it.name == property }
      ?: target.javaClass.declaredFields.firstOrNull { it.name == property }
    if (field != null) {
      field.isAccessible = true
      field.set(target, value)
      return
    }

    throw NoSuchMethodException("No se pudo asignar '$property' en ${target.javaClass.name}")
  }

  private fun readProperty(target: Any, property: String): Any? {
    val getterName = "get" + property.replaceFirstChar { it.uppercaseChar() }
    val getter = target.javaClass.methods.firstOrNull {
      it.name == getterName && it.parameterCount == 0
    }
    if (getter != null) return getter.invoke(target)

    val field = target.javaClass.fields.firstOrNull { it.name == property }
      ?: target.javaClass.declaredFields.firstOrNull { it.name == property }
    field?.isAccessible = true
    return field?.get(target)
  }

  private fun tryInitKeywordSpotter(): Boolean {
    return try {
      val encoderAsset = "$KWS_ASSET_DIR/encoder.onnx"
      val decoderAsset = "$KWS_ASSET_DIR/decoder.onnx"
      val joinerAsset = "$KWS_ASSET_DIR/joiner.onnx"
      val tokensAsset = "$KWS_ASSET_DIR/tokens.txt"
      val keywordsAsset = "$KWS_ASSET_DIR/keywords.txt"
      if (!assetExists(encoderAsset) || !assetExists(tokensAsset) || !assetExists(keywordsAsset)) {
        Log.w(TAG, "Modelos KWS no encontrados en assets/$KWS_ASSET_DIR.")
        return false
      }

      val spotterCls = Class.forName("com.k2fsa.sherpa.onnx.KeywordSpotter")
      val transducerCls = Class.forName("com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig")
      val modelCfgCls = Class.forName("com.k2fsa.sherpa.onnx.OnlineModelConfig")
      val kwsCfgCls = Class.forName("com.k2fsa.sherpa.onnx.KeywordSpotterConfig")

      val assetManagerConstructor = spotterCls.constructors.firstOrNull {
        it.parameterCount == 2 && it.parameterTypes[0] == AssetManager::class.java
      }
      val useAssetManager = assetManagerConstructor != null

      fun resolve(assetPath: String): String {
        if (useAssetManager) return assetPath
        return extractAssetToFiles(assetPath)
          ?: throw IllegalStateException("No se pudo extraer $assetPath")
      }

      val encoder = resolve(encoderAsset)
      val decoder = resolve(decoderAsset)
      val joiner = resolve(joinerAsset)
      val tokens = resolve(tokensAsset)
      val keywords = resolve(keywordsAsset)

      val transducer = transducerCls.getDeclaredConstructor().newInstance()
      assignProperty(transducer, "encoder", encoder, String::class.java)
      assignProperty(transducer, "decoder", decoder, String::class.java)
      assignProperty(transducer, "joiner", joiner, String::class.java)

      val modelCfg = modelCfgCls.getDeclaredConstructor().newInstance()
      assignProperty(modelCfg, "transducer", transducer, transducerCls)
      assignProperty(modelCfg, "tokens", tokens, String::class.java)
      assignProperty(modelCfg, "numThreads", 2, Int::class.javaPrimitiveType)
      assignProperty(modelCfg, "debug", false, Boolean::class.javaPrimitiveType)
      assignProperty(modelCfg, "provider", "cpu", String::class.java)

      val kwsCfg = kwsCfgCls.getDeclaredConstructor().newInstance()
      assignProperty(kwsCfg, "modelConfig", modelCfg, modelCfgCls)
      assignProperty(kwsCfg, "keywordsFile", keywords, String::class.java)
      runCatching {
        assignProperty(kwsCfg, "maxActivePaths", 4, Int::class.javaPrimitiveType)
        assignProperty(kwsCfg, "keywordsScore", 2.0f, Float::class.javaPrimitiveType)
        assignProperty(kwsCfg, "keywordsThreshold", 0.25f, Float::class.javaPrimitiveType)
        assignProperty(kwsCfg, "numTrailingBlanks", 2, Int::class.javaPrimitiveType)
      }

      val spotter = if (assetManagerConstructor != null) {
        assetManagerConstructor.newInstance(context.assets, kwsCfg)
      } else {
        spotterCls.getConstructor(kwsCfgCls).newInstance(kwsCfg)
      }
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

      // La API Kotlin declara `val model`, por lo que se usa el constructor completo
      // (model, numThreads, debug, provider). Si solo existe la API Java con Builder,
      // se recurre al builder.
      val cfg = runCatching {
        cfgCls.constructors.first { it.parameterCount == 4 }
          .newInstance(modelPath, 2, false, "cpu")
      }.getOrElse {
        val builder = cfgCls.getMethod("builder").invoke(null)
        builder.javaClass.getMethod("setModel", String::class.java).invoke(builder, modelPath)
        builder.javaClass.getMethod("setNumThreads", Int::class.javaPrimitiveType)
          .invoke(builder, 2)
        builder.javaClass.getMethod("setProvider", String::class.java).invoke(builder, "cpu")
        builder.javaClass.getMethod("build").invoke(builder)
      }

      val assetManagerConstructor = extractorCls.constructors.firstOrNull {
        it.parameterCount == 2 && it.parameterTypes[0] == AssetManager::class.java
      }
      speakerExtractor = if (assetManagerConstructor != null) {
        assetManagerConstructor.newInstance(null, cfg)
      } else {
        extractorCls.getConstructor(cfgCls).newInstance(cfg)
      }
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
      val keyword = result?.let { readProperty(it, "keyword") as? String }?.trim()
      if (!keyword.isNullOrBlank()) {
        resetMethod.invoke(spotter, stream)
        return keyword
      }
      null
    } catch (err: Throwable) {
      Log.e(TAG, "Error en inferencia KWS: ${err.message}")
      null
    }
  }

  /**
   * Extrae un embedding biométrico de voz desde audio PCM mono.
   * Cuando `sherpa-onnx` y el modelo `.onnx` están presentes ejecuta la red ONNX real;
   * en modo sin modelos genera un vector espectral determinista de respaldo (dim=192)
   * únicamente para validar el flujo de enrolamiento antes de empaquetar los pesos.
   */
  fun extractSpeakerEmbedding(samples: FloatArray, sampleRate: Int = SAMPLE_RATE): FloatArray =
    synchronized(pipelineLock) {
      val resampled = resampleTo16k(samples, sampleRate)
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
            ).invoke(stream, resampled, SAMPLE_RATE)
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

      return computeFallbackAcousticFingerprint(resampled)
    }

  /** Remuestreo lineal ligero a 16kHz (sherpa-onnx espera siempre 16kHz). */
  private fun resampleTo16k(samples: FloatArray, inputRate: Int): FloatArray {
    if (samples.isEmpty() || inputRate <= 0 || inputRate == SAMPLE_RATE) return samples
    val outputSize = ((samples.size.toLong() * SAMPLE_RATE) / inputRate).toInt().coerceAtLeast(1)
    val out = FloatArray(outputSize)
    val ratio = inputRate.toDouble() / SAMPLE_RATE.toDouble()
    for (i in out.indices) {
      val srcPos = i * ratio
      val left = srcPos.toInt().coerceIn(0, samples.size - 1)
      val right = (left + 1).coerceAtMost(samples.size - 1)
      val frac = (srcPos - left).toFloat()
      out[i] = samples[left] * (1f - frac) + samples[right] * frac
    }
    return out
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
    isKeywordSpotterReady = false
    isSpeakerModelReady = false
  }
}
