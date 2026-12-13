package com.indroic.voice.engine

import android.content.Context
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

/**
 * Gestiona el perfil biométrico vocal del propietario (`owner_embedding.bin`)
 * mediante normalización L2, promedio de muestras de enrolamiento y similitud del coseno.
 */
class SpeakerProfileStore(private val context: Context) {

  companion object {
    const val PROFILE_FILENAME = "owner_embedding.bin"
    const val DEFAULT_THRESHOLD = 0.65f
    private const val FILE_MAGIC = 0x49564543 // "IVEC"
    private const val PREFS_NAME = "indroic_voice_engine_prefs"
    private const val KEY_THRESHOLD = "similarity_threshold"

    @Volatile
    private var sharedInstance: SpeakerProfileStore? = null

    fun getInstance(context: Context): SpeakerProfileStore {
      return sharedInstance ?: synchronized(this) {
        sharedInstance ?: SpeakerProfileStore(context.applicationContext).also {
          sharedInstance = it
        }
      }
    }
  }

  private val pendingSamples = mutableListOf<FloatArray>()
  private val lock = Any()

  @Volatile
  private var cachedOwnerEmbedding: FloatArray? = null

  @Volatile
  var similarityThreshold: Float = loadPersistedThreshold()
    private set

  val profileFile: File
    get() = File(context.filesDir, PROFILE_FILENAME)

  init {
    cachedOwnerEmbedding = loadProfileFromDisk()
  }

  private fun loadPersistedThreshold(): Float {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return prefs.getFloat(KEY_THRESHOLD, DEFAULT_THRESHOLD).coerceIn(0.30f, 0.95f)
  }

  fun updateThreshold(value: Float) {
    val clamped = value.coerceIn(0.30f, 0.95f)
    similarityThreshold = clamped
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putFloat(KEY_THRESHOLD, clamped)
      .apply()
  }

  fun hasOwnerProfile(): Boolean = cachedOwnerEmbedding != null || profileFile.exists()

  fun pendingSampleCount(): Int = synchronized(lock) { pendingSamples.size }

  fun clearPendingSamples() {
    synchronized(lock) {
      pendingSamples.clear()
    }
  }

  fun addEnrollmentEmbedding(rawEmbedding: FloatArray): Int {
    val normalized = l2Normalize(rawEmbedding)
    synchronized(lock) {
      if (pendingSamples.isNotEmpty() && pendingSamples.first().size != normalized.size) {
        pendingSamples.clear()
      }
      pendingSamples.add(normalized)
      return pendingSamples.size
    }
  }

  fun savePendingAsOwnerProfile(): Pair<File, Int> {
    val samplesCopy: List<FloatArray>
    synchronized(lock) {
      require(pendingSamples.isNotEmpty()) {
        "No hay muestras de voz enroladas. Llama a enrollVoiceSample() antes de saveVoiceProfile()."
      }
      samplesCopy = pendingSamples.map { it.copyOf() }
    }

    val dim = samplesCopy.first().size
    val centroid = FloatArray(dim)
    for (sample in samplesCopy) {
      for (i in 0 until dim) {
        centroid[i] += sample[i]
      }
    }
    val inv = 1.0f / samplesCopy.size.toFloat()
    for (i in 0 until dim) {
      centroid[i] *= inv
    }

    val normalizedCentroid = l2Normalize(centroid)
    writeProfileToDisk(normalizedCentroid)
    cachedOwnerEmbedding = normalizedCentroid

    synchronized(lock) {
      pendingSamples.clear()
    }

    return Pair(profileFile, samplesCopy.size)
  }

  fun verifySpeaker(candidateEmbedding: FloatArray): Pair<Boolean, Float> {
    val owner = cachedOwnerEmbedding ?: loadProfileFromDisk()?.also { cachedOwnerEmbedding = it }
      ?: return Pair(false, 0f)

    if (owner.size != candidateEmbedding.size || owner.isEmpty()) {
      return Pair(false, 0f)
    }

    val normalizedCandidate = l2Normalize(candidateEmbedding)
    val similarity = cosineSimilarity(owner, normalizedCandidate)
    return Pair(similarity >= similarityThreshold, similarity)
  }

  private fun writeProfileToDisk(embedding: FloatArray) {
    val tmp = File(context.filesDir, "$PROFILE_FILENAME.tmp")
    val byteBuffer = ByteBuffer.allocate(8 + embedding.size * 4).order(ByteOrder.LITTLE_ENDIAN)
    byteBuffer.putInt(FILE_MAGIC)
    byteBuffer.putInt(embedding.size)
    for (v in embedding) {
      byteBuffer.putFloat(v)
    }

    DataOutputStream(tmp.outputStream().buffered()).use { out ->
      out.write(byteBuffer.array())
    }
    if (!tmp.renameTo(profileFile)) {
      tmp.copyTo(profileFile, overwrite = true)
      tmp.delete()
    }
  }

  private fun loadProfileFromDisk(): FloatArray? {
    val file = profileFile
    if (!file.exists() || file.length() < 12L) return null
    return try {
      val bytes = DataInputStream(file.inputStream().buffered()).use { it.readBytes() }
      val buf = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
      val magic = buf.int
      if (magic != FILE_MAGIC) return null
      val dim = buf.int
      if (dim <= 0 || bytes.size < 8 + dim * 4) return null
      FloatArray(dim) { buf.float }
    } catch (_: Exception) {
      null
    }
  }

  fun l2Normalize(vec: FloatArray): FloatArray {
    var sumSq = 0.0
    for (v in vec) {
      sumSq += (v * v).toDouble()
    }
    val norm = sqrt(sumSq).toFloat()
    if (norm <= 1e-8f) return vec.copyOf()
    return FloatArray(vec.size) { i -> vec[i] / norm }
  }

  fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
    var dot = 0.0
    var normA = 0.0
    var normB = 0.0
    for (i in a.indices) {
      dot += (a[i] * b[i]).toDouble()
      normA += (a[i] * a[i]).toDouble()
      normB += (b[i] * b[i]).toDouble()
    }
    val denom = sqrt(normA * normB)
    if (denom <= 1e-8) return 0f
    return (dot / denom).toFloat().coerceIn(-1f, 1f)
  }
}
