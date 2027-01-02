// VINNI VOICE — Convites para salas (etapa 3)
// Depende do SQL da etapa 3 (vv_room_invites + vv_send_room_invite,
// vv_respond_room_invite, vv_get_my_room_invites). O código de convite da
// sala nunca é lido nem exibido por este módulo.
import { supabase } from '../supabase'

export const ROOM_INVITE_TTL_MS = 10 * 60_000

export type RoomInvite = {
  id: string
  room_id: string
  room_name: string
  sender_id: string
  sender_username: string
  created_at: string
  expires_at: string
}

export type RoomInviteResponse = {
  status: 'accepted' | 'rejected' | 'expired' | 'cancelled'
  room_id?: string
}

export type MyRoom = {
  id: string
  name: string
  max_participants: number
}

function friendlyError(error: { message?: string; code?: string } | null, fallback: string) {
  const message = error?.message ?? ''
  if (
    error?.code === 'PGRST202' ||
    /could not find the function|schema cache/i.test(message)
  ) {
    return new Error(
      'Convites ainda não ativados: execute o SQL da etapa 3 no Supabase.'
    )
  }
  return new Error(message || fallback)
}

export async function sendRoomInvite(roomId: string, friendId: string): Promise<string> {
  const { data, error } = await supabase.rpc('vv_send_room_invite', {
    p_room_id: roomId,
    p_friend_id: friendId,
  })

  if (error) throw friendlyError(error, 'Não foi possível enviar o convite.')

  return data as string
}

export async function respondRoomInvite(
  inviteId: string,
  accept: boolean
): Promise<RoomInviteResponse> {
  const { data, error } = await supabase.rpc('vv_respond_room_invite', {
    p_invite_id: inviteId,
    p_accept: accept,
  })

  if (error) throw friendlyError(error, 'Não foi possível responder o convite.')

  return data as RoomInviteResponse
}

export async function getMyRoomInvites(): Promise<RoomInvite[]> {
  const { data, error } = await supabase.rpc('vv_get_my_room_invites')

  if (error) throw friendlyError(error, 'Não foi possível carregar os convites.')

  return (data as RoomInvite[] | null) ?? []
}

// Minhas salas (o RLS de rooms já limita às salas das quais sou membro).
export async function loadMyRooms(): Promise<MyRoom[]> {
  const { data, error } = await supabase
    .from('rooms')
    .select('id, name, max_participants')
    .order('name', { ascending: true })

  if (error) throw new Error(error.message || 'Não foi possível carregar suas salas.')

  return (data as MyRoom[] | null) ?? []
}

export function subscribeToRoomInvites(
  channelName: string,
  onChange: (event: 'INSERT' | 'UPDATE' | 'DELETE', row: { receiver_id?: string; sender_id?: string }) => void
): () => void {
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'vv_room_invites' },
      (payload) =>
        onChange(
          payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE',
          (payload.new ?? {}) as { receiver_id?: string; sender_id?: string }
        )
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}

export function inviteMinutesLeft(invite: RoomInvite, now: number): number {
  const remaining = new Date(invite.expires_at).getTime() - now
  if (remaining <= 0) return 0
  return Math.max(1, Math.floor(remaining / 60_000))
}
