import { check, type Update } from '@tauri-apps/plugin-updater'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  register,
  unregister,
} from '@tauri-apps/plugin-global-shortcut'
import { Room, RoomEvent, Track } from 'livekit-client'
import { addPluginListener, invoke, isTauri } from '@tauri-apps/api/core'
import { supabase } from './supabase'
import './App.css'
import FriendsPage from './friends/FriendsPage'
import { useFriendRequestsCount } from './friends/useFriendRequestsCount'
import './friends/friends.css'
import MessagesPage, { type DmOpenRequest } from './messages/MessagesPage'
import DmToastView from './messages/DmToastView'
import {
  requestDmNotificationPermission,
  useDmNotifications,
} from './messages/useDmNotifications'
import './messages/messages.css'
import { usePresenceHeartbeat } from './presence/usePresenceHeartbeat'
import { setPresenceOffline } from './presence/presenceApi'
import { useRoomInvites } from './invites/useRoomInvites'
import InviteToastView from './invites/InviteToastView'
import type { RoomInvite } from './invites/invitesApi'
import './invites/invites.css'

const ANDROID_UPDATE_MANIFEST_URL =
  'https://github.com/viniciusvgbbr-sketch/VINNI-VOICE/releases/latest/download/android-update.json'

type AndroidUpdateInfo = {
  version: string
  body: string
  versionCode: number
  apkUrl: string
  sha256: string
}

type AndroidDownloadProgress = {
  stage: 'downloading' | 'verifying'
  progress: number
  downloadedBytes: number
  totalBytes: number
}

type RoomType = {
  id: string
  name: string
  invite_code: string
  owner_id: string
  created_at: string
  max_participants: number
  membersCount?: number
  onlineCount?: number
}

type VoiceParticipant = {
  identity: string
  name: string
  isLocal: boolean
  isSpeaking: boolean
  isMicrophoneEnabled: boolean
}

type ScreenShareItem = {
  identity: string
  name: string
  track: any
}
type ChatMessage = {
  id: string
  room_id: string
  user_id: string
  sender_name: string
  content: string
  attachment_path: string | null
  attachment_type: string | null
  created_at: string
  attachmentUrl?: string | null
}
function ScreenShareVideo({ track, name }: { track: any; name: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const videoElement = videoRef.current
    if (!videoElement) return

    track.attach(videoElement)
    videoElement.play().catch(() => undefined)

    return () => {
      track.detach(videoElement)
    }
  }, [track])

  return (
    <div className="screen-share-view">
      <div className="screen-share-view-heading">TELA DE {name.toUpperCase()}</div>
      <video ref={videoRef} autoPlay playsInline className="screen-share-video" />
    </div>
  )
}

type UpdateNoticeProps = {
  update: Update | AndroidUpdateInfo | null
  installing: boolean
  progress: number
  progressStatus: string
  error: string
  onLater: () => void
  onInstall: () => void
}

function UpdateNotice({
  update,
  installing,
  progress,
  progressStatus,
  error,
  onLater,
  onInstall,
}: UpdateNoticeProps) {
  if (!update) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vinni-update-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(0,0,0,0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: 440,
          padding: 28,
          border: '1px solid rgba(214,170,76,0.5)',
          borderRadius: 18,
          background: '#111',
          color: '#fff',
          textAlign: 'center',
          boxShadow: '0 20px 70px rgba(0,0,0,0.55)',
        }}
      >
        <div style={{ fontSize: 38, marginBottom: 12 }}>🎉</div>

        <h2
          id="vinni-update-title"
          style={{ color: '#d6aa4c', margin: '0 0 12px' }}
        >
          NOVA VERSÃO DISPONÍVEL
        </h2>

        <p style={{ color: '#ccc', marginBottom: 8 }}>
          Uma nova versão do VINNI VOICE está pronta!
        </p>

        <p style={{ color: '#d6aa4c', fontWeight: 'bold' }}>
          Versão {update.version}
        </p>

        {update.body && (
          <p style={{ color: '#aaa', fontSize: 13, whiteSpace: 'pre-wrap' }}>
            {update.body}
          </p>
        )}

        {(installing || progressStatus) && (
          <div style={{ margin: '22px 0' }}>
            <p>{progressStatus || `Baixando atualização... ${progress}%`}</p>
            <div style={{ height: 8, background: '#333', borderRadius: 10, overflow: 'hidden' }}>
              <div style={{ width: `${progress}%`, height: '100%', background: '#d6aa4c', transition: 'width 0.2s' }} />
            </div>
            {progress > 0 && <small style={{ color: '#aaa' }}>{progress}%</small>}
          </div>
        )}

        {error && (
          <p style={{ color: '#ff6b6b', fontSize: 13 }}>
            {error}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            gap: 12,
            marginTop: 26,
            flexDirection: 'column',
          }}
        >
          <button
            onClick={onInstall}
            disabled={installing}
            style={{
              padding: 14,
              border: 'none',
              borderRadius: 9,
              background: '#d6aa4c',
              color: '#111',
              fontWeight: 'bold',
              cursor: installing ? 'not-allowed' : 'pointer',
              opacity: installing ? 0.6 : 1,
            }}
          >
            {installing ? 'INSTALANDO...' : 'ATUALIZAR AGORA'}
          </button>

          <button
            onClick={onLater}
            disabled={installing}
            style={{
              padding: 13,
              border: '1px solid #555',
              borderRadius: 9,
              background: 'transparent',
              color: '#fff',
              cursor: installing ? 'not-allowed' : 'pointer',
              opacity: installing ? 0.5 : 1,
            }}
          >
            ATUALIZAR DEPOIS
          </button>
        </div>
      </section>
    </div>
  )
}

function App() {
  const [isRegister, setIsRegister] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [user, setUser] = useState<any>(null)

  const [rooms, setRooms] = useState<RoomType[]>([])
  const [activeRoom, setActiveRoom] = useState<RoomType | null>(null)
  const [roomName, setRoomName] = useState('')
  const [maxParticipants, setMaxParticipants] = useState(10)
  const [inviteCode, setInviteCode] = useState('')
  const [loadingRooms, setLoadingRooms] = useState(false)
    // ATUALIZAÇÕES DO VINNI VOICE
  const [availableUpdate, setAvailableUpdate] = useState<Update | AndroidUpdateInfo | null>(null)
  const [installingUpdate, setInstallingUpdate] = useState(false)
  const [updateProgress, setUpdateProgress] = useState(0)
  const [updateProgressStatus, setUpdateProgressStatus] = useState('')
  const [updateError, setUpdateError] = useState('')
    // ESTADOS DO CHAT DA SALA
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatText, setChatText] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const [chatSending, setChatSending] = useState(false)
  const [chatSelectedFile, setChatSelectedFile] = useState<File | null>(null)
const [chatPreviewUrl, setChatPreviewUrl] = useState<string | null>(null)
// CRIA A PRÉVIA DO ANEXO ANTES DO ENVIO
useEffect(() => {
  if (!chatSelectedFile) {
    setChatPreviewUrl(null)
    return
  }

  const previewUrl = URL.createObjectURL(chatSelectedFile)
  setChatPreviewUrl(previewUrl)

  return () => {
    URL.revokeObjectURL(previewUrl)
  }
}, [chatSelectedFile])

  // Recebe o progresso nativo do download Android.
  useEffect(() => {
    if (!isTauri() || !/Android/i.test(navigator.userAgent)) return

    let disposed = false
    let listener: { unregister: () => Promise<void> } | null = null

    void addPluginListener<AndroidDownloadProgress>(
      'screen-share',
      'download-progress',
      (event) => {
        if (disposed) return
        setUpdateProgress(Math.max(0, Math.min(100, event.progress)))
        const downloadedMb = (event.downloadedBytes / (1024 * 1024)).toFixed(1)
        setUpdateProgressStatus(
          event.stage === 'verifying'
            ? 'Download concluído. Verificando integridade e assinatura...'
            : event.totalBytes > 0
              ? `Baixando APK... ${event.progress}%`
              : `Baixando APK... ${downloadedMb} MB`,
        )
      },
    ).then((registered) => {
      if (disposed) {
        void registered.unregister()
      } else {
        listener = registered
      }
    }).catch((error) => {
      console.error('Não foi possível registrar o progresso do atualizador:', error)
    })

    return () => {
      disposed = true
      if (listener) void listener.unregister()
    }
  }, [])

  // VERIFICAR ATUALIZAÇÕES: Android usa instalador nativo; desktop mantém Tauri Updater.
  useEffect(() => {
    if (!isTauri()) return

    let cancelled = false

    async function checkForUpdates() {
      try {
        if (/Android/i.test(navigator.userAgent)) {
          const result = await invoke<{ updateAvailable: boolean; version: string; versionCode: number; apkUrl: string; sha256: string; notes?: string }>(
            'plugin:screen-share|check_update',
            { manifestUrl: ANDROID_UPDATE_MANIFEST_URL },
          )
          if (!cancelled && result.updateAvailable) {
            setUpdateProgressStatus('')
            setAvailableUpdate({
              version: result.version,
              body: result.notes || 'Melhorias e correções do VINNI VOICE.',
              versionCode: result.versionCode,
              apkUrl: result.apkUrl,
              sha256: result.sha256,
            })
          }
          return
        }

        const update = await check()
        if (cancelled) {
          await update?.close()
          return
        }
        if (update) setAvailableUpdate(update)
      } catch (error) {
        console.error('Erro ao verificar atualizações:', error)
      }
    }

    void checkForUpdates()
    return () => { cancelled = true }
  }, [])

  // Solicitar notificacoes Android sem bloquear as funcoes de voz.
  useEffect(() => {
    if (!isTauri() || !/Android/i.test(navigator.userAgent)) return

    let cancelled = false

    async function requestNotifications() {
      try {
        const result = await invoke<{ granted: boolean }>(
          'plugin:screen-share|request_notification_permission'
        )

        if (!cancelled) {
          console.info(
            result.granted
              ? 'Permissao de notificacoes concedida.'
              : 'Permissao de notificacoes nao concedida.'
          )
        }
      } catch (error) {
        console.error('Erro ao solicitar notificacoes:', error)
      }
    }

    void requestNotifications()

    return () => {
      cancelled = true
    }
  }, [])
  const chatFileInputRef = useRef<HTMLInputElement | null>(null)
  const chatMessagesEndRef = useRef<HTMLDivElement | null>(null)

  // Estados da comunicação por voz
  const liveKitRoomRef = useRef<Room | null>(null)
  const uiSoundContextRef = useRef<AudioContext | null>(null)
  const krispProcessorRef = useRef<any>(null)
  const krispTrackRef = useRef<any>(null)
  const [voiceStatus, setVoiceStatus] = useState('Desconectado')
  const [voiceError, setVoiceError] = useState('')
  const [isMicEnabled, setIsMicEnabled] = useState(false)
  // TESTE DE RETORNO DO PRÓPRIO MICROFONE
  const [isMicMonitoring, setIsMicMonitoring] = useState(false)
  const micMonitorRef = useRef<HTMLAudioElement | null>(null)
  const [noiseSuppressionEnabled, setNoiseSuppressionEnabled] = useState(
  () => localStorage.getItem('vinni_noise_suppression') !== 'false'
)
  const [showSettings, setShowSettings] = useState(false)
  // Sistema de amigos (etapa 1)
  const [showFriends, setShowFriends] = useState(false)
  // Mensagens privadas (etapa 2)
  const [showMessages, setShowMessages] = useState(false)
  // Navegação dentro da sala sem encerrar a conexão de voz.
  const [roomPanel, setRoomPanel] = useState<'friends' | 'messages' | null>(null)
  const [dmOpenRequest, setDmOpenRequest] = useState<DmOpenRequest | null>(null)
  const [activeDmConversationId, setActiveDmConversationId] = useState<string | null>(null)
  const [editingShortcut, setEditingShortcut] = useState<'mic' | 'screen' | null>(null)
  const [micLoading, setMicLoading] = useState(false)
  const [isScreenSharing, setIsScreenSharing] = useState(false)
