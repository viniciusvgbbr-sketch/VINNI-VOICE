import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { Room, RoomEvent, Track } from 'livekit-client'
import { invoke } from '@tauri-apps/api/core'
import { supabase } from './supabase'
import './App.css'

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

  const chatFileInputRef = useRef<HTMLInputElement | null>(null)
  const chatMessagesEndRef = useRef<HTMLDivElement | null>(null)

  // Estados da comunicação por voz
  const liveKitRoomRef = useRef<Room | null>(null)
  const [voiceStatus, setVoiceStatus] = useState('Desconectado')
  const [voiceError, setVoiceError] = useState('')
  const [isMicEnabled, setIsMicEnabled] = useState(false)
  const [micLoading, setMicLoading] = useState(false)
  const [isScreenSharing, setIsScreenSharing] = useState(false)
  const [screenShareLoading, setScreenShareLoading] = useState(false)
  const [screenShares, setScreenShares] = useState<ScreenShareItem[]>([])
  const [watchingScreenShareIds, setWatchingScreenShareIds] = useState<string[]>([])
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipant[]>([])
  const [participantVolumes, setParticipantVolumes] = useState<Record<string, number>>({})
  const participantVolumesRef = useRef<Record<string, number>>({})
  const audioElementsByParticipantRef = useRef<Map<string, Set<HTMLMediaElement>>>(new Map())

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
    setActiveRoom(room)
    setMessage('')
  }

  // Remove a presença no banco antes de fechar a sala.
  async function handleLeaveRoom() {
    if (!activeRoom || !user) return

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
      setActiveRoom(null)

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
        updateVoiceParticipants(liveRoom)
      })
      .on(RoomEvent.ParticipantDisconnected, () => {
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

      if (liveKitRoomRef.current === liveRoom) {
        liveKitRoomRef.current = null
      }

      audioElements.forEach((element) => element.remove())
      audioElements.clear()
      audioElementsByParticipant.clear()
      audioElementsByParticipantRef.current = new Map()

      void liveRoom.disconnect()
    }
  }, [activeRoom?.id, user?.id])

  // Liga ou desliga o microfone manualmente.
  async function handleToggleMicrophone() {
    const liveRoom = liveKitRoomRef.current

    if (!liveRoom || voiceStatus !== 'Conectado') return

    const nextState = !isMicEnabled

    setMicLoading(true)
    setVoiceError('')

    try {
      await liveRoom.localParticipant.setMicrophoneEnabled(nextState)

      setIsMicEnabled(nextState)
      updateVoiceParticipants(liveRoom)
    } catch (error: any) {
      setVoiceError(
        error.message || 'Não foi possível acessar o microfone.'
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

    if (error) throw error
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
  async function handleToggleScreenShare() {
    const liveRoom = liveKitRoomRef.current

    if (!liveRoom || voiceStatus !== 'Conectado') return

    setScreenShareLoading(true)
    setVoiceError('')

    try {
      if (isAndroidTauriApp()) {
        if (isScreenSharing) {
          await invoke<{ stopped: boolean }>('plugin:screen-share|stop')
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
      const errorName = error?.name
      if (errorName === 'NotAllowedError' || errorName === 'AbortError') {
        setVoiceError('Compartilhamento cancelado. Nenhuma tela foi compartilhada.')
      } else {
        setVoiceError(
          error?.message || 'Não foi possível iniciar o compartilhamento de tela.',
        )
      }
      setIsScreenSharing(false)
    } finally {
      setScreenShareLoading(false)
    }
  }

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

    // TELA INTERNA DA SALA - VINNI VOICE
  if (activeRoom) {
    return (
      <main className="room-chat-shell">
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

          <button
            type="button"
            className="room-chat-back"
            onClick={handleLeaveRoom}
          >
            ← VOLTAR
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
                  <span>🎮</span>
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
    ＋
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
        </div>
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

            <button className="logout-button" onClick={handleLogout}>
              SAIR
            </button>
          </div>
        </header>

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
              <div className="action-icon">＋</div>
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
      </main>
    )
  }

  // Tela de login e cadastro.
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
    href="https://github.com/viniciusvgbbr-sketch/VINNI-VOICE/releases/latest/download/vinni-voice_0.1.0_x64-setup.exe"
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
    href="https://github.com/viniciusvgbbr-sketch/VINNI-VOICE/releases/latest/download/app-universal-release.apk"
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
    </main>
  )
}

export default App