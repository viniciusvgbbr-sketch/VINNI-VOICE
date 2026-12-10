
package com.vinni.voice.screen_share

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.util.Log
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

    companion object {
        private const val TAG = "VinniScreenShare"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var permissionData: Intent? = null
    private var screenRoom: Room? = null

    @Command
    fun requestPermission(invoke: Invoke) {
        Log.i(TAG, "ETAPA 1: solicitando permissão de captura")

        try {
            val manager = activity.getSystemService(
                Context.MEDIA_PROJECTION_SERVICE
            ) as MediaProjectionManager

            val intent = manager.createScreenCaptureIntent()

            startActivityForResult(invoke, intent, "onPermissionResult")

            Log.i(TAG, "ETAPA 1: tela de autorização aberta")
        } catch (e: Exception) {
            Log.e(TAG, "ERRO na solicitação de permissão", e)
            invoke.reject(e.message ?: "Erro ao solicitar permissão.")
        }
    }

    @ActivityCallback
    private fun onPermissionResult(
        invoke: Invoke,
        result: Int,
        data: Intent?
    ) {
        val authorized = result == Activity.RESULT_OK && data != null

        Log.i(TAG, "ETAPA 2: resultado da autorização = $authorized")

        permissionData = if (authorized) data else null

        val response = JSObject()
        response.put("authorized", authorized)
        invoke.resolve(response)
    }

    @Command
    fun start(invoke: Invoke) {
        Log.i(TAG, "ETAPA 3: comando start recebido")

        val projectionData = permissionData

        if (projectionData == null) {
            Log.e(TAG, "ERRO: dados de autorização estão vazios")
            invoke.reject("Permissão de captura de tela não concedida.")
            return
        }

        if (screenRoom != null) {
            Log.e(TAG, "ERRO: já existe uma sala de compartilhamento")
            invoke.reject("O compartilhamento já está iniciado.")
            return
        }

        val args = invoke.getArgs()
        val serverUrl = args.getString("serverUrl")
        val token = args.getString("token")

        if (serverUrl.isBlank() || token.isBlank()) {
            Log.e(TAG, "ERRO: endereço ou token inválido")
            invoke.reject("Endereço do servidor ou token inválido.")
            return
        }

        permissionData = null

        scope.launch {
            try {
                Log.i(TAG, "ETAPA 4: inicializando LiveKit")

                LiveKit.init(activity.applicationContext)

                Log.i(TAG, "ETAPA 5: criando sala LiveKit")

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

                Log.i(TAG, "ETAPA 6: conectando ao servidor LiveKit")

                room.connect(serverUrl, token, options)

                Log.i(TAG, "ETAPA 7: conexão LiveKit concluída")

                val notification = createScreenNotification()

                val params = ScreenCaptureParams(
                    projectionData,
                    ScreenCaptureService.DEFAULT_NOTIFICATION_ID,
                    notification
                ) {
                    Log.i(TAG, "Serviço de captura encerrado")
                    scope.launch {
                        stopRoom()
                    }
                }

                Log.i(TAG, "ETAPA 8: iniciando captura da tela")

                val started = room.localParticipant.setScreenShareEnabled(
                    true,
                    params
                )

                Log.i(TAG, "ETAPA 9: resultado da captura = $started")

                if (!started) {
                    stopRoom()
                    invoke.reject("O LiveKit não conseguiu iniciar a captura.")
                    return@launch
                }

                val response = JSObject()
                response.put("started", true)
                invoke.resolve(response)

                Log.i(TAG, "SUCESSO: compartilhamento iniciado")

            } catch (e: Exception) {
                Log.e(TAG, "FALHA durante o compartilhamento", e)

                stopRoom()

                invoke.reject(
                    "${e.javaClass.simpleName}: ${e.message ?: "Erro desconhecido"}"
                )
            }
        }
    }

    @Command
    fun stop(invoke: Invoke) {
        Log.i(TAG, "Comando stop recebido")

        scope.launch {
            try {
                stopRoom()

                val response = JSObject()
                response.put("stopped", true)
                invoke.resolve(response)

                Log.i(TAG, "Compartilhamento encerrado")

            } catch (e: Exception) {
                Log.e(TAG, "Erro ao encerrar compartilhamento", e)
                invoke.reject(e.message ?: "Erro ao parar o compartilhamento.")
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
                room.release()
            } catch (e: Exception) {
                Log.e(TAG, "Erro ao liberar sala LiveKit", e)
            }
        }
    }
}