const [screenShareLoading, setScreenShareLoading] = useState(false)

// ATALHOS GLOBAIS
const [micShortcut, setMicShortcut] = useState(
  () => localStorage.getItem('vinni_mic_shortcut') || 'PageUp'
)

const [screenShortcut, setScreenShortcut] = useState(
  () => localStorage.getItem('vinni_screen_shortcut') || 'CommandOrControl+Shift+S'
)

const micToggleRef = useRef<() => Promise<void>>(async () => {})
const screenToggleRef = useRef<() => Promise<void>>(async () => {})
const shortcutQueueRef = useRef<Promise<void>>(Promise.resolve())

// Desbloqueia o audio do WebView/navegador no primeiro gesto do usuario.
useEffect(() => {
  const unlockAudio = () => {
    try {
      if (!uiSoundContextRef.current) {
        uiSoundContextRef.current = new AudioContext()
      }
      if (uiSoundContextRef.current.state === 'suspended') {
        void uiSoundContextRef.current.resume().catch((error) => {
          console.warn('VINNI: nao foi possivel liberar os sons da sala:', error)
        })
      }
    } catch (error) {
      console.warn('VINNI: audio de interface indisponivel:', error)
    }
  }

  window.addEventListener('pointerdown', unlockAudio, { passive: true })
  window.addEventListener('touchstart', unlockAudio, { passive: true })
  window.addEventListener('keydown', unlockAudio)

  return () => {
    window.removeEventListener('pointerdown', unlockAudio)
    window.removeEventListener('touchstart', unlockAudio)
    window.removeEventListener('keydown', unlockAudio)
    const context = uiSoundContextRef.current
    uiSoundContextRef.current = null
    if (context && context.state !== 'closed') {
      void context.close().catch(() => undefined)
    }
  }
}, [])

// Sons locais de interface: nunca sao publicados no microfone/LiveKit.
function playRoomSound(kind: 'join' | 'leave' | 'mic-on' | 'mic-off') {
  const context = uiSoundContextRef.current
  if (!context || context.state !== 'running') return

  const patterns: Record<typeof kind, number[]> = {
    join: [587.33, 783.99],
    leave: [783.99, 587.33],
    'mic-on': [880],
    'mic-off': [523.25],
  }
  const notes = patterns[kind]
  const now = context.currentTime

  notes.forEach((frequency, index) => {
    const startAt = now + index * 0.095
    const duration = kind === 'mic-on' || kind === 'mic-off' ? 0.105 : 0.12
    const oscillator = context.createOscillator()
    const gain = context.createGain()

    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, startAt)
    gain.gain.setValueAtTime(0.0001, startAt)
    gain.gain.exponentialRampToValueAtTime(0.210, startAt + 0.018)
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(startAt)
    oscillator.stop(startAt + duration + 0.01)
  })
}

  const [screenShares, setScreenShares] = useState<ScreenShareItem[]>([])
  const [watchingScreenShareIds, setWatchingScreenShareIds] = useState<string[]>([])
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipant[]>([])
  const [participantVolumes, setParticipantVolumes] = useState<Record<string, number>>({})
  const participantVolumesRef = useRef<Record<string, number>>({})
  const audioElementsByParticipantRef = useRef<Map<string, Set<HTMLMediaElement>>>(new Map())
  // Contador de solicitações de amizade recebidas (tempo real).
  const incomingFriendRequests = useFriendRequestsCount(user?.id ?? null)
  // Mensagens privadas: não lidas + avisos (silencioso dentro de uma sala de voz).
  const dmNotifications = useDmNotifications({
    userId: user?.id ?? null,
    activeConversationId: showMessages ? activeDmConversationId : null,
    silent: activeRoom !== null,
  })
  const { setOpenRequestHandler: setDmOpenHandler } = dmNotifications

  // Etapa 3: presença global (heartbeat de 30s) e convites para salas.
  usePresenceHeartbeat(user?.id ?? null)
  const roomInvites = useRoomInvites({
    userId: user?.id ?? null,
    silent: activeRoom !== null,
  })
  const friendsBadgeCount = incomingFriendRequests + roomInvites.invites.length

  // Aceitar convite: o servidor entra na sala (join_room_by_code) e o app abre a sala
  // pelo fluxo existente (handleOpenRoom), sem alterar LiveKit nem salas.
  async function handleRespondRoomInvite(invite: RoomInvite, accept: boolean) {
    const result = await roomInvites.respond(invite.id, accept)
    if (!accept || result?.status !== 'accepted') return

    const roomId = result.room_id ?? invite.room_id
    const { data: room, error } = await supabase
      .from('rooms')
      .select('id, name, invite_code, owner_id, created_at, max_participants')
      .eq('id', roomId)
      .maybeSingle()

    if (error || !room) {
      setMessage('Você entrou na sala. Abra-a em MINHAS SALAS.')
      setShowFriends(false)
      setShowMessages(false)
      await loadRooms()
      return
    }

    setShowSettings(false)
    setShowFriends(false)
    setShowMessages(false)
    handleOpenRoom(room as RoomType)
    void loadRooms()
  }

  function openMessages(friendId: string | null) {
    requestDmNotificationPermission()
    setShowSettings(false)
    setShowFriends(false)
    setDmOpenRequest(friendId ? { friendId, nonce: Date.now() } : null)
    setShowMessages(true)
  }

  // Clique na notificação do sistema abre a conversa correspondente.
  useEffect(() => {
    setDmOpenHandler((_conversationId, senderId) => {
      setShowSettings(false)
      setShowFriends(false)
      setDmOpenRequest({ friendId: senderId, nonce: Date.now() })
      setShowMessages(true)
    })
  }, [setDmOpenHandler])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setUser(session?.user ?? null)
      }
    )

    return () => listener.subscription.unsubscribe()
}, [])

