package com.indroic.voice.engine

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Lector ligero de archivos WAV PCM 16-bit mono (16000Hz) usados durante /enroll.
 */
object WavReader {
  data class DecodedAudio(
    val samples: FloatArray,
    val sampleRate: Int,
    val durationMs: Long
  )

  fun readPcm16Mono(audioPath: String): DecodedAudio {
    val cleanPath = audioPath.removePrefix("file://")
    val file = File(cleanPath)
    require(file.exists() && file.isFile) { "No se encontró el archivo de audio: $cleanPath" }

    val bytes = file.readBytes()
    require(bytes.size > 44) { "Archivo WAV demasiado corto o inválido." }

    val header = ByteBuffer.wrap(bytes, 0, 44).order(ByteOrder.LITTLE_ENDIAN)
    val riff = String(bytes, 0, 4)
    val wave = String(bytes, 8, 4)

    var sampleRate = 16000
    var dataOffset = 44
    var dataSize = bytes.size - 44

    if (riff == "RIFF" && wave == "WAVE") {
      sampleRate = header.getInt(24).takeIf { it > 0 } ?: 16000
      // Localiza el chunk "data" por si existen metadatos adicionales antes de PCM
      var offset = 12
      while (offset + 8 <= bytes.size) {
        val chunkId = String(bytes, offset, 4)
        val chunkSize = ByteBuffer.wrap(bytes, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
        if (chunkId == "data") {
          dataOffset = offset + 8
          dataSize = chunkSize.coerceAtMost(bytes.size - dataOffset).coerceAtLeast(0)
          break
        }
        offset += 8 + chunkSize.coerceAtLeast(0)
      }
    } else if (file.extension.lowercase() in setOf("pcm", "raw")) {
      // PCM 16-bit LE crudo a 16000Hz (solo si la extensión lo indica explícitamente)
      dataOffset = 0
      dataSize = bytes.size
    } else {
      error(
        "Formato de audio no soportado para enrolamiento: ${file.name}. " +
          "Graba en WAV PCM 16kHz mono (expo-audio AudioStream con format='wav')."
      )
    }

    val sampleCount = dataSize / 2
    require(sampleCount > 0) { "El audio no contiene muestras PCM válidas." }

    val pcmBuffer = ByteBuffer.wrap(bytes, dataOffset, sampleCount * 2).order(ByteOrder.LITTLE_ENDIAN)
    val samples = FloatArray(sampleCount) {
      (pcmBuffer.short.toFloat() / 32768.0f).coerceIn(-1.0f, 1.0f)
    }
    val durationMs = ((sampleCount.toDouble() / sampleRate.toDouble()) * 1000.0).toLong()
    return DecodedAudio(samples = samples, sampleRate = sampleRate, durationMs = durationMs)
  }
}
