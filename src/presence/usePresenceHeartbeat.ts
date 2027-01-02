// VINNI VOICE — heartbeat da presença global (etapa 3)
// Grava last_seen a cada 30s somente com o app visível e nunca com menos de 25s
// desde a última gravação. Ao fechar/perder conexão, expira sozinho após 90s.
import { useEffect, useRef } from 'react'
import {
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_MIN_WRITE_GAP_MS,
  touchPresence,
} from './presenceApi'

export function usePresenceHeartbeat(userId: string | null) {
  const lastWriteRef = useRef(0)

  useEffect(() => {
    if (!userId) return

    const currentUserId = userId
    let cancelled = false
    let writing = false

    async function beat(force = false) {
      if (cancelled || writing || document.hidden) return
      if (!force && Date.now() - lastWriteRef.current < PRESENCE_MIN_WRITE_GAP_MS) return

      writing = true
      try {
        await touchPresence(currentUserId)
        lastWriteRef.current = Date.now()
      } catch (error) {
        if (!cancelled) console.error('Erro ao atualizar presença global:', error)
      } finally {
        writing = false
      }
    }

    void beat(true)

    const timer = window.setInterval(() => {
      void beat()
    }, PRESENCE_HEARTBEAT_MS)

    const handleVisibility = () => {
      if (!document.hidden) void beat()
    }

    const handleOnline = () => {
      void beat()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleOnline)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('online', handleOnline)
      lastWriteRef.current = 0
    }
  }, [userId])
}
