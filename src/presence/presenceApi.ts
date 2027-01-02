// VINNI VOICE — Presença global e atividade em salas (etapa 3)
// Reutiliza:
//   vv_user_presence(user_id PK, last_seen)  — RLS: próprio usuário + amigos
//   room_presence(room_id, user_id, last_seen) — RLS: somente salas das quais sou membro
//   rooms(id, name, ...)                        — RLS existente
import { supabase } from '../supabase'

export const PRESENCE_HEARTBEAT_MS = 30_000
export const PRESENCE_MIN_WRITE_GAP_MS = 25_000
export const PRESENCE_ONLINE_WINDOW_MS = 90_000
// Mesma janela que o app já usa para room_presence (heartbeat de 15s, expira em 45s).
export const ROOM_ACTIVITY_WINDOW_MS = 45_000

export type PresenceRow = {
  user_id: string
  last_seen: string
}

export type FriendRoomActivity = {
  roomId: string
  roomName: string
}

export async function touchPresence(userId: string): Promise<void> {
  const { error } = await supabase
    .from('vv_user_presence')
    .upsert(
      { user_id: userId, last_seen: new Date().toISOString() },
      { onConflict: 'user_id' }
    )

  if (error) throw new Error(error.message)
}

// Ao sair da conta: marca como offline imediatamente (fora da janela de 90s).
export async function setPresenceOffline(userId: string): Promise<void> {
  try {
    await supabase
      .from('vv_user_presence')
      .upsert(
        {
          user_id: userId,
          last_seen: new Date(Date.now() - PRESENCE_ONLINE_WINDOW_MS - 1_000).toISOString(),
        },
        { onConflict: 'user_id' }
      )
  } catch (error) {
    console.error('Erro ao encerrar presença:', error)
  }
}

export async function loadPresence(userIds: string[]): Promise<PresenceRow[]> {
  const ids = Array.from(new Set(userIds))
  if (ids.length === 0) return []

  const { data, error } = await supabase
    .from('vv_user_presence')
    .select('user_id, last_seen')
    .in('user_id', ids)

  if (error) throw new Error(error.message)

  return (data as PresenceRow[] | null) ?? []
}

// Somente o que o RLS permite: salas em que EU também sou membro.
// Se o nome da sala não for visível, a atividade simplesmente não é mostrada.
export async function loadFriendsRoomActivity(
  friendIds: string[]
): Promise<Map<string, FriendRoomActivity>> {
  const activity = new Map<string, FriendRoomActivity>()
  const ids = Array.from(new Set(friendIds))
  if (ids.length === 0) return activity

  const since = new Date(Date.now() - ROOM_ACTIVITY_WINDOW_MS).toISOString()

  const { data: rows, error } = await supabase
    .from('room_presence')
    .select('room_id, user_id, last_seen')
    .in('user_id', ids)
    .gt('last_seen', since)

  if (error) throw new Error(error.message)

  const presenceRows = (rows as { room_id: string; user_id: string; last_seen: string }[] | null) ?? []
  if (presenceRows.length === 0) return activity

  const { data: rooms, error: roomsError } = await supabase
    .from('rooms')
    .select('id, name')
    .in('id', Array.from(new Set(presenceRows.map((row) => row.room_id))))

  if (roomsError) throw new Error(roomsError.message)

  const roomNames = new Map<string, string>()
  ;((rooms as { id: string; name: string }[] | null) ?? []).forEach((room) => {
    roomNames.set(room.id, room.name)
  })

  presenceRows
    .sort((a, b) => b.last_seen.localeCompare(a.last_seen))
    .forEach((row) => {
      const roomName = roomNames.get(row.room_id)
      if (roomName && !activity.has(row.user_id)) {
        activity.set(row.user_id, { roomId: row.room_id, roomName })
      }
    })

  return activity
}

export function subscribeToPresence(
  channelName: string,
  onPresence: (row: PresenceRow) => void,
  onRoomPresenceChange: () => void
): () => void {
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'vv_user_presence' },
      (payload) => {
        const row = payload.new as Partial<PresenceRow>
        if (row?.user_id && row.last_seen) {
          onPresence({ user_id: row.user_id, last_seen: row.last_seen })
        }
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_presence' },
      () => onRoomPresenceChange()
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}

export function isOnline(lastSeen: string | null | undefined, now: number): boolean {
  if (!lastSeen) return false
  const time = new Date(lastSeen).getTime()
  return !Number.isNaN(time) && now - time <= PRESENCE_ONLINE_WINDOW_MS
}

export function formatLastSeen(lastSeen: string | null | undefined, now: number): string {
  if (!lastSeen) return 'OFFLINE'
  const time = new Date(lastSeen).getTime()
  if (Number.isNaN(time)) return 'OFFLINE'

  const minutes = Math.max(1, Math.round((now - time) / 60_000))
  if (minutes < 60) return `VISTO HÁ ${minutes} MIN`

  const hours = Math.round(minutes / 60)
  if (hours < 24) return `VISTO HÁ ${hours} H`

  const days = Math.round(hours / 24)
  if (days < 7) return `VISTO HÁ ${days} ${days === 1 ? 'DIA' : 'DIAS'}`

  return `VISTO EM ${new Date(time).toLocaleDateString('pt-BR')}`
}
