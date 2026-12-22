package com.voxa.app

import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioDeviceInfo
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.view.WindowManager
import com.facebook.react.bridge.*
import com.facebook.react.ReactPackage
import com.facebook.react.uimanager.ViewManager

class VoxaCallModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "VoxaCall"
  private val audio = context.getSystemService(AudioManager::class.java)
  private var focus: AudioFocusRequest? = null
  private var proximity: PowerManager.WakeLock? = null
  private var previousMode: Int? = null
  private var previousSpeaker = false
  private var videoCall = false
  private var ringtone: Ringtone? = null
  private var secureWasSet: Boolean? = null

  @ReactMethod fun secureWindow(enabled: Boolean) {
    context.runOnUiQueueThread {
      val window = currentActivity?.window ?: return@runOnUiQueueThread
      if (enabled) {
        if (secureWasSet == null) secureWasSet = (window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      } else {
        if (secureWasSet == false) window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        secureWasSet = null
      }
    }
  }

  @ReactMethod fun ring() {
    context.runOnUiQueueThread {
      context.stopService(Intent(context, VoxaIncomingCallService::class.java))
      if (ringtone != null || audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return@runOnUiQueueThread
      ringtone = RingtoneManager.getRingtone(context, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
      if (Build.VERSION.SDK_INT >= 28) ringtone?.isLooping = true
      ringtone?.play()
    }
  }

  @ReactMethod fun stopRinging() {
    context.runOnUiQueueThread { ringtone?.stop(); ringtone = null; context.stopService(Intent(context, VoxaIncomingCallService::class.java)) }
  }

  @ReactMethod fun incoming(callId: String, kind: String, expires: Double, promise: Promise) {
    if (!Regex("^[a-fA-F0-9-]{36}$").matches(callId) || (kind != "call" && kind != "group-call") || expires <= System.currentTimeMillis()) {
      promise.resolve(false); return
    }
    val service = Intent(context,VoxaIncomingCallService::class.java).putExtra("callId",callId).putExtra("kind",kind).putExtra("expires",expires.toLong())
    try {
      if(Build.VERSION.SDK_INT >= 26) context.startForegroundService(service) else context.startService(service)
      promise.resolve(true)
    } catch (error: Exception) {
      try {
        context.getSystemService(android.app.NotificationManager::class.java).notify(VoxaIncomingCallService.NOTIFICATION_ID,
          VoxaIncomingCallService.makeNotification(context,callId,kind,(expires.toLong()-System.currentTimeMillis()).coerceIn(1,60000)))
        promise.resolve(true)
      } catch (ignored: Exception) { promise.reject("CALL_NOTIFICATION","Allow VOXA notifications in Android settings.") }
    }
  }
  @ReactMethod fun cancelIncoming(callId: String) {
    if(VoxaIncomingCallService.currentCallId==callId)context.stopService(Intent(context,VoxaIncomingCallService::class.java))
  }
  @ReactMethod fun notificationStatus(promise: Promise) {
    val manager=context.getSystemService(android.app.NotificationManager::class.java)
    val result=Arguments.createMap()
    result.putBoolean("enabled",Build.VERSION.SDK_INT<24||manager.areNotificationsEnabled())
    result.putBoolean("fullScreenAllowed",Build.VERSION.SDK_INT<34||manager.canUseFullScreenIntent())
    promise.resolve(result)
  }
  @ReactMethod fun incomingCallSettings() {
    val action=if(Build.VERSION.SDK_INT>=34) android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT else android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS
    context.startActivity(Intent(action,Uri.parse("package:"+context.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  @ReactMethod fun start(video: Boolean) {
    context.runOnUiQueueThread {
      if (previousMode == null) {
        previousMode = audio.mode
        previousSpeaker = audio.isSpeakerphoneOn
      }
      videoCall = video
      val service = Intent(context, VoxaCallService::class.java).putExtra("video", video)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service) else context.startService(service)
      audio.mode = AudioManager.MODE_IN_COMMUNICATION
      if (Build.VERSION.SDK_INT >= 26) {
        focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
          .setOnAudioFocusChangeListener { }.build()
        audio.requestAudioFocus(focus!!)
      }
      currentActivity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      speaker(video)
    }
  }

  @ReactMethod fun speaker(enabled: Boolean) {
    context.runOnUiQueueThread {
      if (Build.VERSION.SDK_INT >= 31) {
        val type = if (enabled) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
        val device = audio.availableCommunicationDevices.firstOrNull { it.type == type }
        if (device != null) audio.setCommunicationDevice(device)
      } else {
        @Suppress("DEPRECATION")
        audio.isSpeakerphoneOn = enabled
      }
      proximity?.let { if (it.isHeld) it.release() }
      proximity = null
      if (!videoCall && !enabled) {
        val power = context.getSystemService(PowerManager::class.java)
        if (power.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
          proximity = power.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "VOXA:AudioProximity")
          proximity?.acquire(4 * 60 * 60 * 1000L)
        }
      }
    }
  }

  @ReactMethod fun stop() {
    context.runOnUiQueueThread {
      ringtone?.stop()
      ringtone = null
      context.stopService(Intent(context, VoxaCallService::class.java))
      context.stopService(Intent(context, VoxaIncomingCallService::class.java))
      proximity?.let { if (it.isHeld) it.release() }
      proximity = null
      if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice()
      if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) }
      focus = null
      previousMode?.let {
        audio.mode = it
        @Suppress("DEPRECATION")
        audio.isSpeakerphoneOn = previousSpeaker
      }
      previousMode = null
      currentActivity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  @ReactMethod fun openDocument(uri: String, mime: String, promise: Promise) {
    try {
      val intent = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(uri), mime)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
      context.startActivity(intent)
      promise.resolve(null)
    } catch (error: Exception) { promise.reject("DOCUMENT_OPEN", "Install an app that can open this document.") }
  }

  override fun invalidate() { stop(); super.invalidate() }
}

class VoxaCallPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(VoxaCallModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
