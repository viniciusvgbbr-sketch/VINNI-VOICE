// VINNI VOICE — convites recebidos: tempo real, contador, som e aviso (etapa 3)
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getMyRoomInvites,
  respondRoomInvite,
  subscribeToRoomInvites,
  type RoomInvite,
  type RoomInviteResponse,
} from './invitesApi'

type Options = {
  userId: string | null
  // Dentro de uma sala de voz: sem som nem aviso (a chamada não é interrompida).
  silent: boolean
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

const RESPONSE_MESSAGES: Record<RoomInviteResponse['status'], string> = {
  accepted: 'Convite aceito! Entrando na sala...',
  rejected: 'Convite recusado.',
  expired: 'Este convite expirou.',
  cancelled: 'Este convite não é mais válido.',
}

export function useRoomInvites({ userId, silent }: Options) {
  const [invites, setInvites] = useState<RoomInvite[]>([])
  const [toastInviteId, setToastInviteId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [now, setNow] = useState(() => Date.now())

  const silentRef = useRef(silent)
  silentRef.current = silent
  const knownIdsRef = useRef<Set<string>>(new Set())
  const firstLoadRef = useRef(true)
  const soundContextRef = useRef<AudioContext | null>(null)

  // Som próprio de convite (diferente dos sons de entrada/saída e de mensagem).
  const playInviteSound = useCallback(() => {
    const context = soundContextRef.current
    if (!context || context.state !== 'running') return

    const now = context.currentTime
    ;[440, 554.37, 659.25, 880].forEach((frequency, index) => {
      const startAt = now + index * 0.07
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'triangle'
      oscillator.frequency.setValueAtTime(frequency, startAt)
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.16, startAt + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.14)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(startAt)
      oscillator.stop(startAt + 0.15)
    })
  }, [])

  useEffect(() => {
    const unlock = () => {
      try {
        if (!soundContextRef.current) soundContextRef.current = new AudioContext()
        if (soundContextRef.current.state === 'suspended') {
          void soundContextRef.current.resume().catch(() => undefined)
        }
      } catch {
        // Sem áudio disponível.
      }
    }

    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock)

    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
      const context = soundContextRef.current
      soundContextRef.current = null
      if (context && context.state !== 'closed') void context.close().catch(() => undefined)
    }
  }, [])

  const refresh = useCallback(async () => {
    if (!userId) return

    try {
      const list = await getMyRoomInvites()
      const fresh = list.filter((invite) => !knownIdsRef.current.has(invite.id))
      knownIdsRef.current = new Set(list.map((invite) => invite.id))
      setInvites(list)

      if (!firstLoadRef.current && fresh.length > 0 && !silentRef.current) {
        playInviteSound()
        setToastInviteId(fresh[0].id)
      }
      firstLoadRef.current = false
    } catch (error) {
      // Sem o SQL da etapa 3 a função não existe: apenas registra, sem quebrar o app.
      console.warn('Convites para salas:', errorMessage(error, 'indisponível'))
    }
  }, [userId, playInviteSound])

  useEffect(() => {
    if (!userId) {
      setInvites([])
      setToastInviteId(null)
      knownIdsRef.current = new Set()
      firstLoadRef.current = true
      return
    }

    void refresh()

    return subscribeToRoomInvites(`vv-room-invites-${userId}`, (_event, row) => {
      if (row.receiver_id === userId || row.receiver_id === undefined) void refresh()
    })
  }, [userId, refresh])

  // Convites expiram após 10 minutos: remove da tela sem depender do servidor.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const validInvites = invites.filter(
    (invite) => new Date(invite.expires_at).getTime() > now
  )
  const toastInvite = validInvites.find((invite) => invite.id === toastInviteId) ?? null

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 6000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const respond = useCallback(
    async (inviteId: string, accept: boolean): Promise<RoomInviteResponse | null> => {
      setBusyId(inviteId)
      setFeedback('')

      try {
        const result = await respondRoomInvite(inviteId, accept)
        setFeedback(RESPONSE_MESSAGES[result.status] ?? '')
        if (toastInviteId === inviteId) setToastInviteId(null)
        await refresh()
        return result
      } catch (error) {
        // Ex.: sala cheia — o convite continua pendente no servidor.
        setFeedback(errorMessage(error, 'Não foi possível responder o convite.'))
        await refresh()
        return null
      } finally {
        setBusyId(null)
      }
    },
    [refresh, toastInviteId]
  )

  return {
    invites: validInvites,
    toastInvite,
    dismissToast: () => setToastInviteId(null),
    feedback,
    clearFeedback: () => setFeedback(''),
    busyId,
    now,
    respond,
    refresh,
  }
}
