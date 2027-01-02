// VINNI VOICE — status e atividade dos amigos em tempo real (etapa 3)
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  loadFriendsRoomActivity,
  loadPresence,
  subscribeToPresence,
  type FriendRoomActivity,
} from './presenceApi'

const TICK_MS = 15_000
const ACTIVITY_REFRESH_MS = 30_000

export function useFriendsPresence(userId: string, friendIds: string[]) {
  const [lastSeen, setLastSeen] = useState<Map<string, string>>(new Map())
  const [activity, setActivity] = useState<Map<string, FriendRoomActivity>>(new Map())
  const [now, setNow] = useState(() => Date.now())

  const key = Array.from(new Set(friendIds)).sort().join(',')
  const idsRef = useRef<string[]>([])
  idsRef.current = key ? key.split(',') : []
  const activityTimerRef = useRef<number | null>(null)

  const refreshActivity = useCallback(async () => {
    try {
      setActivity(await loadFriendsRoomActivity(idsRef.current))
    } catch (error) {
      console.error('Erro ao carregar atividade dos amigos:', error)
    }
  }, [])

  useEffect(() => {
    const ids = key ? key.split(',') : []
    let cancelled = false

    if (ids.length === 0) {
      setLastSeen(new Map())
      setActivity(new Map())
      return
    }

    void loadPresence(ids)
      .then((rows) => {
        if (cancelled) return
        setLastSeen(new Map(rows.map((row) => [row.user_id, row.last_seen])))
      })
      .catch((error) => console.error('Erro ao carregar presença:', error))

    void refreshActivity()

    const unsubscribe = subscribeToPresence(
      `vv-presence-${userId}-${Math.random().toString(36).slice(2, 8)}`,
      (row) => {
        if (!idsRef.current.includes(row.user_id)) return
        setLastSeen((current) => {
          const next = new Map(current)
          next.set(row.user_id, row.last_seen)
          return next
        })
        setNow(Date.now())
      },
      () => {
        if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current)
        activityTimerRef.current = window.setTimeout(() => void refreshActivity(), 800)
      }
    )

    return () => {
      cancelled = true
      unsubscribe()
      if (activityTimerRef.current) window.clearTimeout(activityTimerRef.current)
    }
  }, [key, userId, refreshActivity])

  // Recalcula online/offline e atualiza a atividade periodicamente.
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), TICK_MS)
    const activityTick = window.setInterval(() => {
      if (!document.hidden && idsRef.current.length > 0) void refreshActivity()
    }, ACTIVITY_REFRESH_MS)

    return () => {
      window.clearInterval(tick)
      window.clearInterval(activityTick)
    }
  }, [refreshActivity])

  return { lastSeen, activity, now }
}
