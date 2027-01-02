// VINNI VOICE — Mensagens privadas (etapa 2)
// Reutiliza exclusivamente a estrutura existente:
//   vv_dm_conversations(id, user_a, user_b, created_at, last_message_at)
//   vv_dm_messages(id, conversation_id, sender_id, body, created_at, read_at)
//   vv_get_or_create_dm(p_friend_id) -> uuid
//   vv_mark_dm_read(p_conversation_id) -> void
// last_message_at é atualizado pelo trigger existente (vv_update_dm_timestamp).
import { supabase } from '../supabase'

export const DM_MAX_LENGTH = 2000

export type DmMessage = {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  created_at: string
  read_at: string | null
}

export type DmConversation = {
  id: string
  user_a: string
  user_b: string
  created_at: string
  last_message_at: string
}

export type DmConversationItem = DmConversation & {
  other_user_id: string
  other_username: string
  last_message: DmMessage | null
  unread_count: number
}

const MESSAGE_COLUMNS = 'id, conversation_id, sender_id, body, created_at, read_at'
const CONVERSATION_COLUMNS = 'id, user_a, user_b, created_at, last_message_at'

function toError(error: { message?: string } | null, fallback: string) {
  return new Error(error?.message || fallback)
}

export function otherParticipant(conversation: DmConversation, myUserId: string) {
  return conversation.user_a === myUserId ? conversation.user_b : conversation.user_a
}

export async function getOrCreateDm(friendId: string): Promise<string> {
  const { data, error } = await supabase.rpc('vv_get_or_create_dm', {
    p_friend_id: friendId,
  })

  if (error) throw toError(error, 'Não foi possível abrir a conversa.')
  if (typeof data !== 'string') throw new Error('Conversa não encontrada.')

  return data
}

export async function markDmRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('vv_mark_dm_read', {
    p_conversation_id: conversationId,
  })

  if (error) throw toError(error, 'Não foi possível marcar as mensagens como lidas.')
}

export async function loadMyConversations(myUserId: string): Promise<DmConversation[]> {
  const { data, error } = await supabase
    .from('vv_dm_conversations')
    .select(CONVERSATION_COLUMNS)
    .or(`user_a.eq.${myUserId},user_b.eq.${myUserId}`)
    .order('last_message_at', { ascending: false })

  if (error) throw toError(error, 'Não foi possível carregar as conversas.')

  return (data as DmConversation[] | null) ?? []
}

export async function loadConversation(conversationId: string): Promise<DmConversation | null> {
  const { data, error } = await supabase
    .from('vv_dm_conversations')
    .select(CONVERSATION_COLUMNS)
    .eq('id', conversationId)
    .maybeSingle()

  if (error) throw toError(error, 'Não foi possível carregar a conversa.')

  return (data as DmConversation | null) ?? null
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

  ;((data as { user_id: string; username: string }[] | null) ?? []).forEach((profile) => {
    names.set(profile.user_id, profile.username)
  })

  return names
}

export async function loadUsername(userId: string): Promise<string> {
  const names = await loadUsernames([userId])
  return names.get(userId) ?? 'Usuário'
}

async function loadUnreadRows(
  conversationIds: string[],
  myUserId: string
): Promise<{ conversation_id: string }[]> {
  if (conversationIds.length === 0) return []

  const { data, error } = await supabase
    .from('vv_dm_messages')
    .select('conversation_id')
    .in('conversation_id', conversationIds)
    .neq('sender_id', myUserId)
    .is('read_at', null)
    .limit(5000)

  if (error) throw toError(error, 'Não foi possível contar as mensagens não lidas.')

  return (data as { conversation_id: string }[] | null) ?? []
}

export async function loadConversationList(myUserId: string): Promise<DmConversationItem[]> {
  const conversations = await loadMyConversations(myUserId)
  if (conversations.length === 0) return []

  const ids = conversations.map((item) => item.id)

  const [names, unreadRows, lastMessages] = await Promise.all([
    loadUsernames(conversations.map((item) => otherParticipant(item, myUserId))),
    loadUnreadRows(ids, myUserId),
    Promise.all(
      conversations.map(async (conversation) => {
        const { data, error } = await supabase
          .from('vv_dm_messages')
          .select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversation.id)
          .order('created_at', { ascending: false })
          .limit(1)

        if (error) throw toError(error, 'Não foi possível carregar a última mensagem.')

        return ((data as DmMessage[] | null) ?? [])[0] ?? null
      })
    ),
  ])

  const unreadByConversation = new Map<string, number>()
  unreadRows.forEach((row) => {
    unreadByConversation.set(
      row.conversation_id,
      (unreadByConversation.get(row.conversation_id) ?? 0) + 1
    )
  })

  return conversations.map((conversation, index) => {
    const otherId = otherParticipant(conversation, myUserId)

    return {
      ...conversation,
      other_user_id: otherId,
      other_username: names.get(otherId) ?? 'Usuário',
      last_message: lastMessages[index],
      unread_count: unreadByConversation.get(conversation.id) ?? 0,
    }
  })
}

export async function countUnreadMessages(myUserId: string): Promise<number> {
  const conversations = await loadMyConversations(myUserId)
  const rows = await loadUnreadRows(
    conversations.map((item) => item.id),
    myUserId
  )
  return rows.length
}

export async function loadMessages(conversationId: string): Promise<DmMessage[]> {
  const { data, error } = await supabase
    .from('vv_dm_messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(300)

  if (error) throw toError(error, 'Não foi possível carregar as mensagens.')

  return ((data as DmMessage[] | null) ?? []).reverse()
}

export async function sendDmMessage(
  conversationId: string,
  myUserId: string,
  body: string
): Promise<DmMessage> {
  const { data, error } = await supabase
    .from('vv_dm_messages')
    .insert({
      conversation_id: conversationId,
      sender_id: myUserId,
      body,
    })
    .select(MESSAGE_COLUMNS)
    .single()

  if (error) throw toError(error, 'Não foi possível enviar a mensagem.')

  return data as DmMessage
}

type DmChangeHandler = (event: 'INSERT' | 'UPDATE', message: DmMessage) => void

// Tempo real: novas mensagens (INSERT) e confirmações de leitura (UPDATE de read_at).
export function subscribeToDmMessages(
  channelName: string,
  onChange: DmChangeHandler,
  conversationId?: string
): () => void {
  const filter = conversationId ? `conversation_id=eq.${conversationId}` : undefined

  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'vv_dm_messages', filter },
      (payload) => onChange('INSERT', payload.new as DmMessage)
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'vv_dm_messages', filter },
      (payload) => onChange('UPDATE', payload.new as DmMessage)
    )
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}
