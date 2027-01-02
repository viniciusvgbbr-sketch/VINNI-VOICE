// VINNI VOICE — tela AMIGOS (etapa 1: pesquisa, solicitações e lista de amigos)
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  cancelFriendRequest,
  loadFriends,
  loadIncomingRequests,
  loadOutgoingRequests,
  removeFriend,
  respondFriendRequest,
  searchUsers,
  sendFriendRequest,
  subscribeToFriendChanges,
  type FriendItem,
  type FriendProfile,
  type FriendRequestItem,
} from './friendsApi'
import { useFriendsPresence } from '../presence/useFriendsPresence'
import { isOnline } from '../presence/presenceApi'
import { PresenceDot, PresenceLabel } from '../presence/PresenceIndicator'
import InviteFriendDialog from '../invites/InviteFriendDialog'
import { inviteMinutesLeft, type RoomInvite } from '../invites/invitesApi'

type FriendsTab = 'friends' | 'incoming' | 'outgoing' | 'invites'

type FriendsPageProps = {
  userId: string
  // Etapa 2: abre a conversa privada com o amigo (opcional).
  onOpenChat?: (friendId: string) => void
  // Etapa 3: convites para salas recebidos (opcional).
  compactSidebar?: boolean
  roomInvites?: {
    invites: RoomInvite[]
    busyId: string | null
    now: number
    onRespond: (invite: RoomInvite, accept: boolean) => void
  }
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('pt-BR')
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="vv-friends-avatar" aria-hidden="true">
      {(name.trim()[0] || 'V').toUpperCase()}
    </span>
  )
}

