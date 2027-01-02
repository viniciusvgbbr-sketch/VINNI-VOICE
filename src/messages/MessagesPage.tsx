// VINNI VOICE — tela MENSAGENS (etapa 2): lista de conversas + chat individual
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { loadFriends, type FriendItem } from '../friends/friendsApi'
import {
  DM_MAX_LENGTH,
  getOrCreateDm,
  loadConversation,
  loadConversationList,
  loadMessages,
  loadUsername,
  markDmRead,
  otherParticipant,
  sendDmMessage,
  subscribeToDmMessages,
  type DmConversationItem,
  type DmMessage,
} from './dmApi'
import { useFriendsPresence } from '../presence/useFriendsPresence'
import { PresenceDot, PresenceLabel } from '../presence/PresenceIndicator'
import InviteFriendDialog from '../invites/InviteFriendDialog'

export type DmOpenRequest = {
  friendId: string
  nonce: number
}

type MessagesPageProps = {
  userId: string
  // Abre direto a conversa com este amigo (vindo da tela AMIGOS ou de um aviso).
  openRequest?: DmOpenRequest | null
  onActiveConversationChange?: (conversationId: string | null) => void
  onUnreadChanged?: () => void
}

type ActiveChat = {
  conversationId: string
  otherUserId: string
  otherUsername: string
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function formatListDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return formatTime(value)
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'ONTEM'
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

function formatDayLabel(value: string) {
  const date = new Date(value)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return 'HOJE'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'ONTEM'
  return date.toLocaleDateString('pt-BR')
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="vv-friends-avatar" aria-hidden="true">
      {(name.trim()[0] || 'V').toUpperCase()}
    </span>
  )
}

