// VINNI VOICE — contador de solicitações de amizade recebidas (tempo real)
import { useCallback, useEffect, useState } from 'react'
import { countIncomingRequests, subscribeToFriendChanges } from './friendsApi'

export function useFriendRequestsCount(userId: string | null): number {
  const [count, setCount] = useState(0)

  const refresh = useCallback(async () => {
    if (!userId) return

    try {
      setCount(await countIncomingRequests(userId))
    } catch (error) {
      console.error('Erro ao contar solicitações de amizade:', error)
    }
  }, [userId])

  useEffect(() => {
    if (!userId) {
      setCount(0)
      return
    }

    void refresh()

    return subscribeToFriendChanges(`vv-friend-count-${userId}`, () => {
      void refresh()
    })
  }, [userId, refresh])

  return count
}
