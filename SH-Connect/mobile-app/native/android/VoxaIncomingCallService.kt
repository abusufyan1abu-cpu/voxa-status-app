package com.voxa.app

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.*
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Only rings and displays an incoming call. Microphone/camera start after acceptance in the UI. */
class VoxaIncomingCallService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private val timeout = Runnable { stopSelf() }
  override fun onBind(intent: Intent?): IBinder? = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == "silence") { stopSelf(); return START_NOT_STICKY }
    val id = intent?.getStringExtra("callId") ?: return START_NOT_STICKY.also { stopSelf() }
    val kind = intent.getStringExtra("kind") ?: "call"
    currentCallId=id
    val expires = intent.getLongExtra("expires", 0L)
    val remaining = (expires - System.currentTimeMillis()).coerceAtMost(60000L)
    if (remaining <= 0) { stopSelf(); return START_NOT_STICKY }
    val notification = makeNotification(this, id, kind, remaining)
    if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
    else startForeground(NOTIFICATION_ID, notification)
    handler.removeCallbacks(timeout); handler.postDelayed(timeout, remaining)
    return START_NOT_STICKY
  }
  override fun onTimeout(startId: Int) { stopSelf() }
  override fun onDestroy() {
    currentCallId=null
    handler.removeCallbacks(timeout)
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else @Suppress("DEPRECATION") stopForeground(true)
    super.onDestroy()
  }
  companion object {
    var currentCallId: String? = null
    const val NOTIFICATION_ID = 2102
    fun makeNotification(context: Context, id: String, kind: String, remaining: Long): Notification {
      val manager = context.getSystemService(NotificationManager::class.java)
      val channelId = "voxa-incoming-calls-v2"
      if (Build.VERSION.SDK_INT >= 26) {
        val channel = NotificationChannel(channelId, "Incoming VOXA calls", NotificationManager.IMPORTANCE_HIGH)
        channel.description = "Ringing for incoming audio, video and group calls"
        channel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        channel.enableVibration(true)
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
        manager.createNotificationChannel(channel)
      }
      val uri = Uri.parse("voxa://incoming-call?callId=" + Uri.encode(id) + "&kind=" + Uri.encode(kind))
      val open = Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(uri)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      val pending = PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val fullscreen = Intent(context, VoxaIncomingCallActivity::class.java).setData(uri)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      val fullPending = PendingIntent.getActivity(context, id.hashCode(), fullscreen, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val silence = PendingIntent.getService(context, id.hashCode(), Intent(context,VoxaIncomingCallService::class.java).setAction("silence"), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, channelId) else Notification.Builder(context)
      builder.setSmallIcon(R.mipmap.ic_launcher).setContentTitle(if(kind=="group-call") "Incoming VOXA group call" else "Incoming VOXA call")
        .setContentText("Open VOXA to answer").setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(pending).setOngoing(true).setOnlyAlertOnce(true).setPriority(Notification.PRIORITY_MAX)
        .addAction(0,"Open call",pending).addAction(0,"Silence",silence)
      if (Build.VERSION.SDK_INT >= 26) builder.setTimeoutAfter(remaining)
      if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()) builder.setFullScreenIntent(fullPending,true)
      return builder.build().also { it.flags = it.flags or Notification.FLAG_INSISTENT }
    }
  }
}

/** The lock-screen window exposes no conversation content. Opening a call still uses the authenticated app. */
class VoxaIncomingCallActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
    val layout = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL; gravity = android.view.Gravity.CENTER
      setPadding(40,60,40,60); setBackgroundColor(0xff0a192f.toInt())
    }
    layout.addView(TextView(this).apply { text="Incoming VOXA call"; textSize=27f; setTextColor(0xffffffff.toInt()); gravity=android.view.Gravity.CENTER })
    layout.addView(Button(this).apply { text="Open call"; setOnClickListener {
      startActivity(Intent(this@VoxaIncomingCallActivity,MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(intent.data)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)); finish()
    } })
    layout.addView(Button(this).apply { text="Silence"; setOnClickListener {
      stopService(Intent(this@VoxaIncomingCallActivity,VoxaIncomingCallService::class.java)); finish()
    } })
    setContentView(layout)
    Handler(Looper.getMainLooper()).postDelayed({ if(!isFinishing)finish() },60000)
  }
}
