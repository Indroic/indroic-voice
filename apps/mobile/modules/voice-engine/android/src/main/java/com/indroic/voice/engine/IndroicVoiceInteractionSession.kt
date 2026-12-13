package com.indroic.voice.engine

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.service.voice.VoiceInteractionSession
import android.util.Log

class IndroicVoiceInteractionSession(
  context: Context,
  args: Bundle?
) : VoiceInteractionSession(context, args) {

  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    launchAssistantOverlay()
    hide()
    finish()
  }

  private fun launchAssistantOverlay() {
    try {
      val deepLink = Uri.parse("indroicvoice://assistant?trigger=assist&autoListen=1")
      val intent = Intent(Intent.ACTION_VIEW, deepLink).apply {
        setPackage(context.packageName)
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
      }
      context.startActivity(intent)
    } catch (err: Throwable) {
      Log.w("IndroicVoiceSession", "No se pudo abrir el overlay: ${err.message}")
    }
  }
}
