
package com.vinni.voice.screen_share

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import io.livekit.android.ConnectOptions
import io.livekit.android.LiveKit
import io.livekit.android.LiveKitOverrides
import io.livekit.android.RoomOptions
import io.livekit.android.room.Room
import io.livekit.android.room.track.screencapture.ScreenCaptureParams
import io.livekit.android.room.track.screencapture.ScreenCaptureService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

@TauriPlugin
class ExamplePlugin(private val activity: Activity) : Plugin(activity) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var permissionData: Intent? = null
    private var screenRoom: Room? = null

    @Command
    fun requestPermission(invoke: Invoke) {
        val manager = activity.getSystemService(
            Context.MEDIA_PROJECTION_SERVICE
        ) as MediaProjectionManager

        val intent = manager.createScreenCaptureIntent()
        startActivityForResult(invoke, intent, "onPermissionResult")
    }

    @ActivityCallback
    private fun onPermissionResult(
        invoke: Invoke,
        result: Int,
        data: Intent?
    ) {
        val authorized = result == Activity.RESULT_OK && data != null

        permissionData = if (authorized) data else null

        val response = JSObject()
        response.put("authorized", authorized)
        invoke.resolve(response)
    }

    @Command
    fun start(invoke: Invoke) {
        val projectionData = permissionData

        if (projectionData == null) {
            invoke.reject("Permissão de captura de tela não concedida.")
            return
        }

        if (screenRoom != null) {
            invoke.reject("O compartilhamento já está iniciado.")
            return
        }

        val args = invoke.getArgs()
        val serverUrl = args.getString("serverUrl")
        val token = args.getString("token")

        if (serverUrl.isBlank() || token.isBlank()) {
            invoke.reject("Endereço do servidor ou token inválido.")
            return
        }

        permissionData = null

        scope.launch {
            try {
                LiveKit.init(activity.applicationContext)

                val room = LiveKit.create(
                    activity,
                    RoomOptions(),
                    LiveKitOverrides()
                )

                screenRoom = room

                val options = ConnectOptions(
                    autoSubscribe = false,
                    audio = false,
                    video = false
                )

                room.connect(serverUrl, token, options)

                val notification = createScreenNotification()

                val params = ScreenCaptureParams(
                    projectionData,
                    ScreenCaptureService.DEFAULT_NOTIFICATION_ID,
                    notification
                ) {
                    scope.launch {
                        stopRoom()
                    }
                }

                val started = room.localParticipant.setScreenShareEnabled(
                    true,
                    params
                )

                if (!started) {
                    stopRoom()
                    invoke.reject("O LiveKit não conseguiu iniciar a captura.")
                    return@launch
                }

                val response = JSObject()
                response.put("started", true)
                invoke.resolve(response)

            } catch (e: Exception) {
                stopRoom()
                invoke.reject(
                    e.message ?: "Erro ao iniciar o compartilhamento."
                )
            }
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        scope.launch {
            try {
                stopRoom()

                val response = JSObject()
                response.put("stopped", true)
                invoke.resolve(response)

            } catch (e: Exception) {
                invoke.reject(
                    e.message ?: "Erro ao parar o compartilhamento."
                )
            }
        }
    }

    private fun createScreenNotification(): Notification {
        val channelId = ScreenCaptureService.DEFAULT_CHANNEL_ID

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = activity.getSystemService(
                Context.NOTIFICATION_SERVICE
            ) as NotificationManager

            val channel = NotificationChannel(
                channelId,
                "Compartilhamento de tela",
                NotificationManager.IMPORTANCE_LOW
            )

            manager.createNotificationChannel(channel)
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(activity, channelId)
        } else {
            Notification.Builder(activity)
        }

        return builder
            .setContentTitle("VINNI VOICE")
            .setContentText("Sua tela está sendo compartilhada.")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .build()
    }

    private fun stopRoom() {
        val room = screenRoom
        screenRoom = null

        if (room != null) {
            try {
                room.disconnect()
            } finally {
                room.release()
            }
        }
    }
}