function MessagesPage({
  userId,
  openRequest = null,
  onActiveConversationChange,
  onUnreadChanged,
}: MessagesPageProps) {
  const [conversations, setConversations] = useState<DmConversationItem[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [active, setActive] = useState<ActiveChat | null>(null)
  const [messages, setMessages] = useState<DmMessage[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [showNewChat, setShowNewChat] = useState(false)
  const [friends, setFriends] = useState<FriendItem[] | null>(null)
  // Etapa 3: presença dos participantes e convite para sala
  const [showInvite, setShowInvite] = useState(false)

  const activeRef = useRef<ActiveChat | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const reloadTimerRef = useRef<number | null>(null)
  const openedRequestRef = useRef<number | null>(null)

  activeRef.current = active

  const reloadList = useCallback(async () => {
    try {
      setConversations(await loadConversationList(userId))
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível carregar as conversas.'))
    } finally {
      setLoadingList(false)
    }
  }, [userId])

  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current) window.clearTimeout(reloadTimerRef.current)
    reloadTimerRef.current = window.setTimeout(() => {
      void reloadList()
    }, 250)
  }, [reloadList])

  const markRead = useCallback(
    async (conversationId: string) => {
      try {
        await markDmRead(conversationId)
        onUnreadChanged?.()
        scheduleReload()
      } catch (error) {
        console.error('Erro ao marcar mensagens como lidas:', error)
      }
    },
    [onUnreadChanged, scheduleReload]
  )

  const openChat = useCallback(
    async (chat: ActiveChat) => {
      setActive(chat)
      setMessages([])
      setText('')
      setShowNewChat(false)
      setLoadingMessages(true)
      setFeedback('')

      try {
        const history = await loadMessages(chat.conversationId)
        if (activeRef.current?.conversationId !== chat.conversationId) return
        setMessages(history)

        if (history.some((message) => message.sender_id !== userId && !message.read_at)) {
          await markRead(chat.conversationId)
        }
      } catch (error) {
        setFeedback(errorMessage(error, 'Não foi possível carregar as mensagens.'))
      } finally {
        setLoadingMessages(false)
      }
    },
    [markRead, userId]
  )

  const openChatWithFriend = useCallback(
    async (friendId: string, friendName?: string) => {
      setFeedback('')

      try {
        const conversationId = await getOrCreateDm(friendId)
        const otherUsername = friendName ?? (await loadUsername(friendId))
        await openChat({ conversationId, otherUserId: friendId, otherUsername })
        scheduleReload()
      } catch (error) {
        setFeedback(errorMessage(error, 'Não foi possível abrir a conversa.'))
      }
    },
    [openChat, scheduleReload]
  )

  // Carrega a lista e escuta mensagens novas / confirmações de leitura em tempo real.
  useEffect(() => {
    void reloadList()

    const unsubscribe = subscribeToDmMessages(`vv-dm-page-${userId}`, (event, message) => {
      scheduleReload()

      const current = activeRef.current
      if (!current || message.conversation_id !== current.conversationId) return

      if (event === 'INSERT') {
        setMessages((list) =>
          list.some((item) => item.id === message.id) ? list : [...list, message]
        )

        if (message.sender_id !== userId && !document.hidden) {
          void markRead(current.conversationId)
        }
      } else {
        setMessages((list) =>
          list.map((item) => (item.id === message.id ? { ...item, ...message } : item))
        )
      }
    })

    return () => {
      unsubscribe()
      if (reloadTimerRef.current) window.clearTimeout(reloadTimerRef.current)
    }
  }, [userId, reloadList, scheduleReload, markRead])

  // Abre a conversa pedida pela tela AMIGOS ou por um aviso de mensagem.
  useEffect(() => {
    if (!openRequest || openedRequestRef.current === openRequest.nonce) return
    openedRequestRef.current = openRequest.nonce
    void openChatWithFriend(openRequest.friendId)
  }, [openRequest, openChatWithFriend])

  // Informa ao App qual conversa está aberta (para não notificar o que já está na tela).
  useEffect(() => {
    onActiveConversationChange?.(active?.conversationId ?? null)
  }, [active?.conversationId, onActiveConversationChange])

  useEffect(() => {
    return () => onActiveConversationChange?.(null)
  }, [onActiveConversationChange])

  // Ao voltar para a janela, marca como lidas as mensagens da conversa aberta.
  useEffect(() => {
    const handleVisibility = () => {
      const current = activeRef.current
      if (!document.hidden && current) void markRead(current.conversationId)
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [markRead])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, active?.conversationId])

  async function handleSend(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (!active || sending) return

    const body = text.trim()
    if (!body) return

    setSending(true)
    setFeedback('')

    try {
      const sent = await sendDmMessage(active.conversationId, userId, body)
      setText('')
      setMessages((list) => (list.some((item) => item.id === sent.id) ? list : [...list, sent]))
      scheduleReload()
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível enviar a mensagem.'))
    } finally {
      setSending(false)
    }
  }

  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleSend()
    }
  }

  async function handleToggleNewChat() {
    const next = !showNewChat
    setShowNewChat(next)

    if (next && friends === null) {
      try {
        setFriends(await loadFriends(userId))
      } catch (error) {
        setFriends([])
        setFeedback(errorMessage(error, 'Não foi possível carregar seus amigos.'))
      }
    }
  }

  async function handleOpenExisting(item: DmConversationItem) {
    await openChat({
      conversationId: item.id,
      otherUserId: item.other_user_id,
      otherUsername: item.other_username,
    })
  }

  // Garante o nome correto se a conversa foi aberta por id (ex.: aviso).
  useEffect(() => {
    if (!active || active.otherUsername !== 'Usuário') return
    void loadConversation(active.conversationId).then(async (conversation) => {
      if (!conversation) return
      const otherId = otherParticipant(conversation, userId)
      const name = await loadUsername(otherId)
      setActive((current) =>
        current && current.conversationId === conversation.id
          ? { ...current, otherUsername: name }
          : current
      )
    })
  }, [active, userId])

  const presence = useFriendsPresence(userId, [
    ...conversations.map((item) => item.other_user_id),
    ...(active ? [active.otherUserId] : []),
  ])

  const lastOwnReadId = [...messages]
    .reverse()
    .find((message) => message.sender_id === userId && message.read_at)?.id

  function renderMessages() {
    if (loadingMessages) {
      return <div className="vv-dm-empty">CARREGANDO MENSAGENS...</div>
    }

    if (messages.length === 0) {
      return (
        <div className="vv-dm-empty" data-testid="dm-empty-chat">
          <span>💬</span>
          <strong>NENHUMA MENSAGEM AINDA</strong>
          <p>Diga olá para {active?.otherUsername}!</p>
        </div>
      )
    }

    let lastDay = ''

    return messages.map((message) => {
      const mine = message.sender_id === userId
      const day = new Date(message.created_at).toDateString()
      const showDay = day !== lastDay
      lastDay = day

      return (
        <div key={message.id} className="vv-dm-message-group">
          {showDay && (
            <div className="vv-dm-day">
              <span>{formatDayLabel(message.created_at)}</span>
            </div>
          )}

          <div
            className={mine ? 'vv-dm-message is-mine' : 'vv-dm-message'}
            data-testid={mine ? 'dm-message-mine' : 'dm-message-theirs'}
          >
            <p className="vv-dm-message-body">{message.body}</p>
            <div className="vv-dm-message-meta">
              <span>{formatTime(message.created_at)}</span>
              {mine && (
                <span
                  className={message.read_at ? 'vv-dm-receipt is-read' : 'vv-dm-receipt'}
                  data-testid="dm-message-receipt"
                  title={
                    message.read_at
                      ? `Lida às ${formatTime(message.read_at)}`
                      : 'Enviada'
                  }
                >
                  {message.read_at ? '✓✓' : '✓'}
                </span>
              )}
            </div>
          </div>

          {mine && message.id === lastOwnReadId && message.read_at && (
            <div className="vv-dm-seen" data-testid="dm-read-confirmation">
              VISTA ÀS {formatTime(message.read_at)}
            </div>
          )}
        </div>
      )
    })
  }

  return (
    <section
      className={active ? 'settings-page vv-dm-page has-active' : 'settings-page vv-dm-page'}
      data-testid="messages-page"
    >
      <div className="dashboard-heading">
        <div>
          <div className="hero-tag">CONVERSAS PRIVADAS</div>
          <h1>MENSAGENS</h1>
          <p>Converse em particular com seus amigos.</p>
        </div>
      </div>

      {feedback && (
        <div className="dashboard-message" role="status" data-testid="dm-feedback">
          {feedback}
          <button type="button" onClick={() => setFeedback('')} data-testid="dm-feedback-close">
            ×
          </button>
        </div>
      )}

      <div className="vv-dm-layout">
        <aside className="vv-friends-card vv-dm-sidebar">
          <div className="vv-dm-sidebar-heading">
            <h2>CONVERSAS</h2>
            <button
              type="button"
              className="vv-friends-btn vv-friends-btn-primary"
              onClick={() => void handleToggleNewChat()}
              data-testid="dm-new-chat-button"
            >
              {showNewChat ? 'FECHAR' : '＋ NOVA'}
            </button>
          </div>

          {showNewChat && (
            <div className="vv-dm-new-chat" data-testid="dm-new-chat-list">
              {friends === null ? (
                <div className="vv-dm-empty is-small">CARREGANDO AMIGOS...</div>
              ) : friends.length === 0 ? (
                <div className="vv-dm-empty is-small">
                  Adicione amigos na tela AMIGOS para conversar.
                </div>
              ) : (
                friends.map((item) => (
                  <button
                    type="button"
                    key={item.friendship_id}
                    className="vv-dm-friend-pick"
                    onClick={() =>
                      void openChatWithFriend(item.friend.user_id, item.friend.username)
                    }
                    data-testid={`dm-new-chat-friend-${item.friend.user_id}`}
                  >
                    <Avatar name={item.friend.username} />
                    <strong>{item.friend.username}</strong>
                  </button>
                ))
              )}
            </div>
          )}

          {loadingList ? (
            <div className="vv-dm-empty">CARREGANDO...</div>
          ) : conversations.length === 0 ? (
            <div className="vv-dm-empty" data-testid="dm-empty-list">
              <span>📭</span>
              <strong>NENHUMA CONVERSA</strong>
              <p>Toque em ＋ NOVA ou no botão MENSAGEM de um amigo.</p>
            </div>
          ) : (
            <ul className="vv-dm-list" data-testid="dm-conversation-list">
              {conversations.map((item) => {
                const isActive = active?.conversationId === item.id
                const preview = item.last_message
                  ? `${item.last_message.sender_id === userId ? 'Você: ' : ''}${item.last_message.body}`
                  : 'Conversa iniciada'

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={
                        isActive
                          ? 'vv-dm-conversation is-active'
                          : item.unread_count > 0
                            ? 'vv-dm-conversation is-unread'
                            : 'vv-dm-conversation'
                      }
                      onClick={() => void handleOpenExisting(item)}
                      data-testid={`dm-conversation-${item.id}`}
                    >
                      <span className="vv-presence-wrap">
                        <Avatar name={item.other_username} />
                        <PresenceDot
                          lastSeen={presence.lastSeen.get(item.other_user_id)}
                          now={presence.now}
                          testId={`dm-presence-dot-${item.other_user_id}`}
                        />
                      </span>
                      <div className="vv-dm-conversation-info">
                        <div className="vv-dm-conversation-top">
                          <strong>{item.other_username}</strong>
                          <small>
                            {formatListDate(item.last_message?.created_at ?? item.last_message_at)}
                          </small>
                        </div>
                        <div className="vv-dm-conversation-bottom">
                          <span className="vv-dm-preview">{preview}</span>
                          {item.unread_count > 0 && (
                            <span
                              className="vv-dm-unread"
                              data-testid={`dm-unread-${item.id}`}
                            >
                              {item.unread_count > 99 ? '99+' : item.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </aside>

        <section className="vv-friends-card vv-dm-chat" data-testid="dm-chat-panel">
          {!active ? (
            <div className="vv-dm-empty vv-dm-placeholder">
              <span>💬</span>
              <strong>SELECIONE UMA CONVERSA</strong>
              <p>Escolha um amigo na lista para começar a conversar.</p>
            </div>
          ) : (
            <>
              <header className="vv-dm-chat-header">
                <button
                  type="button"
                  className="vv-dm-back"
                  onClick={() => setActive(null)}
                  data-testid="dm-chat-back-button"
                  aria-label="Voltar para as conversas"
                >
                  ←
                </button>
                <span className="vv-presence-wrap">
                  <Avatar name={active.otherUsername} />
                  <PresenceDot
                    lastSeen={presence.lastSeen.get(active.otherUserId)}
                    now={presence.now}
                  />
                </span>
                <div className="vv-dm-chat-title">
                  <strong data-testid="dm-chat-username">{active.otherUsername}</strong>
                  <PresenceLabel
                    lastSeen={presence.lastSeen.get(active.otherUserId)}
                    now={presence.now}
                    activity={presence.activity.get(active.otherUserId)}
                    testId="dm-chat-presence"
                  />
                </div>
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-ghost vv-dm-invite-button"
                  onClick={() => setShowInvite(true)}
                  data-testid="dm-chat-invite-button"
                >
                  CONVIDAR PARA SALA
                </button>
              </header>

              <div className="vv-dm-messages" data-testid="dm-messages">
                {renderMessages()}
                <div ref={messagesEndRef} />
              </div>

              <form className="vv-dm-composer" onSubmit={handleSend}>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={handleComposerKey}
                  placeholder={`Mensagem para ${active.otherUsername}...`}
                  maxLength={DM_MAX_LENGTH}
                  rows={1}
                  aria-label="Mensagem"
                  data-testid="dm-message-input"
                />
                <button
                  type="submit"
                  className="vv-friends-btn vv-friends-btn-primary"
                  disabled={sending || !text.trim()}
                  data-testid="dm-send-button"
                >
                  {sending ? '...' : 'ENVIAR'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {showInvite && active && (
        <InviteFriendDialog
          friendId={active.otherUserId}
          friendName={active.otherUsername}
          onClose={() => setShowInvite(false)}
        />
      )}
    </section>
  )
}

export default MessagesPage