function FriendsPage({ userId, onOpenChat, roomInvites, compactSidebar = false }: FriendsPageProps) {
  const [tab, setTab] = useState<FriendsTab>('friends')
  const [friends, setFriends] = useState<FriendItem[]>([])
  const [incoming, setIncoming] = useState<FriendRequestItem[]>([])
  const [outgoing, setOutgoing] = useState<FriendRequestItem[]>([])
  const [loadingLists, setLoadingLists] = useState(true)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FriendProfile[] | null>(null)
  const [searching, setSearching] = useState(false)

  const [busyId, setBusyId] = useState<string | null>(null)
  // Etapa 3: presença/atividade dos amigos e convite para sala
  const [inviteTarget, setInviteTarget] = useState<FriendProfile | null>(null)
  const presence = useFriendsPresence(
    userId,
    friends.map((item) => item.friend.user_id)
  )
  const [feedback, setFeedback] = useState('')

  const refreshLists = useCallback(async () => {
    try {
      const [friendList, incomingList, outgoingList] = await Promise.all([
        loadFriends(userId),
        loadIncomingRequests(userId),
        loadOutgoingRequests(userId),
      ])

      setFriends(friendList)
      setIncoming(incomingList)
      setOutgoing(outgoingList)
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível carregar seus amigos.'))
    } finally {
      setLoadingLists(false)
    }
  }, [userId])

  useEffect(() => {
    void refreshLists()

    return subscribeToFriendChanges(`vv-friends-page-${userId}`, () => {
      void refreshLists()
    })
  }, [userId, refreshLists])

  async function runAction(id: string, action: () => Promise<void>, success: string) {
    setBusyId(id)
    setFeedback('')

    try {
      await action()
      setFeedback(success)
      await refreshLists()
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível concluir a operação.'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFeedback('')

    const term = query.trim()

    if (term.length < 2) {
      setFeedback('Digite pelo menos 2 caracteres para pesquisar.')
      return
    }

    setSearching(true)

    try {
      const found = await searchUsers(term)
      setResults(found.filter((profile) => profile.user_id !== userId))
    } catch (error) {
      setResults(null)
      setFeedback(errorMessage(error, 'Não foi possível pesquisar usuários.'))
    } finally {
      setSearching(false)
    }
  }

  function handleRemove(friend: FriendProfile) {
    const confirmed = window.confirm(
      `Tem certeza que deseja remover ${friend.username} dos seus amigos?`
    )

    if (!confirmed) return

    void runAction(
      friend.user_id,
      () => removeFriend(friend.user_id),
      `${friend.username} foi removido dos seus amigos.`
    )
  }

  function renderSearchAction(profile: FriendProfile) {
    const isFriend = friends.some((item) => item.friend.user_id === profile.user_id)
    const received = incoming.find((item) => item.other.user_id === profile.user_id)
    const sent = outgoing.find((item) => item.other.user_id === profile.user_id)
    const busy = busyId !== null

    if (isFriend) {
      return (
        <span className="vv-friends-tag" data-testid={`friends-search-status-${profile.user_id}`}>
          ✓ AMIGO
        </span>
      )
    }

    if (received) {
      return (
        <button
          type="button"
          className="vv-friends-btn vv-friends-btn-primary"
          disabled={busy}
          data-testid={`friends-search-accept-${profile.user_id}`}
          onClick={() =>
            void runAction(
              received.id,
              () => respondFriendRequest(received.id, true),
              `Agora você e ${profile.username} são amigos!`
            )
          }
        >
          ACEITAR
        </button>
      )
    }

    if (sent) {
      return (
        <span className="vv-friends-tag" data-testid={`friends-search-status-${profile.user_id}`}>
          PEDIDO ENVIADO
        </span>
      )
    }

    return (
      <button
        type="button"
        className="vv-friends-btn vv-friends-btn-primary"
        disabled={busy}
        data-testid={`friends-search-add-${profile.user_id}`}
        onClick={() =>
          void runAction(
            profile.user_id,
            () => sendFriendRequest(profile.user_id),
            `Solicitação enviada para ${profile.username}.`
          )
        }
      >
        {busyId === profile.user_id ? 'ENVIANDO...' : '＋ ADICIONAR'}
      </button>
    )
  }

  function renderEmpty(icon: string, title: string, text: string) {
    return (
      <div className="vv-friends-empty" data-testid="friends-empty-state">
        <span>{icon}</span>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
    )
  }

  function renderList() {
    if (loadingLists) {
      return <div className="vv-friends-empty">CARREGANDO...</div>
    }

    if (tab === 'friends') {
      if (friends.length === 0) {
        return renderEmpty(
          '🎧',
          'NENHUM AMIGO AINDA',
          'Pesquise pelo username e envie sua primeira solicitação.'
        )
      }

      return (
        <ul className="vv-friends-list" data-testid="friends-list">
          {friends.map((item) => (
            <li className="vv-friends-row" key={item.friendship_id} data-testid="friends-list-item">
              <span className="vv-presence-wrap">
                <Avatar name={item.friend.username} />
                <PresenceDot
                  lastSeen={presence.lastSeen.get(item.friend.user_id)}
                  now={presence.now}
                  testId={`friends-presence-dot-${item.friend.user_id}`}
                />
              </span>
              <div className="vv-friends-row-info" title={`Amigos desde ${formatDate(item.created_at)}`}>
                <strong>{item.friend.username}</strong>
                <PresenceLabel
                  lastSeen={presence.lastSeen.get(item.friend.user_id)}
                  now={presence.now}
                  activity={presence.activity.get(item.friend.user_id)}
                  testId={`friends-presence-${item.friend.user_id}`}
                />
              </div>
              <div className="vv-friends-row-actions">
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-ghost"
                  disabled={busyId !== null}
                  data-testid={`friends-invite-${item.friend.user_id}`}
                  onClick={() => setInviteTarget(item.friend)}
                >
                  CONVIDAR
                </button>
                {onOpenChat && (
                  <button
                    type="button"
                    className="vv-friends-btn vv-friends-btn-primary"
                    disabled={busyId !== null}
                    data-testid={`friends-message-${item.friend.user_id}`}
                    onClick={() => onOpenChat(item.friend.user_id)}
                  >
                    MENSAGEM
                  </button>
                )}
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-danger"
                  disabled={busyId !== null}
                  data-testid={`friends-remove-${item.friend.user_id}`}
                  onClick={() => handleRemove(item.friend)}
                >
                  {busyId === item.friend.user_id ? 'REMOVENDO...' : 'REMOVER'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )
    }

    if (tab === 'invites' && roomInvites) {
      if (roomInvites.invites.length === 0) {
        return renderEmpty('🎧', 'NENHUM CONVITE PARA SALA', 'Quando um amigo te convidar, aparecerá aqui.')
      }

      return (
        <ul className="vv-friends-list" data-testid="friends-invites-list">
          {roomInvites.invites.map((invite) => (
            <li className="vv-friends-row" key={invite.id} data-testid="friends-invite-item">
              <span className="vv-invite-icon" aria-hidden="true">🎧</span>
              <div className="vv-friends-row-info">
                <strong>{invite.room_name}</strong>
                <small>
                  DE {invite.sender_username.toUpperCase()} ·{' '}
                  <span className="vv-invite-expiry">
                    EXPIRA EM {inviteMinutesLeft(invite, roomInvites.now)} MIN
                  </span>
                </small>
              </div>
              <div className="vv-friends-row-actions">
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-primary"
                  disabled={roomInvites.busyId !== null}
                  data-testid={`friends-invite-accept-${invite.id}`}
                  onClick={() => roomInvites.onRespond(invite, true)}
                >
                  {roomInvites.busyId === invite.id ? 'ENTRANDO...' : 'ACEITAR'}
                </button>
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-ghost"
                  disabled={roomInvites.busyId !== null}
                  data-testid={`friends-invite-reject-${invite.id}`}
                  onClick={() => roomInvites.onRespond(invite, false)}
                >
                  RECUSAR
                </button>
              </div>
            </li>
          ))}
        </ul>
      )
    }

    if (tab === 'incoming') {
      if (incoming.length === 0) {
        return renderEmpty('📭', 'NENHUMA SOLICITAÇÃO RECEBIDA', 'Quando alguém te adicionar, aparecerá aqui.')
      }

      return (
        <ul className="vv-friends-list" data-testid="friends-incoming-list">
          {incoming.map((request) => (
            <li className="vv-friends-row" key={request.id} data-testid="friends-incoming-item">
              <Avatar name={request.other.username} />
              <div className="vv-friends-row-info">
                <strong>{request.other.username}</strong>
                <small>ENVIADA EM {formatDate(request.created_at)}</small>
              </div>
              <div className="vv-friends-row-actions">
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-primary"
                  disabled={busyId !== null}
                  data-testid={`friends-accept-${request.id}`}
                  onClick={() =>
                    void runAction(
                      request.id,
                      () => respondFriendRequest(request.id, true),
                      `Agora você e ${request.other.username} são amigos!`
                    )
                  }
                >
                  ACEITAR
                </button>
                <button
                  type="button"
                  className="vv-friends-btn vv-friends-btn-ghost"
                  disabled={busyId !== null}
                  data-testid={`friends-reject-${request.id}`}
                  onClick={() =>
                    void runAction(
                      request.id,
                      () => respondFriendRequest(request.id, false),
                      `Solicitação de ${request.other.username} recusada.`
                    )
                  }
                >
                  RECUSAR
                </button>
              </div>
            </li>
          ))}
        </ul>
      )
    }

    if (outgoing.length === 0) {
      return renderEmpty('📨', 'NENHUMA SOLICITAÇÃO ENVIADA', 'Use a pesquisa para encontrar jogadores.')
    }

    return (
      <ul className="vv-friends-list" data-testid="friends-outgoing-list">
        {outgoing.map((request) => (
          <li className="vv-friends-row" key={request.id} data-testid="friends-outgoing-item">
            <Avatar name={request.other.username} />
            <div className="vv-friends-row-info">
              <strong>{request.other.username}</strong>
              <small>AGUARDANDO RESPOSTA · {formatDate(request.created_at)}</small>
            </div>
            <div className="vv-friends-row-actions">
              <button
                type="button"
                className="vv-friends-btn vv-friends-btn-ghost"
                disabled={busyId !== null}
                data-testid={`friends-cancel-${request.id}`}
                onClick={() =>
                  void runAction(
                    request.id,
                    () => cancelFriendRequest(request.id, userId),
                    `Solicitação para ${request.other.username} cancelada.`
                  )
                }
              >
                {busyId === request.id ? 'CANCELANDO...' : 'CANCELAR'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    )
  }

  if (compactSidebar) {
    const onlineFriends = friends.filter((item) =>
      isOnline(presence.lastSeen.get(item.friend.user_id), presence.now)
    )

    return (
      <aside className="vv-online-sidebar" aria-label="Amigos online" data-testid="room-online-friends">
        <div className="vv-online-sidebar-heading">
          <strong>AMIGOS ONLINE</strong>
          <span>{onlineFriends.length}</span>
        </div>
        {loadingLists ? (
          <p className="vv-online-sidebar-empty">CARREGANDO...</p>
        ) : onlineFriends.length === 0 ? (
          <p className="vv-online-sidebar-empty">NENHUM AMIGO ONLINE</p>
        ) : (
          <ul className="vv-online-sidebar-list">
            {onlineFriends.map((item) => (
              <li key={item.friendship_id} className="vv-online-sidebar-item">
                <span className="vv-presence-wrap">
                  <Avatar name={item.friend.username} />
                  <PresenceDot lastSeen={presence.lastSeen.get(item.friend.user_id)} now={presence.now} />
                </span>
                <button
                  type="button"
                  className="vv-online-sidebar-name"
                  title={`Abrir conversa com ${item.friend.username}`}
                  onClick={() => onOpenChat?.(item.friend.user_id)}
                >
                  {item.friend.username}
                </button>
                <button
                  type="button"
                  className="vv-online-sidebar-invite"
                  title={`Convidar ${item.friend.username} para a sala`}
                  onClick={() => setInviteTarget(item.friend)}
                >＋</button>
              </li>
            ))}
          </ul>
        )}
        {feedback && <p className="vv-online-sidebar-feedback" role="status">{feedback}</p>}
        {inviteTarget && (
          <InviteFriendDialog
            friendId={inviteTarget.user_id}
            friendName={inviteTarget.username}
            onClose={() => setInviteTarget(null)}
          />
        )}
      </aside>
    )
  }

  const tabs: { id: FriendsTab; label: string; count: number }[] = [
    { id: 'friends', label: 'AMIGOS', count: friends.length },
    { id: 'incoming', label: 'RECEBIDAS', count: incoming.length },
    { id: 'outgoing', label: 'ENVIADAS', count: outgoing.length },
    ...(roomInvites
      ? [{ id: 'invites' as const, label: 'CONVITES', count: roomInvites.invites.length }]
      : []),
  ]

  return (
    <section className="settings-page vv-friends-page" data-testid="friends-page">
      <div className="dashboard-heading">
        <div>
          <div className="hero-tag">SUA REDE DE JOGADORES</div>
          <h1>AMIGOS</h1>
          <p>Encontre jogadores pelo username e monte sua equipe.</p>
        </div>
      </div>

      {feedback && (
        <div className="dashboard-message" role="status" data-testid="friends-feedback">
          {feedback}
          <button type="button" onClick={() => setFeedback('')} data-testid="friends-feedback-close">
            ×
          </button>
        </div>
      )}

      <div className="vv-friends-layout">
        <section className="vv-friends-card">
          <h2>PESQUISAR JOGADORES</h2>
          <p>Digite o username de quem você quer adicionar.</p>

          <form className="vv-friends-search" onSubmit={handleSearch}>
            <input
              type="text"
              placeholder="Ex.: vinni"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={40}
              aria-label="Username"
              data-testid="friends-search-input"
            />
            <button
              type="submit"
              className="vv-friends-btn vv-friends-btn-primary"
              disabled={searching}
              data-testid="friends-search-button"
            >
              {searching ? 'BUSCANDO...' : 'PESQUISAR'}
            </button>
          </form>

          {results !== null && (
            results.length === 0 ? (
              renderEmpty('🔍', 'NENHUM JOGADOR ENCONTRADO', 'Confira o username e tente novamente.')
            ) : (
              <ul className="vv-friends-list" data-testid="friends-search-results">
                {results.map((profile) => (
                  <li className="vv-friends-row" key={profile.user_id} data-testid="friends-search-result">
                    <Avatar name={profile.username} />
                    <div className="vv-friends-row-info">
                      <strong>{profile.username}</strong>
                    </div>
                    <div className="vv-friends-row-actions">{renderSearchAction(profile)}</div>
                  </li>
                ))}
              </ul>
            )
          )}
        </section>

        <section className="vv-friends-card">
          <div className="vv-friends-card-heading">
            <div className="vv-friends-tabs" role="tablist">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={tab === item.id ? 'vv-friends-tab is-active' : 'vv-friends-tab'}
                  data-testid={`friends-tab-${item.id}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                  <span className={(item.id === 'incoming' || item.id === 'invites') && item.count > 0 ? 'vv-friends-tab-count is-alert' : 'vv-friends-tab-count'}>
                    {item.count}
                  </span>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="refresh-button"
              onClick={() => void refreshLists()}
              data-testid="friends-refresh-button"
            >
              ↻ ATUALIZAR
            </button>
          </div>

          {renderList()}
        </section>
      </div>

      {inviteTarget && (
        <InviteFriendDialog
          friendId={inviteTarget.user_id}
          friendName={inviteTarget.username}
          onClose={() => setInviteTarget(null)}
        />
      )}
    </section>
  )
}

export default FriendsPage
