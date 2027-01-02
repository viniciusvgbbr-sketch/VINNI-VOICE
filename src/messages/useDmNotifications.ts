// VINNI VOICE — contador de não lidas + notificações de mensagens novas (etapa 2)
// Som de interface local (nunca publicado no microfone/LiveKit), aviso visual dentro
// do app e notificação do sistema quando a janela está em segundo plano.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  countUnreadMessages,
  loadUsername,
  subscribeToDmMessages,
  type DmMessage,
} from './dmApi'

export type DmToast = {
  id: string
  conversationId: string
  senderId: string
  senderName: string
  body: string
}

type Options = {
  userId: string | null
  activeConversationId: string | null
  // Quando verdadeiro (ex.: dentro de uma sala de voz), não toca som nem mostra aviso.
  silent: boolean
}

// Pede permissão de notificação do sistema (chamar a partir de um clique do usuário).
export function requestDmNotificationPermission() {
  try {
    if ('Notification' in window && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => undefined)
    }
  } catch {
    // WebView sem suporte à API de notificações: ignora.
  }
}

function showSystemNotification(title: string, body: string, onClick: () => void) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return

    const notification = new Notification(title, { body, tag: 'vinni-dm' })
    notification.onclick = () => {
      window.focus()
      onClick()
      notification.close()
    }
  } catch {
    // Sem suporte no WebView atual: o aviso dentro do app continua funcionando.
  }
}

export function useDmNotifications({ userId, activeConversationId, silent }: Options) {
  const [unreadCount, setUnreadCount] = useState(0)
  const [toast, setToast] = useState<DmToast | null>(null)

  const activeRef = useRef(activeConversationId)
  const silentRef = useRef(silent)
  const soundContextRef = useRef<AudioContext | null>(null)
  const openRequestRef = useRef<(conversationId: string, senderId: string) => void>(() => undefined)

  activeRef.current = activeConversationId
  silentRef.current = silent

  const refresh = useCallback(async () => {
    if (!userId) return

    try {
      setUnreadCount(await countUnreadMessages(userId))
    } catch (error) {
      console.error('Erro ao contar mensagens não lidas:', error)
    }
  }, [userId])

  // Libera o áudio do aviso no primeiro gesto do usuário.
  useEffect(() => {
    const unlock = () => {
      try {
        if (!soundContextRef.current) soundContextRef.current = new AudioContext()
        if (soundContextRef.current.state === 'suspended') {
          void soundContextRef.current.resume().catch(() => undefined)
        }
      } catch {
        // Áudio indisponível: segue sem som.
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

  const playMessageSound = useCallback(() => {
    const context = soundContextRef.current
    if (!context || context.state !== 'running') return

    const now = context.currentTime
    ;[659.25, 987.77].forEach((frequency, index) => {
      const startAt = now + index * 0.08
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, startAt)
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.11)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(startAt)
      oscillator.stop(startAt + 0.12)
    })
  }, [])

  useEffect(() => {
    if (!userId) {
      setUnreadCount(0)
      setToast(null)
      return
    }

    void refresh()

    return subscribeToDmMessages(`vv-dm-notify-${userId}`, (event, message: DmMessage) => {
      void refresh()

      if (event !== 'INSERT' || message.sender_id === userId) return

      const isViewing =
        message.conversation_id === activeRef.current && !document.hidden
      if (isViewing) return

      void loadUsername(message.sender_id)
        .catch(() => 'Amigo')
        .then((senderName) => {
          if (document.hidden || !document.hasFocus()) {
            showSystemNotification(
              `Nova mensagem de ${senderName}`,
              message.body,
              () => openRequestRef.current(message.conversation_id, message.sender_id)
            )
          }

          if (silentRef.current) return

          playMessageSound()
          setToast({
            id: message.id,
            conversationId: message.conversation_id,
            senderId: message.sender_id,
            senderName,
            body: message.body,
          })
        })
    })
  }, [userId, refresh, playMessageSound])

  // O aviso some sozinho depois de alguns segundos.
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const dismissToast = useCallback(() => setToast(null), [])

  const setOpenRequestHandler = useCallback(
    (handler: (conversationId: string, senderId: string) => void) => {
      openRequestRef.current = handler
    },
    []
  )

  return { unreadCount, toast, dismissToast, refresh, setOpenRequestHandler }
}
