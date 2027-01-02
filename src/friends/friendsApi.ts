// VINNI VOICE — Sistema de amigos (etapa 1)
// Camada de acesso ao Supabase. Reutiliza apenas as tabelas e funções existentes:
//   vv_profiles(user_id, username)
//   vv_friend_requests(id, sender_id, receiver_id, status, created_at, responded_at)
//   vv_friendships(id, user_a, user_b, created_at)
//   vv_search_users(p_query), vv_send_friend_request(p_user_id),
//   vv_respond_friend_request(p_request_id, p_accept), vv_remove_friend(p_friend_id)
import { supabase } from '../supabase'

// Valor de "status" usado para solicitações aguardando resposta.
// Se no seu banco o valor for outro, altere somente esta constante.
export const FRIEND_REQUEST_PENDING = 'pending'
let friendChannelSequence = 0

export type FriendProfile = {
  user_id: string
  username: string
}

export type FriendRequestItem = {
  id: string
  sender_id: string
  receiver_id: string
  status: string
  created_at: string
  other: FriendProfile
}

export type FriendItem = {
  friendship_id: string
  created_at: string
  friend: FriendProfile
}

type FriendRequestRow = {
  id: string
  sender_id: string
  receiver_id: string
  status: string
  created_at: string
}

type FriendshipRow = {
  id: string
  user_a: string
  user_b: string
  created_at: string
}

function toError(error: { message?: string } | null, fallback: string) {
  return new Error(error?.message || fallback)
}

async function loadUsernames(userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const uniqueIds = Array.from(new Set(userIds))
  if (uniqueIds.length === 0) return names

  const { data, error } = await supabase
    .from('vv_profiles')
    .select('user_id, username')
    .in('user_id', uniqueIds)

  if (error) throw toError(error, 'Não foi possível carregar os perfis.')

  ;(data as FriendProfile[] | null ?? []).forEach((profile) => {
    names.set(profile.user_id, profile.username)
  })

  return names
}

function profileFor(userId: string, names: Map<string, string>): FriendProfile {
  return { user_id: userId, username: names.get(userId) ?? 'Usuário' }
}

export async function searchUsers(query: string): Promise<FriendProfile[]> {
  const { data, error } = await supabase.rpc('vv_search_users', {
    p_query: query,
  })

  if (error) throw toError(error, 'Não foi possível pesquisar usuários.')

  return (data as FriendProfile[] | null) ?? []
}

export async function sendFriendRequest(userId: string): Promise<void> {
  const { error } = await supabase.rpc('vv_send_friend_request', {
    p_user_id: userId,
  })

  if (error) throw toError(error, 'Não foi possível enviar a solicitação.')
}

export async function respondFriendRequest(
  requestId: string,
  accept: boolean
): Promise<void> {
  const { error } = await supabase.rpc('vv_respond_friend_request', {
    p_request_id: requestId,
    p_accept: accept,
  })

  if (error) throw toError(error, 'Não foi possível responder a solicitação.')
}

// Não existe função vv_* para cancelar; o cancelamento remove a própria
// solicitação pendente (depende da política RLS de DELETE para o remetente).
export async function cancelFriendRequest(
  requestId: string,
  myUserId: string
): Promise<void> {
  const { data, error } = await supabase
    .from('vv_friend_requests')
    .delete()
    .eq('id', requestId)
    .eq('sender_id', myUserId)
    .eq('status', FRIEND_REQUEST_PENDING)
    .select('id')

  if (error) throw toError(error, 'Não foi possível cancelar a solicitação.')

  if (!data || data.length === 0) {
    throw new Error(
      'Não foi possível cancelar: a solicitação não existe mais ou o banco não permite excluí-la.'
    )
  }
}

export async function removeFriend(friendId: string): Promise<void> {
  const { error } = await supabase.rpc('vv_remove_friend', {
    p_friend_id: friendId,
  })

  if (error) throw toError(error, 'Não foi possível remover o amigo.')
}

async function loadRequests(
  column: 'sender_id' | 'receiver_id',
  myUserId: string
): Promise<FriendRequestItem[]> {
  const { data, error } = await supabase
    .from('vv_friend_requests')
    .select('id, sender_id, receiver_id, status, created_at')
    .eq(column, myUserId)
    .eq('status', FRIEND_REQUEST_PENDING)
    .order('created_at', { ascending: false })

  if (error) throw toError(error, 'Não foi possível carregar as solicitações.')

  const rows = (data as FriendRequestRow[] | null) ?? []
  const otherIds = rows.map((row) =>
    column === 'receiver_id' ? row.sender_id : row.receiver_id
  )
  const names = await loadUsernames(otherIds)

  return rows.map((row) => ({
    ...row,
    other: profileFor(
      column === 'receiver_id' ? row.sender_id : row.receiver_id,
      names
    ),
  }))
}

export function loadIncomingRequests(myUserId: string) {
  return loadRequests('receiver_id', myUserId)
}

export function loadOutgoingRequests(myUserId: string) {
  return loadRequests('sender_id', myUserId)
}

export async function loadFriends(myUserId: string): Promise<FriendItem[]> {
  const { data, error } = await supabase
    .from('vv_friendships')
    .select('id, user_a, user_b, created_at')
    .or(`user_a.eq.${myUserId},user_b.eq.${myUserId}`)
    .order('created_at', { ascending: false })

  if (error) throw toError(error, 'Não foi possível carregar seus amigos.')

  const rows = (data as FriendshipRow[] | null) ?? []
  const friendIds = rows.map((row) =>
    row.user_a === myUserId ? row.user_b : row.user_a
  )
  const names = await loadUsernames(friendIds)

  return rows
    .map((row) => ({
      friendship_id: row.id,
      created_at: row.created_at,
      friend: profileFor(
        row.user_a === myUserId ? row.user_b : row.user_a,
        names
      ),
    }))
    .sort((a, b) =>
      a.friend.username.localeCompare(b.friend.username, 'pt-BR')
    )
}

export async function countIncomingRequests(myUserId: string): Promise<number> {
  const { count, error } = await supabase
    .from('vv_friend_requests')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', myUserId)
    .eq('status', FRIEND_REQUEST_PENDING)

  if (error) throw toError(error, 'Não foi possível contar as solicitações.')

  return count ?? 0
}

// Escuta mudanças em tempo real nas tabelas sociais e chama onChange.

export function subscribeToFriendChanges(
  channelName: string,
  onChange: () => void
): () => void {
  // Cada montagem recebe um canal exclusivo.
  // Evita reutilizar canais ainda em processo de encerramento.
  const uniqueChannelName =
    `${channelName}-${++friendChannelSequence}`

  let active = true

  const channel = supabase
    .channel(uniqueChannelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'vv_friend_requests',
      },
      () => {
        if (active) onChange()
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'vv_friendships',
      },
      () => {
        if (active) onChange()
      }
    )
    .subscribe()

  return () => {
    active = false
    void supabase.removeChannel(channel)
  }
}