useEffect(() => {
  if (!editingShortcut) return

  const handleShortcutKey = (event: KeyboardEvent) => {
    event.preventDefault()
    event.stopPropagation()

    if (event.key === 'Escape') {
      setEditingShortcut(null)
      return
    }

    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) {
      return
    }

    const parts: string[] = []

    if (event.ctrlKey || event.metaKey) {
      parts.push('CommandOrControl')
    }

    if (event.altKey) parts.push('Alt')
    if (event.shiftKey) parts.push('Shift')

    const key = event.key.length === 1
      ? event.key.toUpperCase()
      : event.key

    parts.push(key)

    const shortcut = parts.join('+')

    if (
      editingShortcut === 'mic' &&
      shortcut === screenShortcut
    ) {
      return
    }

    if (
      editingShortcut === 'screen' &&
      shortcut === micShortcut
    ) {
      return
    }

    if (editingShortcut === 'mic') {
      setMicShortcut(shortcut)
      localStorage.setItem('vinni_mic_shortcut', shortcut)
    } else {
      setScreenShortcut(shortcut)
      localStorage.setItem('vinni_screen_shortcut', shortcut)
    }

    setEditingShortcut(null)
  }

  window.addEventListener('keydown', handleShortcutKey)

  return () => {
    window.removeEventListener('keydown', handleShortcutKey)
  }
}, [editingShortcut, micShortcut, screenShortcut])

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true)

    try {
      const { data, error } = await supabase
        .from('rooms')
        .select('id, name, invite_code, owner_id, created_at, max_participants')
        .order('created_at', { ascending: false })

      if (error) throw error

      const roomList = data || []
      const onlineSince = new Date(Date.now() - 45_000).toISOString()

      const { data: presenceRows, error: presenceError } = await supabase
        .from('room_presence')
        .select('room_id, user_id, last_seen')
        .gt('last_seen', onlineSince)

      if (presenceError) throw presenceError

      const onlineCounts = new Map<string, number>()
      ;(presenceRows || []).forEach((presence) => {
        onlineCounts.set(
          presence.room_id,
          (onlineCounts.get(presence.room_id) ?? 0) + 1
        )
      })

      const roomsWithCounts = await Promise.all(
        roomList.map(async (room) => {
          const { count, error: countError } = await supabase
            .from('room_members')
            .select('id', { count: 'exact', head: true })
            .eq('room_id', room.id)

          if (countError) throw countError

          return {
            ...room,
            membersCount: count ?? 0,
            onlineCount: onlineCounts.get(room.id) ?? 0,
          }
        })
      )

      setRooms(roomsWithCounts)
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível carregar as salas.')
    } finally {
      setLoadingRooms(false)
    }
  }, [])

  useEffect(() => {
    if (user) {
      loadRooms()
    } else {
      setRooms([])
    }
  }, [user, loadRooms])

  // Restaura a sala aberta após F5/recarregamento. A conexão LiveKit será
  // recriada pelo efeito de voz; por segurança, o microfone volta desligado.
  useEffect(() => {
    if (!user?.id) return

    let cancelled = false
    const storageKey = `vinni_active_room_${user.id}`
    const savedRoomId = localStorage.getItem(storageKey)
    if (!savedRoomId) return

    async function restoreActiveRoom() {
      try {
        const [{ data: room, error: roomError }, { data: membership, error: membershipError }] = await Promise.all([
          supabase
            .from('rooms')
            .select('id, name, invite_code, owner_id, created_at, max_participants')
            .eq('id', savedRoomId)
            .maybeSingle(),
          supabase
            .from('room_members')
            .select('id')
            .eq('room_id', savedRoomId)
            .eq('user_id', user.id)
            .maybeSingle(),
        ])

        if (cancelled) return
        if (roomError) throw roomError
        if (membershipError) throw membershipError

        if (!room || !membership) {
          localStorage.removeItem(storageKey)
          return
        }

        setActiveRoom(room as RoomType)
        setMessage('Sala restaurada. Reconectando ao áudio...')
      } catch (error) {
        console.error('VINNI: não foi possível restaurar a sala anterior:', error)
        localStorage.removeItem(storageKey)
      }
    }

    void restoreActiveRoom()
    return () => { cancelled = true }
  }, [user?.id])

  // Atualiza automaticamente quando alguém entra ou sai de uma sala.
  useEffect(() => {
    if (!user) return

    const channel = supabase
      .channel(`room-members-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'room_members',
        },
        () => {
          loadRooms()
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'room_presence',
        },
        () => {
          loadRooms()
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [user, loadRooms])

  // Registra presença somente enquanto o usuário estiver dentro da sala.
  // O heartbeat renova a presença; registros antigos expiram após 45 segundos.
  useEffect(() => {
    if (!activeRoom || !user) return

    const currentRoomId = activeRoom.id
    const currentUserId = user.id
    let cancelled = false

    async function updatePresence() {
      if (cancelled) return

      const { error } = await supabase
        .from('room_presence')
        .upsert(
          {
            room_id: currentRoomId,
            user_id: currentUserId,
            last_seen: new Date().toISOString(),
          },
          { onConflict: 'room_id,user_id' }
        )

      if (error && !cancelled) {
        console.error('Erro ao atualizar presença:', error.message)
      }
    }

    void updatePresence()
    const heartbeat = window.setInterval(() => {
      void updatePresence()
    }, 15_000)

    return () => {
      cancelled = true
      window.clearInterval(heartbeat)

      void supabase
        .from('room_presence')
        .delete()
        .eq('room_id', currentRoomId)
        .eq('user_id', currentUserId)
    }
  }, [activeRoom?.id, user?.id])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')

    if (password.length < 8) {
      setMessage('A senha precisa ter pelo menos 8 caracteres.')
      return
    }

    setLoading(true)

    try {
      if (isRegister) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              username: username.trim(),
            },
          },
        })

        if (error) throw error

        if (data.session) {
          setMessage('Conta criada com sucesso!')
        } else {
          setMessage('Conta criada! Confira seu e-mail para confirmar o cadastro.')
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        })

        if (error) throw error

        setMessage('Login realizado com sucesso!')
      }
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível concluir a operação.')
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')

    if (roomName.trim().length < 3) {
      setMessage('O nome da sala precisa ter pelo menos 3 caracteres.')
      return
    }

    setLoading(true)

    try {
      const { error } = await supabase.rpc('create_room', {
        p_name: roomName.trim(),
        p_max_participants: maxParticipants,
      })

      if (error) throw error

      setRoomName('')
      setMaxParticipants(10)
      setMessage('Sala criada com sucesso!')
      await loadRooms()
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível criar a sala.')
    } finally {
      setLoading(false)
    }
  }

  async function handleJoinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')

    if (!inviteCode.trim()) {
      setMessage('Digite o código de convite.')
      return
    }

    setLoading(true)

    try {
      const { error } = await supabase.rpc('join_room_by_code', {
        p_invite_code: inviteCode.trim().toUpperCase(),
      })

      if (error) throw error

      setInviteCode('')
      setMessage('Você entrou na sala com sucesso!')
      await loadRooms()
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível entrar na sala.')
    } finally {
      setLoading(false)
    }
  }

  function handleOpenRoom(room: RoomType) {
    if (user?.id) {
      localStorage.setItem(`vinni_active_room_${user.id}`, room.id)
    }
    setRoomPanel(null)
    setActiveRoom(room)
    setMessage('')
  }

  // Remove a presença no banco antes de fechar a sala.
  async function handleLeaveRoom() {
    if (!activeRoom || !user) return

    const confirmed = window.confirm(`Deseja realmente sair da sala ${activeRoom.name}?`)
    if (!confirmed) return

    const roomId = activeRoom.id
    const userId = user.id

    try {
      const { error } = await supabase
        .from('room_presence')
        .delete()
        .eq('room_id', roomId)
        .eq('user_id', userId)

      if (error) throw error
    } catch (error: any) {
      console.error('Erro ao remover presença:', error.message)
    } finally {
      if (user?.id) localStorage.removeItem(`vinni_active_room_${user.id}`)
      setRoomPanel(null)
      setActiveRoom(null)
      await loadRooms()
    }
  }

  async function handleDeleteRoom(roomId: string) {
    const confirmed = window.confirm(
      'Tem certeza que deseja excluir esta sala?'
    )

    if (!confirmed) return

    setMessage('')

    try {
      const { error } = await supabase
        .from('rooms')
        .delete()
        .eq('id', roomId)

      if (error) throw error

      setMessage('Sala excluída com sucesso!')
      await loadRooms()
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível excluir a sala.')
    }
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setMessage('Código copiado! Envie para seus amigos.')
    } catch {
      setMessage(`Código da sala: ${code}`)
    }
  }

  async function handleLogout() {
    setLoading(true)
    setMessage('')

    try {
      // Sair da conta não remove o usuário das salas.
      // Apenas fecha a sala aberta neste dispositivo e encerra a sessão.
      if (user?.id) localStorage.removeItem(`vinni_active_room_${user.id}`)
      setActiveRoom(null)
      setRoomPanel(null)
      setShowFriends(false)
      setShowMessages(false)
      setDmOpenRequest(null)
      if (user?.id) await setPresenceOffline(user.id)

      const { error } = await supabase.auth.signOut()

      if (error) throw error

      setEmail('')
      setPassword('')
      setRooms([])
      setMessage('')
    } catch (error: any) {
      setMessage(error.message || 'Não foi possível sair da conta.')
    } finally {
      setLoading(false)
    }
  }

  const displayName =
    user?.user_metadata?.username ||
    user?.email?.split('@')[0] ||
    'Jogador'
      // TRANSFORMA O CAMINHO DO ANEXO EM UM LINK TEMPORÁRIO
  async function getChatAttachmentUrl(path: string | null) {
    if (!path) return null

    const { data, error } = await supabase.storage
      .from('room-chat-media')
      .createSignedUrl(path, 86400)

    if (error) {
      console.error('Erro ao abrir anexo:', error)
      return null
    }

    return data.signedUrl
  }

  // CARREGA AS MENSAGENS E ATIVA O CHAT EM TEMPO REAL
  useEffect(() => {
    if (!activeRoom || !user) {
      setChatMessages([])
      return
    }

    let cancelled = false
    const roomId = activeRoom.id

    async function loadMessages() {
      setChatLoading(true)
      setChatError('')

      const { data, error } = await supabase
        .from('room_messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true })

      if (cancelled) return

      if (error) {
        console.error('Erro ao carregar mensagens:', JSON.stringify(error, null, 2))
        setChatError('Não foi possível carregar as mensagens.')
        setChatLoading(false)
        return
      }

      const messagesWithUrls = await Promise.all(
        (data || []).map(async (message) => ({
          ...message,
          attachmentUrl: await getChatAttachmentUrl(
            message.attachment_path
          ),
        }))
      )

      if (!cancelled) {
        setChatMessages(messagesWithUrls as ChatMessage[])
        setChatLoading(false)
      }
    }

    loadMessages()

    const channel = supabase
      .channel(`room-chat-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_messages',
          filter: `room_id=eq.${roomId}`,
        },
        async (payload) => {
          const newMessage = payload.new as ChatMessage

          const attachmentUrl = await getChatAttachmentUrl(
            newMessage.attachment_path
          )

          if (cancelled) return

          setChatMessages((current) => {
            if (current.some((message) => message.id === newMessage.id)) {
              return current
            }

            return [
              ...current,
              {
                ...newMessage,
                attachmentUrl,
              },
            ]
          })
        }
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [activeRoom?.id, user?.id])

  // ROLA AUTOMATICAMENTE PARA A ÚLTIMA MENSAGEM
  useEffect(() => {
    chatMessagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
    })
  }, [chatMessages])
    // ENVIA MENSAGENS, FOTOS E VÍDEOS
  async function handleSendChatMessage(
  event: FormEvent<HTMLFormElement>
) {
  event.preventDefault()

  if (!activeRoom || !user || chatSending) return

  const content = chatText.trim()
  const file = chatSelectedFile

  if (!content && !file) return

  if (file) {
    if (
      !file.type.startsWith('image/') &&
      !file.type.startsWith('video/')
    ) {
      setChatError('Envie somente fotos ou vídeos.')
      return
    }

    if (file.size > 50 * 1024 * 1024) {
      setChatError('O arquivo deve ter no máximo 50 MB.')
      return
    }
  }

  setChatSending(true)
  setChatError('')

  const roomId = activeRoom.id
  const userId = user.id
  let attachmentPath: string | null = null

  try {
    if (file) {
      const originalExtension = file.name.split('.').pop() || ''
      const extension = originalExtension
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'file'

      attachmentPath =
        `${roomId}/${userId}/${crypto.randomUUID()}.${extension}`

      const { error: uploadError } = await supabase.storage
        .from('room-chat-media')
        .upload(attachmentPath, file, {
          contentType: file.type,
          upsert: false,
        })

      if (uploadError) throw uploadError
    }

    const { error: insertError } = await supabase
      .from('room_messages')
      .insert({
        room_id: roomId,
        user_id: userId,
        sender_name: displayName,
        content,
        attachment_path: attachmentPath,
        attachment_type: file?.type || null,
      })

    if (insertError) throw insertError

    setChatText('')
    setChatSelectedFile(null)

    if (chatFileInputRef.current) {
      chatFileInputRef.current.value = ''
    }
  } catch (error) {
    console.error(
      'Erro ao enviar mensagem:',
      JSON.stringify(error, null, 2)
    )

    setChatError('Não foi possível enviar. Tente novamente.')
  } finally {
    setChatSending(false)
  }
}
  // Atualiza os participantes conectados ao LiveKit.
  function updateVoiceParticipants(liveRoom: Room) {
    const allParticipants = [
      liveRoom.localParticipant,
      ...Array.from(liveRoom.remoteParticipants.values()),
    ]

    setVoiceParticipants(
      allParticipants.map((participant) => ({
        identity: participant.identity,
        name: participant.name || participant.identity,
        isLocal: participant.identity === liveRoom.localParticipant.identity,
        isSpeaking: participant.isSpeaking,
        isMicrophoneEnabled: participant.isMicrophoneEnabled,
      }))
    )
  }

  // Conecta automaticamente ao áudio ao abrir uma sala.
  useEffect(() => {
    if (!activeRoom || !user) return

    let cancelled = false
    const liveRoom = new Room({
      adaptiveStream: true,
      dynacast: true,
    })

    const audioElements = new Set<HTMLMediaElement>()
    const audioElementsByParticipant = new Map<string, Set<HTMLMediaElement>>()
    audioElementsByParticipantRef.current = audioElementsByParticipant

    liveKitRoomRef.current = liveRoom
    setVoiceStatus('Conectando...')
    setVoiceError('')
    setIsMicEnabled(false)
    setIsScreenSharing(false)
    setScreenShares([])
    setWatchingScreenShareIds([])
    setVoiceParticipants([])

    function handleTrackSubscribed(
      track: any,
      _publication: any,
      participant: any,
    ) {
      if (track.kind === Track.Kind.Audio) {
        const audioElement = track.attach()
        const identity = participant.identity
        const savedVolume = participantVolumesRef.current[identity] ?? 100

        audioElement.autoplay = true
        audioElement.volume = savedVolume / 100
        document.body.appendChild(audioElement)
        audioElements.add(audioElement)

        const participantElements =
          audioElementsByParticipant.get(identity) ?? new Set<HTMLMediaElement>()
        participantElements.add(audioElement)
        audioElementsByParticipant.set(identity, participantElements)
      } else if (
        track.kind === Track.Kind.Video &&
        track.source === Track.Source.ScreenShare
      ) {
        setScreenShares((current) => {
          const withoutPrevious = current.filter(
            (item) => item.identity !== participant.identity,
          )
          return [
            ...withoutPrevious,
            {
              identity: participant.identity,
              name: participant.name || participant.identity,
              track,
            },
          ]
        })
      }
    }

    function handleTrackUnsubscribed(
      track: any,
      _publication: any,
      participant: any,
    ) {
      if (
        track.kind === Track.Kind.Video &&
        track.source === Track.Source.ScreenShare
      ) {
        // O componente de vídeo faz o detach quando sai da tela.
        setScreenShares((current) =>
          current.filter((item) => item.track !== track),
        )
        setWatchingScreenShareIds((current) =>
          current.filter((identity) => identity !== participant.identity),
        )
        return
      }

      const elements = track.detach()
      const participantElements =
        audioElementsByParticipant.get(participant.identity)

      elements.forEach((element: HTMLMediaElement) => {
        audioElements.delete(element)
        participantElements?.delete(element)
        element.remove()
      })

      if (participantElements?.size === 0) {
        audioElementsByParticipant.delete(participant.identity)
      }
    }

    liveRoom
      .on(RoomEvent.ParticipantConnected, () => {
        playRoomSound('join')
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.ParticipantDisconnected, () => {
        playRoomSound('leave')
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.ActiveSpeakersChanged, () => {
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.TrackMuted, () => {
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.TrackUnmuted, () => {
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.TrackSubscribed, handleTrackSubscribed)
      .on(RoomEvent.TrackUnsubscribed, handleTrackUnsubscribed)
      .on(RoomEvent.LocalTrackUnpublished, (publication) => {
        if (publication.source === Track.Source.ScreenShare) {
          setIsScreenSharing(false)
        }
      })
      .on(RoomEvent.Disconnected, () => {
  stopMicMonitoring()
  setVoiceStatus('Desconectado')
  setIsMicEnabled(false)
  setIsScreenSharing(false)
  setScreenShares([])
  setWatchingScreenShareIds([])
})

    async function connectToVoice() {
      try {
        const { data: sessionData } = await supabase.auth.getSession()

const accessToken = sessionData.session?.access_token

if (!accessToken) {
  throw new Error('Sua sessão expirou. Faça login novamente.')
}

const { data, error } = await supabase.functions.invoke(
  'livekit-token',
  {
    body: {
      roomId: activeRoom?.id,
    },
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  }
)
        if (error) throw error

        if (!data?.token || !data?.serverUrl) {
          throw new Error('O servidor não retornou os dados de conexão.')
        }

        if (cancelled) return

        await liveRoom.connect(data.serverUrl, data.token)

        // Inicia o serviço Android de chamada em primeiro plano.
if (/Android/i.test(navigator.userAgent) && isTauri()) {
  try {
    await invoke('plugin:screen-share|start_voice_service')
    console.log('VINNI: serviço de voz solicitado.')
  } catch (serviceError) {
    console.error(
      'VINNI: não foi possível iniciar o serviço de voz:',
      serviceError
    )
  }
}

        if (cancelled) {
          await liveRoom.disconnect()
          return
        }

        setVoiceStatus('Conectado')
        setIsMicEnabled(false)
        updateVoiceParticipants(liveRoom)
      } catch (error: any) {
  let errorMessage =
    error?.message || 'Não foi possível conectar ao áudio.'

  try {
    if (error?.context?.clone) {
      const responseData = await error.context.clone().json()

      if (responseData?.error) {
        errorMessage = responseData.error
      }
    }
  } catch {
    // Mantém a mensagem original.
  }

  console.error('Erro detalhado do LiveKit:', error)

  if (!cancelled) {
    setVoiceStatus('Erro na conexão')
    setVoiceError(errorMessage)
  }
}
      }

    void connectToVoice()

    return () => {
  cancelled = true

  stopMicMonitoring()

  if (liveKitRoomRef.current === liveRoom) {
    liveKitRoomRef.current = null
  }

      audioElements.forEach((element) => element.remove())
audioElements.clear()
audioElementsByParticipant.clear()
audioElementsByParticipantRef.current = new Map()

// Limpa as referências do processador Krisp.
krispProcessorRef.current = null
krispTrackRef.current = null

// Encerra o serviço Android ao finalizar a conexão.
if (/Android/i.test(navigator.userAgent) && isTauri()) {
  void invoke('plugin:screen-share|stop_voice_service')
    .catch((error) => {
      console.error('VINNI: erro ao encerrar serviço de voz:', error)
    })
}

void liveRoom.disconnect()
    }
  }, [activeRoom?.id, user?.id])

       
// Aplica o filtro avançado Krisp à faixa local do microfone.
async function applyKrispNoiseFilter(liveRoom: Room, enabled: boolean) {
  const publication = liveRoom.localParticipant.getTrackPublication(
    Track.Source.Microphone
  )

  const audioTrack = publication?.track

  if (!audioTrack) {
    throw new Error('Não foi possível localizar a faixa do microfone.')
  }

  const {
    KrispNoiseFilter,
    isKrispNoiseFilterSupported,
  } = await import('@livekit/krisp-noise-filter')

  if (!isKrispNoiseFilterSupported()) {
    throw new Error(
      'O filtro Krisp não é compatível com este ambiente.'
    )
  }

  let processor = krispProcessorRef.current

  // Cria um novo processador se a faixa do microfone mudou.
  if (krispTrackRef.current !== audioTrack || !processor) {
    processor = KrispNoiseFilter()

    await audioTrack.setProcessor(processor)

    krispProcessorRef.current = processor
    krispTrackRef.current = audioTrack
  }

  await processor.setEnabled(enabled)

  console.log(
    `Krisp: ${enabled ? 'ativado' : 'desativado'}`
  )
}



// Liga ou desliga o microfone manualmente.
async function handleToggleMicrophone() {
  const liveRoom = liveKitRoomRef.current

  if (!liveRoom || voiceStatus !== 'Conectado') return

  const nextState = !isMicEnabled

  if (!nextState) {
  stopMicMonitoring()
}

  setMicLoading(true)
  setVoiceError('')

  try {
    await liveRoom.localParticipant.setMicrophoneEnabled(
      nextState,
      {
        noiseSuppression: noiseSuppressionEnabled,
        echoCancellation: true,
        autoGainControl: true,
      }
    )

    // Aplica o Krisp quando o microfone é ligado.
    if (nextState && noiseSuppressionEnabled) {
      try {
        await applyKrispNoiseFilter(liveRoom, true)
      } catch (filterError: any) {
        console.error('Erro ao ativar Krisp:', filterError)

        setVoiceError(
          filterError.message ||
          'Não foi possível ativar o filtro Krisp.'
        )
      }
    }

    setIsMicEnabled(nextState)
    playRoomSound(nextState ? 'mic-on' : 'mic-off')
    updateVoiceParticipants(liveRoom)
  } catch (error: any) {
    setVoiceError(
      error.message || 'Não foi possível acessar o microfone.'
    )
  } finally {
    setMicLoading(false)
  }
}
// Inicia ou encerra o retorno de áudio do próprio microfone.
async function handleToggleMicMonitoring() {
  const liveRoom = liveKitRoomRef.current

  if (!liveRoom || voiceStatus !== 'Conectado') return

  if (isMicMonitoring) {
    const audio = micMonitorRef.current

    if (audio) {
      const track = liveRoom.localParticipant.getTrackPublication(
        Track.Source.Microphone
      )?.track

      track?.detach(audio)
      audio.pause()
      audio.srcObject = null
      audio.remove()

      micMonitorRef.current = null
    }

    setIsMicMonitoring(false)
    return
  }

  if (!isMicEnabled) {
    setVoiceError('Ative o microfone antes de testar sua voz.')
    return
  }

  const track = liveRoom.localParticipant.getTrackPublication(
    Track.Source.Microphone
  )?.track

  if (!track) {
    setVoiceError('Não foi possível localizar a faixa do microfone.')
    return
  }

  try {
    const audio = document.createElement('audio')

    audio.autoplay = true
    audio.volume = 0.5

    track.attach(audio)
    document.body.appendChild(audio)

    micMonitorRef.current = audio

    await audio.play()

    setIsMicMonitoring(true)
    setVoiceError('')
  } catch (error: any) {
    micMonitorRef.current?.remove()
    micMonitorRef.current = null

    setIsMicMonitoring(false)
    setVoiceError(
      error.message || 'Não foi possível iniciar o teste de voz.'
    )
  }
}

// Encerra o retorno de áudio do próprio microfone.
function stopMicMonitoring() {
  const audio = micMonitorRef.current

  if (audio) {
    const liveRoom = liveKitRoomRef.current

    const track = liveRoom?.localParticipant.getTrackPublication(
      Track.Source.Microphone
    )?.track

    track?.detach(audio)

    audio.pause()
    audio.srcObject = null
    audio.remove()

    micMonitorRef.current = null
  }

  setIsMicMonitoring(false)
}

// Ativa ou desativa a supressão avançada de ruído.
async function handleNoiseSuppressionChange(enabled: boolean) {
  const liveRoom = liveKitRoomRef.current
  const wasMicEnabled = isMicEnabled
  
  if (isMicMonitoring) {
  stopMicMonitoring()
}

  setMicLoading(true)
  setVoiceError('')

  try {
    if (liveRoom && voiceStatus === 'Conectado' && wasMicEnabled) {
      await liveRoom.localParticipant.setMicrophoneEnabled(false)

      const publication =
        liveRoom.localParticipant.getTrackPublication(
          Track.Source.Microphone
        )

      if (publication?.track) {
        await liveRoom.localParticipant.unpublishTrack(
          publication.track,
          true
        )
      }

      // A faixa anterior foi encerrada.
      krispProcessorRef.current = null
      krispTrackRef.current = null

      // Cria uma nova faixa com as configurações atualizadas.
      await liveRoom.localParticipant.setMicrophoneEnabled(true, {
        noiseSuppression: enabled,
        echoCancellation: true,
        autoGainControl: true,
      })

      // Aplica o Krisp se a supressão foi ativada.
      if (enabled) {
        await applyKrispNoiseFilter(liveRoom, true)
      }

      setIsMicEnabled(true)
      updateVoiceParticipants(liveRoom)
    }

    setNoiseSuppressionEnabled(enabled)

    localStorage.setItem(
      'vinni_noise_suppression',
      String(enabled)
    )
  } catch (error: any) {
    setVoiceError(
      error.message ||
      'Não foi possível alterar a supressão de ruído.'
    )
  } finally {
    setMicLoading(false)
  }
}

  // O Tauri Android usa MediaProjection nativo; navegador/Windows mantém o LiveKit Web.
  function isAndroidTauriApp() {
    return (
      typeof window !== 'undefined' &&
      /Android/i.test(navigator.userAgent) &&
      '__TAURI_INTERNALS__' in window
    )
  }

  async function startAndroidScreenShare() {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
    if (sessionError) throw sessionError

    const accessToken = sessionData.session?.access_token
    if (!accessToken) {
      throw new Error('Sua sessão expirou. Faça login novamente.')
    }

    const permission = await invoke<{ authorized: boolean }>(
      'plugin:screen-share|request_permission',
    )

    if (!permission?.authorized) {
      throw new Error('Permissão de captura de tela não concedida.')
    }

    const { data, error } = await supabase.functions.invoke('livekit-token', {
      body: {
        roomId: activeRoom?.id,
        purpose: 'screen',
      },
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    
if (error) {
  let detail = error.message || 'Erro desconhecido'
  let status = ''

  try {
    const response = error.context

    if (response) {
      status = `HTTP ${response.status}`

      const body = await response.clone().text()

      if (body) {
        try {
          const parsed = JSON.parse(body)
          detail = parsed.error || parsed.message || body
        } catch {
          detail = body
        }
      }
    }
  } catch (diagnosticError) {
    console.error('Erro ao ler resposta Supabase:', diagnosticError)
  }

  console.error('[VINNI-SHARE] Falha ao gerar token:', {
    status,
    detail,
  })

  throw new Error(`Token de compartilhamento: ${status} - ${detail}`)
}

if (!data?.token || !data?.serverUrl) {
  throw new Error('O servidor não retornou o token de compartilhamento.')
}


    const result = await invoke<{ started: boolean }>('plugin:screen-share|start', {
      serverUrl: data.serverUrl,
      token: data.token,
    })

    if (!result?.started) {
      throw new Error('O Android não conseguiu iniciar a transmissão da tela.')
    }
  }

  // Compartilha ou encerra a tela. Android Tauri usa MediaProjection nativo.
  
  // Compartilha ou encerra a tela.
  async function handleToggleScreenShare() {
    const liveRoom = liveKitRoomRef.current

    if (!liveRoom || voiceStatus !== 'Conectado') return

    setScreenShareLoading(true)
    setVoiceError('')

    try {
      if (isAndroidTauriApp()) {
        if (isScreenSharing) {
          const result = await invoke<{ stopped: boolean }>(
            'plugin:screen-share|stop'
          )

          if (!result?.stopped) {
            throw new Error('O Android não conseguiu encerrar o compartilhamento.')
          }

          setIsScreenSharing(false)
        } else {
          await startAndroidScreenShare()
          setIsScreenSharing(true)
        }

        return
      }

      if (isScreenSharing) {
        await liveRoom.localParticipant.setScreenShareEnabled(false)
        setIsScreenSharing(false)
      } else {
        await liveRoom.localParticipant.setScreenShareEnabled(true, {
          audio: true,
          systemAudio: 'include',
          contentHint: 'motion',
        })

        setIsScreenSharing(true)
      }
    } catch (error: any) {
      console.error('Erro ao compartilhar tela:', error)

      const errorName = error?.name

      if (errorName === 'NotAllowedError' || errorName === 'AbortError') {
        setVoiceError('Compartilhamento cancelado.')
      } else {
        setVoiceError(
          error?.message || 'Não foi possível iniciar o compartilhamento de tela.'
        )
      }

      setIsScreenSharing(false)
    } finally {
      setScreenShareLoading(false)
    }
  }
    // Mantém as funções atualizadas para os atalhos globais.
  micToggleRef.current = handleToggleMicrophone
  screenToggleRef.current = handleToggleScreenShare

    // Registra os atalhos globais no Windows.
  
  
useEffect(() => {
  const isAndroid = /Android/i.test(navigator.userAgent)

  if (!('__TAURI_INTERNALS__' in window) || isAndroid) {
    return
  }

  let cancelled = false
  const shortcuts = [micShortcut, screenShortcut]

  const registrationTask = shortcutQueueRef.current.then(async () => {
    if (cancelled) return

    // Remove os registros anteriores antes de registrar os novos.
    await unregister(shortcuts).catch(() => {})

    if (cancelled) return

    await register(shortcuts, (event) => {
      if (event.state !== 'Pressed') return

      console.log('ATALHO RECEBIDO:', event.shortcut)

      if (
        event.shortcut.toLowerCase() === micShortcut.toLowerCase()
      ) {
        void micToggleRef.current()
      }

      if (
        event.shortcut.toLowerCase() === screenShortcut.toLowerCase()
      ) {
        void screenToggleRef.current()
      }
    })
  })

  shortcutQueueRef.current = registrationTask.catch((error) => {
    console.error('Erro ao registrar atalhos:', error)
  })

  return () => {
    cancelled = true

    // A remoção entra na fila, depois do registro anterior.
    shortcutQueueRef.current = shortcutQueueRef.current
      .then(async () => {
        await unregister(shortcuts).catch(console.error)
      })
      .catch(console.error)
  }
}, [micShortcut, screenShortcut])


  // Ajusta o volume recebido de cada participante apenas neste dispositivo.
  function handleParticipantVolumeChange(identity: string, volume: number) {
    const safeVolume = Math.max(0, Math.min(100, volume))
    setParticipantVolumes((current) => {
      const updated = { ...current, [identity]: safeVolume }
      participantVolumesRef.current = updated
      return updated
    })

    const audioElements = audioElementsByParticipantRef.current.get(identity)
    audioElements?.forEach((element) => {
      element.volume = safeVolume / 100
    })
  }


  // ADIAR A ATUALIZAÇÃO
  async function handleLaterUpdate() {
    if (availableUpdate && 'close' in availableUpdate) {
      try {
        await availableUpdate.close()
      } catch (error) {
        console.error('Erro ao fechar atualização:', error)
      }
    }
    setAvailableUpdate(null)
    setUpdateProgressStatus('')
    setUpdateProgress(0)
  }

  // INSTALAR A ATUALIZAÇÃO
  async function handleInstallUpdate() {
    if (!availableUpdate || installingUpdate) return

    setInstallingUpdate(true)
    setUpdateProgress(0)
    setUpdateProgressStatus('Iniciando atualização...')
    setUpdateError('')

    try {
      if ('apkUrl' in availableUpdate) {
        setUpdateProgressStatus('Preparando atualização segura...')
        const result = await invoke<{
          permissionRequired?: boolean
          installerOpened?: boolean
          message?: string
        }>('plugin:screen-share|install_update', {
          apkUrl: availableUpdate.apkUrl,
          sha256: availableUpdate.sha256,
        })

        if (result.permissionRequired) {
          setUpdateProgressStatus('APK baixado e validado. Aguardando autorização do Android.')
          setUpdateError(result.message || 'Autorize a instalação desta origem e volte para tocar em ATUALIZAR AGORA.')
        } else if (result.installerOpened) {
          setUpdateProgress(100)
          setUpdateProgressStatus('Instalador Android aberto. Confirme a atualização para concluir.')
          setUpdateError('')
        } else {
          setUpdateError(result.message || 'Não foi possível abrir o instalador Android.')
          setUpdateProgressStatus('')
        }
        setInstallingUpdate(false)
        return
      }

      setUpdateProgressStatus('')
      let downloaded = 0
      let total = 0
      await availableUpdate.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength

          if (total > 0) {
            setUpdateProgress(
              Math.min(100, Math.round((downloaded / total) * 100))
            )
          }
        } else if (event.event === 'Finished') {
          setUpdateProgress(100)
        }
      })
    } catch (error: any) {
      console.error('Erro ao instalar atualização:', error)
      setUpdateError(
        error?.message || 'Não foi possível instalar a atualização.'
      )
      setUpdateProgressStatus('')
      setInstallingUpdate(false)
    }
  }

  const updateNotice = (
  <UpdateNotice
    update={availableUpdate}
    installing={installingUpdate}
    progress={updateProgress}
    progressStatus={updateProgressStatus}
    error={updateError}
    onLater={handleLaterUpdate}
    onInstall={handleInstallUpdate}
  />
)

    // TELA INTERNA DA SALA - VINNI VOICE
  if (activeRoom) {
    return (
      <main className={`room-chat-shell${roomPanel ? ' room-panel-open' : ''}`}>
        <header className="room-chat-topbar">
          <div className="room-chat-brand">
            <div className="room-chat-logo">V</div>
            <div>
              <strong>VINNI VOICE</strong>
              <small>COMUNICAÇÃO GAMER</small>
            </div>
          </div>

          <div className="room-chat-title">
            <span className="room-chat-live-dot" />
            {activeRoom.name}
          </div>

          <nav className="room-chat-nav" aria-label="Navegação da sala">
            <button type="button" onClick={() => setRoomPanel(roomPanel === 'friends' ? null : 'friends')} aria-pressed={roomPanel === 'friends'}>
              AMIGOS{friendsBadgeCount > 0 ? ` (${friendsBadgeCount > 99 ? '99+' : friendsBadgeCount})` : ''}
            </button>
            <button type="button" onClick={() => setRoomPanel(roomPanel === 'messages' ? null : 'messages')} aria-pressed={roomPanel === 'messages'}>
              MENSAGENS{dmNotifications.unreadCount > 0 ? ` (${dmNotifications.unreadCount > 99 ? '99+' : dmNotifications.unreadCount})` : ''}
            </button>
            {roomPanel && <button type="button" className="room-chat-nav-return" onClick={() => setRoomPanel(null)}>VOLTAR À SALA</button>}
          </nav>

          <button
            type="button"
            className="room-chat-back"
            onClick={handleLeaveRoom}
          >
            SAIR DA SALA
          </button>
        </header>

        <div className="room-chat-content">
          {/* PAINEL ESQUERDO */}
          <aside className="room-chat-sidebar">

            <section className="room-chat-card">
              <div className="room-chat-card-heading">
                <h2>PARTICIPANTES</h2>
                <span>
                  {voiceParticipants.length}/{activeRoom.max_participants}
                </span>
              </div>

              <div className="room-chat-members">
                {voiceParticipants.length === 0 ? (
                  <p className="room-chat-muted">
                    Aguardando jogadores...
                  </p>
                ) : (
                  voiceParticipants.map((participant) => (
                    <div
                      className="room-chat-member"
                      key={participant.identity}
                    >
                      <div className="room-chat-member-info">
                        <span
                          className={
                            participant.isSpeaking
                              ? 'room-chat-avatar speaking'
                              : 'room-chat-avatar'
                          }
                        >
                          {participant.name.charAt(0).toUpperCase()}
                        </span>

                        <div>
                          <strong>
                            {participant.name}
                            {participant.isLocal ? ' (VOCÊ)' : ''}
                          </strong>
                          <small>
                            {participant.isSpeaking
                              ? 'Falando agora'
                              : participant.isMicrophoneEnabled
                                ? 'Microfone ligado'
                                : 'Microfone desligado'}
                          </small>
                        </div>
                      </div>

                      <span className="room-chat-mic-status">
                        {participant.isMicrophoneEnabled ? '🎙️' : '🔇'}
                      </span>

                      {!participant.isLocal && (
                        <div className="room-chat-volume">
                          <span>VOLUME</span>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={
                              participantVolumes[participant.identity] ?? 100
                            }
                            onChange={(event) =>
                              handleParticipantVolumeChange(
                                participant.identity,
                                Number(event.target.value),
                              )
                            }
                            aria-label={`Volume de ${participant.name}`}
                          />
                          <small>
                            {participantVolumes[participant.identity] ?? 100}%
                          </small>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            

{/* CONTROLES */}
<section className="room-chat-card">
  <h2>CONTROLES</h2>

  <div className="room-chat-controls">
    <button
      type="button"
      className={
        isMicEnabled
          ? 'room-chat-control-button mic-active'
          : 'room-chat-control-button'
      }
      onClick={handleToggleMicrophone}
      disabled={voiceStatus !== 'Conectado' || micLoading}
      title={
        isMicEnabled
          ? 'Desligar microfone'
          : 'Ativar microfone'
      }
    >
      {micLoading ? '⏳' : isMicEnabled ? '🎙️' : '🎙️❌'}
    </button>

    <button
      type="button"
      className={
        isScreenSharing
          ? 'room-chat-share-button sharing'
          : 'room-chat-share-button'
      }
      onClick={handleToggleScreenShare}
      disabled={voiceStatus !== 'Conectado' || screenShareLoading}
    >
      {screenShareLoading
        ? '⏳ AGUARDE'
        : isScreenSharing
          ? '⏹ Parar'
          : '🖥️ Compartilhar'}
    </button>

    <button
      type="button"
      className="room-chat-share-button"
      onClick={handleToggleMicMonitoring}
      disabled={voiceStatus !== 'Conectado' || !isMicEnabled}
    >
      {isMicMonitoring ? '⏹ PARAR TESTE' : '🎧 TESTAR MINHA VOZ'}
    </button>
  </div>

  <div className="noise-control-row">
  <strong>SUPRESSOR DE RUÍDOS</strong>

  <label className="noise-compact-toggle">
    <input
      type="checkbox"
      checked={noiseSuppressionEnabled}
      disabled={voiceStatus !== 'Conectado' || micLoading}
      onChange={(event) => {
        void handleNoiseSuppressionChange(event.target.checked)
      }}
    />
    <span className="noise-switch" />
  </label>
</div>

  <div className="room-chat-voice-status">
    <span
      className={
        voiceStatus === 'Conectado'
          ? 'room-chat-status-dot connected'
          : 'room-chat-status-dot'
      }
    />
    {voiceStatus}
  </div>

  {voiceError && (
    <p className="room-chat-error">{voiceError}</p>
  )}
</section>

            {/* CÓDIGO DE CONVITE */}
            <section className="room-chat-card">
              <h2>CONVITE DA SALA</h2>

              <div className="room-chat-invite">
                <strong>{activeRoom.invite_code}</strong>

                <button
                  type="button"
                  onClick={() => handleCopyCode(activeRoom.invite_code)}
                >
                  COPIAR
                </button>
              </div>
            </section>
          </aside>

          {/* PAINEL DIREITO - CHAT */}
          <section className="room-chat-main">
            <div className="room-chat-heading">
              <div>
                <h1>CHAT DA EQUIPE</h1>
                <p>Converse com os jogadores da sua sala.</p>
              </div>
              <span className="room-chat-online-label">
                ● SALA PRIVADA
              </span>
            </div>

            {/* COMPARTILHAMENTOS DE TELA */}
            {screenShares.length > 0 && (
              <div className="room-chat-shares">
                {screenShares.map((share) => {
                  const isWatching = watchingScreenShareIds.includes(
                    share.identity
                  )

                  return (
                    <div
                      className="room-chat-share-item"
                      key={share.identity}
                    >
                      <div>
                        <span className="room-chat-live-dot" />
                        <strong>{share.name} está compartilhando a tela</strong>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setWatchingScreenShareIds((current) =>
                            isWatching
                              ? current.filter(
                                  (identity) => identity !== share.identity
                                )
                              : [...current, share.identity]
                          )
                        }
                      >
                        {isWatching ? 'Fechar transmissão' : '▶ Assistir'}
                      </button>

                      {isWatching && (
                        <ScreenShareVideo
                          track={share.track}
                          name={share.name}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* MENSAGENS */}
            <div className="room-chat-messages">
              {chatLoading ? (
                <div className="room-chat-empty">
                  Carregando mensagens...
                </div>
              ) : chatMessages.length === 0 ? (
                <div className="room-chat-empty">
                  <span className="room-chat-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 48 48" role="img">
                      <path d="M15 16h18c5 0 8 3 9 8l2 10c.7 4-3.7 6.5-6.7 3.7l-6-5.7H16.7l-6 5.7C7.7 40.5 3.3 38 4 34l2-10c1-5 4-8 9-8Z" />
                      <path d="M15 23v10M10 28h10M33 25h.1M37 30h.1" />
                    </svg>
                  </span>
                  <strong>O chat está vazio</strong>
                  <p>Envie a primeira mensagem para sua equipe!</p>
                </div>
              ) : (
                chatMessages.map((message) => (
                  <article
                    className={
                      message.user_id === user?.id
                        ? 'room-chat-message own-message'
                        : 'room-chat-message'
                    }
                    key={message.id}
                  >
                    <div className="room-chat-message-avatar">
                      {message.sender_name.charAt(0).toUpperCase()}
                    </div>

                    <div className="room-chat-message-body">
                      <div className="room-chat-message-heading">
                        <strong>{message.sender_name}</strong>
                        <small>
                          {new Date(message.created_at).toLocaleTimeString(
                            'pt-BR',
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                            }
                          )}
                        </small>
                      </div>

                      {message.content && (
                        <p className="room-chat-message-text">
                          {message.content}
                        </p>
                      )}

                      {message.attachmentUrl &&
                        message.attachment_type?.startsWith('image/') && (
                          <img
                            className="room-chat-image"
                            src={message.attachmentUrl}
                            alt="Imagem enviada no chat"
                            loading="lazy"
                          />
                        )}

                      {message.attachmentUrl &&
                        message.attachment_type?.startsWith('video/') && (
                          <video
                            className="room-chat-video"
                            src={message.attachmentUrl}
                            controls
                            playsInline
                          />
                        )}
                    </div>
                  </article>
                ))
              )}

              <div ref={chatMessagesEndRef} />
            </div>

            {chatError && (
              <div className="room-chat-error room-chat-error-bottom">
                {chatError}
              </div>
            )}

            {/* EMOJIS */}
            <div className="room-chat-emojis">
              {['😀', '😂', '🔥', '❤️', '👍', '👎', '🎮', '💀', '😎'].map(
                (emoji) => (
                  <button
                    type="button"
                    key={emoji}
                    onClick={() =>
                      setChatText((current) => current + emoji)
                    }
                  >
                    {emoji}
                  </button>
                )
              )}
            </div>

            {/* PRÉVIA DO ANEXO */}
{chatSelectedFile && chatPreviewUrl && (
  <div className="room-chat-attachment-preview">
    <div className="room-chat-preview-heading">
      <div>
        <strong>
          {chatSelectedFile.type.startsWith('image/')
            ? 'FOTO SELECIONADA'
            : 'VÍDEO SELECIONADO'}
        </strong>

        <small>{chatSelectedFile.name}</small>
      </div>

      <button
        type="button"
        className="room-chat-preview-remove"
        onClick={() => {
          setChatSelectedFile(null)

          if (chatFileInputRef.current) {
            chatFileInputRef.current.value = ''
          }
        }}
        title="Remover arquivo"
        disabled={chatSending}
      >
        ✕
      </button>
    </div>

    {chatSelectedFile.type.startsWith('image/') ? (
      <img
        className="room-chat-preview-image"
        src={chatPreviewUrl}
        alt="Prévia da foto selecionada"
      />
    ) : (
      <video
        className="room-chat-preview-video"
        src={chatPreviewUrl}
        controls
        playsInline
        preload="metadata"
      />
    )}
  </div>
)}

{/* ENVIO */}
<form
  className="room-chat-composer"
  onSubmit={handleSendChatMessage}
>
  <input
    ref={chatFileInputRef}
    type="file"
    accept="image/*,video/*"
    hidden
    onChange={(event) => {
      const file = event.target.files?.[0] || null

      if (!file) return

      if (
        !file.type.startsWith('image/') &&
        !file.type.startsWith('video/')
      ) {
        setChatError('Envie somente fotos ou vídeos.')
        event.target.value = ''
        return
      }

      if (file.size > 50 * 1024 * 1024) {
        setChatError('O arquivo deve ter no máximo 50 MB.')
        event.target.value = ''
        return
      }

      setChatSelectedFile(file)
      setChatError('')
    }}
  />

  <button
    type="button"
    className="room-chat-attach"
    onClick={() => chatFileInputRef.current?.click()}
    title="Enviar foto ou vídeo"
    disabled={chatSending}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  </button>

  <input
    type="text"
    value={chatText}
    onChange={(event) => setChatText(event.target.value)}
    placeholder="Digite uma mensagem..."
    maxLength={2000}
  />

  <button
    type="submit"
    className="room-chat-send"
    disabled={chatSending || (!chatText.trim() && !chatSelectedFile)}
  >
    {chatSending ? '...' : '➤'}
  </button>
</form>
            <div className="room-chat-footer">
              <span>🎙️ Áudio: {voiceStatus}</span>
              <span>VINNI VOICE © 2026</span>
            </div>
          </section>

          <FriendsPage
            compactSidebar
            userId={user.id}
            onOpenChat={(friendId) => { openMessages(friendId); setRoomPanel('messages') }}
          />
        </div>

        {roomPanel && (
          <section className="room-chat-panel-view" aria-label={roomPanel === 'friends' ? 'Amigos' : 'Mensagens privadas'}>
            {roomPanel === 'friends' ? (
              <FriendsPage
                userId={user.id}
                onOpenChat={(friendId) => { openMessages(friendId); setRoomPanel('messages') }}
                roomInvites={{
                  invites: roomInvites.invites,
                  busyId: roomInvites.busyId,
                  now: roomInvites.now,
                  onRespond: (invite, accept) => void handleRespondRoomInvite(invite, accept),
                }}
              />
            ) : (
              <MessagesPage
                userId={user.id}
                openRequest={dmOpenRequest}
                onActiveConversationChange={setActiveDmConversationId}
                onUnreadChanged={dmNotifications.refresh}
              />
            )}
          </section>
        )}

        {updateNotice}
      </main>
    )
  }


  // Painel principal.
  if (user) {
    return (
      <main className="app">
        <div className="background-glow" />

 
<header className="topbar">
  <div className="brand">
    <div className="brand-icon">V</div>
    <span>VINNI <strong>VOICE</strong></span>
  </div>

  <div className="user-area">
    <div className="online-status">
      <span className="status-dot" />
      CONECTADO
    </div>

    <button
      className="settings-button friends-button"
      data-testid="topbar-friends-button"
      onClick={() => {
        setShowSettings(false)
        setShowMessages(false)
        setShowFriends(true)
      }}
    >
      AMIGOS
      {friendsBadgeCount > 0 && (
        <span
          className="vv-friends-badge"
          data-testid="topbar-friends-badge"
          aria-label={`${friendsBadgeCount} solicitações e convites pendentes`}
        >
          {friendsBadgeCount > 99 ? '99+' : friendsBadgeCount}
        </span>
      )}
    </button>

    <button
      className="settings-button friends-button"
      data-testid="topbar-messages-button"
      onClick={() => openMessages(null)}
    >
      MENSAGENS
      {dmNotifications.unreadCount > 0 && (
        <span
          className="vv-friends-badge"
          data-testid="topbar-messages-badge"
          aria-label={`${dmNotifications.unreadCount} mensagens não lidas`}
        >
          {dmNotifications.unreadCount > 99 ? '99+' : dmNotifications.unreadCount}
        </span>
      )}
    </button>

    <button
      className="settings-button"
      onClick={() => setShowSettings(true)}
    >
      CONFIGURAÇÕES
    </button>

    {showSettings || showFriends || showMessages ? (
      <button
        className="logout-button"
        onClick={() => {
          setShowSettings(false)
          setShowFriends(false)
          setShowMessages(false)
        }}
      >
        ← VOLTAR
      </button>
    ) : (
      <button
        className="logout-button"
        onClick={handleLogout}
      >
        SAIR
      </button>
    )}
  </div>
</header>


{showSettings ? (

  <section className="settings-page">
    <div className="dashboard-heading">
      <div>
        <div className="hero-tag">PERSONALIZE SEU APLICATIVO</div>
        <h1>CONFIGURAÇÕES</h1>
        <p>Configure seus atalhos e suas preferências de áudio.</p>
      </div>
    </div>

        <div className="settings-card">
      <h2>ATALHOS DO TECLADO</h2>
      <p>Use atalhos para controlar suas funções durante o jogo.</p>

      <div className="settings-option">
        <div>
          <strong>Microfone</strong>
          <p>Ligar ou desligar o microfone.</p>
        </div>

        <button
          type="button"
          className="shortcut-key"
          onClick={() => setEditingShortcut('mic')}
        >
          {editingShortcut === 'mic'
            ? 'PRESSIONE UMA TECLA...'
            : micShortcut.replace('CommandOrControl', 'CTRL')}
        </button>
      </div>

      <div className="settings-option">
        <div>
          <strong>Compartilhar tela</strong>
          <p>Iniciar ou parar o compartilhamento.</p>
        </div>

        <button
          type="button"
          className="shortcut-key"
          onClick={() => setEditingShortcut('screen')}
        >
          {editingShortcut === 'screen'
            ? 'PRESSIONE UMA TECLA...'
            : screenShortcut.replace('CommandOrControl', 'CTRL')}
        </button>
      </div>
    </div>
  </section>

) : showMessages ? (
  <MessagesPage
    userId={user.id}
    openRequest={dmOpenRequest}
    onActiveConversationChange={setActiveDmConversationId}
    onUnreadChanged={dmNotifications.refresh}
  />
) : showFriends ? (
  <FriendsPage
    userId={user.id}
    onOpenChat={(friendId) => openMessages(friendId)}
    roomInvites={{
      invites: roomInvites.invites,
      busyId: roomInvites.busyId,
      now: roomInvites.now,
      onRespond: (invite, accept) => void handleRespondRoomInvite(invite, accept),
    }}
  />
) : (
  <>
            <section className="dashboard">
          <div className="dashboard-heading">
            <div>
              <div className="hero-tag">CENTRAL DE COMUNICAÇÃO GAMER</div>

              <h1>
                OLÁ, <span>{displayName.toUpperCase()}</span>
              </h1>

              <p>Prepare sua equipe. Sua próxima partida começa aqui.</p>
            </div>

            <div className="player-badge">
              <span>♙</span>
              <div>
                <strong>{displayName}</strong>
                <small>JOGADOR ONLINE</small>
              </div>
            </div>
          </div>

          {message && (
            <div className="dashboard-message" role="status">
              {message}
              <button onClick={() => setMessage('')}>×</button>
            </div>
          )}

          <div className="room-actions">
            <section className="action-card">
              <div className="action-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </div>
              <h2>CRIAR SALA</h2>
              <p>Crie uma sala privada e convide seus amigos.</p>

              <form onSubmit={handleCreateRoom}>
                <label htmlFor="roomName">NOME DA SALA</label>

                <input
                  id="roomName"
                  type="text"
                  placeholder="Ex.: Squad da Noite"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  minLength={3}
                  maxLength={40}
                  required
                />

                <label htmlFor="maxParticipants">LIMITE DE PARTICIPANTES</label>
                <select
                  id="maxParticipants"
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                >
                  {Array.from({ length: 19 }, (_, index) => index + 2).map((amount) => (
                    <option key={amount} value={amount}>
                      {amount} PARTICIPANTES
                    </option>
                  ))}
                </select>

                <button
                  className="main-button"
                  type="submit"
                  disabled={loading}
                >
                  {loading ? 'AGUARDE...' : 'CRIAR SALA'}
                  <span>→</span>
                </button>
              </form>

              <small className="action-note">ESCOLHA DE 2 A 20 PARTICIPANTES</small>
            </section>

            <section className="action-card">
              <div className="action-icon">⌁</div>
              <h2>ENTRAR EM UMA SALA</h2>
              <p>Já recebeu um convite? Digite o código para entrar.</p>

              <form onSubmit={handleJoinRoom}>
                <label htmlFor="inviteCode">CÓDIGO DE CONVITE</label>

                <input
                  id="inviteCode"
                  type="text"
                  placeholder="Ex.: A1B2C3D4"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  maxLength={8}
                  required
                />

                <button
                  className="main-button secondary-button"
                  type="submit"
                  disabled={loading}
                >
                  {loading ? 'AGUARDE...' : 'ENTRAR NA SALA'}
                  <span>→</span>
                </button>
              </form>

              <small className="action-note">
                SALAS PRIVADAS POR CONVITE
              </small>
            </section>
          </div>

          <section className="rooms-section">
            <div className="section-heading">
              <div>
                <div className="hero-tag">SUAS CONEXÕES</div>
                <h2>MINHAS SALAS</h2>
              </div>

              <button
                className="refresh-button"
                onClick={loadRooms}
                disabled={loadingRooms}
              >
                ↻ ATUALIZAR
              </button>
            </div>

            {loadingRooms ? (
              <div className="empty-rooms">
                CARREGANDO SUAS SALAS...
              </div>
            ) : rooms.length === 0 ? (
              <div className="empty-rooms">
                <span>🎧</span>
                <strong>NENHUMA SALA POR ENQUANTO</strong>
                <p>Crie sua primeira sala ou entre usando um convite.</p>
              </div>
            ) : (
              <div className="rooms-grid">
                {rooms.map((room) => (
                  <article className="room-card" key={room.id}>
                    <div className="room-card-top">
                      <span className="room-symbol">V</span>
                      <span className="room-private">🔒 PRIVADA</span>
                    </div>

                    <h3>{room.name}</h3>

                    <div className="room-details">
                      <span>
                        ♙ {room.membersCount}/{room.max_participants} PARTICIPANTES
                      </span>

                      <span>
                        {room.owner_id === user.id
                          ? 'SUA SALA'
                          : 'PARTICIPANTE'}
                      </span>
                    </div>

                    <div className="room-online-status">
                      <span
                        className={
                          (room.onlineCount ?? 0) > 0
                            ? 'online-indicator is-online'
                            : 'online-indicator'
                        }
                      />
                      <strong>
                        {(room.onlineCount ?? 0) > 0
                          ? `${room.onlineCount} ONLINE`
                          : 'NINGUÉM ONLINE'}
                      </strong>
                    </div>

                    <div className="invite-code">
                      <div>
                        <small>CÓDIGO DE CONVITE</small>
                        <strong>{room.invite_code}</strong>
                      </div>

                      <button
                        className="copy-button"
                        onClick={() => handleCopyCode(room.invite_code)}
                        title="Copiar código"
                      >
                        COPIAR
                      </button>
                    </div>

                    <button
                      className="main-button"
                      onClick={() => handleOpenRoom(room)}
                    >
                      ENTRAR NA SALA
                      <span>→</span>
                    </button>

                    {room.owner_id === user.id && (
                      <button
                        className="delete-room-button"
                        onClick={() => handleDeleteRoom(room.id)}
                      >
                        EXCLUIR SALA
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </section>

        <footer className="footer">
          <span>© 2026 VINNI VOICE</span>
          <span>FEITO PARA JOGAR JUNTO.</span>
        </footer>
                  </>
        )}
        <DmToastView
          toast={dmNotifications.toast}
          onOpen={(toast) => {
            dmNotifications.dismissToast()
            openMessages(toast.senderId)
          }}
          onClose={dmNotifications.dismissToast}
        />
        <InviteToastView
          invite={roomInvites.toastInvite}
          feedback={roomInvites.feedback}
          busy={roomInvites.busyId !== null}
          now={roomInvites.now}
          onAccept={(invite) => void handleRespondRoomInvite(invite, true)}
          onReject={(invite) => void handleRespondRoomInvite(invite, false)}
          onClose={roomInvites.dismissToast}
          onCloseFeedback={roomInvites.clearFeedback}
        />
        {updateNotice}
      </main>
    )
  }
       
    return (
    <main className="app">
      <div className="background-glow" />

      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">V</div>
          <span>VINNI <strong>VOICE</strong></span>
        </div>

        <div className="online-status">
          <span className="status-dot" />
          CONEXÃO ESTÁVEL
        </div>
      </header>

      <section className="login-layout">
        <div className="hero">
          <div className="hero-tag">YOUR GAME. YOUR VOICE.</div>

          <h1>
            JOGUE JUNTO.
            <br />
            <span>FALE SEM LIMITES.</span>
          </h1>

          <p>
            Conecte-se com seus amigos, crie salas privadas,
            converse e compartilhe suas partidas em tempo real.
          </p>

          <div className="features">
            <div className="feature">
              <span>🎙️</span>
              <div>
                <strong>Voz em tempo real</strong>
                <small>Converse com seus amigos sem interrupções.</small>
              </div>
            </div>

            <div className="feature">
              <span>🖥️</span>
              <div>
                <strong>Compartilhamento de tela</strong>
                <small>Mostre suas partidas para todo mundo.</small>
              </div>
            </div>

            <div className="feature">
              <span>🔒</span>
              <div>
                <strong>Salas privadas</strong>
                <small>Entre apenas com quem você convidar.</small>
              </div>
            </div>
          </div>
        </div>

        <div className="login-card">
          <div className="card-logo">V</div>

          <div className="card-heading">
            <h2>{isRegister ? 'CRIAR CONTA' : 'BEM-VINDO DE VOLTA'}</h2>

            <p>
              {isRegister
                ? 'Crie sua conta e entre no jogo.'
                : 'Entre para encontrar sua galera.'}
            </p>
          </div>

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <label>
                NOME DE USUÁRIO

                <input
                  type="text"
                  placeholder="Como quer ser chamado?"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  minLength={3}
                  maxLength={24}
                  required
                />
              </label>
            )}

            <label>
              E-MAIL

              <input
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>

            <label>
              SENHA

              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Mínimo de 8 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />

                <button
                  type="button"
                  className="show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? 'OCULTAR' : 'MOSTRAR'}
                </button>
              </div>
            </label>

            {message && (
              <p
                role="status"
                className="auth-message"
                style={{
                  color:
                    message.includes('sucesso') || message.includes('Confira')
                      ? '#35d77c'
                      : '#ff5964',
                }}
              >
                {message}
              </p>
            )}

            <button
              type="submit"
              className="main-button"
              disabled={loading}
            >
              {loading
                ? 'AGUARDE...'
                : isRegister
                  ? 'CRIAR MINHA CONTA'
                  : 'ENTRAR NO VINNI VOICE'}
              <span>→</span>
            </button>
          </form>

          
<div className="switch-mode">
  {isRegister
    ? 'Já possui uma conta?'
    : 'Ainda não tem uma conta?'}

  <button
    onClick={() => {
      setIsRegister(!isRegister)
      setMessage('')
    }}
  >
    {isRegister ? 'Fazer login' : 'Criar conta'}
  </button>
</div>

<div className="download-apps">
  <span className="download-apps-title">
    BAIXE O VINNI VOICE
  </span>

  <a
    className="download-app-button download-windows"
    href="https://github.com/viniciusvgbbr-sketch/VINNI-VOICE/releases/download/v0.1.7/vinni-voice_0.1.7_x64-setup.exe?utm_source=chatgpt.com"
    target="_blank"
    rel="noopener noreferrer"
  >
    <span>🖥️</span>
    <span>
      <strong>BAIXAR PARA WINDOWS</strong>
      <small>Instalador para computador</small>
    </span>
    <span className="download-arrow">↓</span>
  </a>

  <a
    className="download-app-button download-android"
    href="https://github.com/viniciusvgbbr-sketch/VINNI-VOICE/releases/download/v0.1.7/VINNI-VOICE-0.1.7.apk"
    target="_blank"
    rel="noopener noreferrer"
  >
    <span>📱</span>
    <span>
      <strong>BAIXAR PARA ANDROID</strong>
      <small>Aplicativo para celular</small>
    </span>
    <span className="download-arrow">↓</span>
  </a>
</div>

<div className="card-footer">
  VINNI VOICE · CONECTANDO AMIGOS
</div>

        </div>
      </section>

      <footer className="footer">
        <span>© 2026 VINNI VOICE</span>
        <span>FEITO PARA JOGAR JUNTO.</span>
      </footer>
      
      {updateNotice}
    </main>
  )
}

export default App
