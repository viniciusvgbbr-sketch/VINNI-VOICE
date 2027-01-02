// VINNI VOICE — escolher a sala e convidar um amigo (etapa 3)
import { useEffect, useState } from 'react'
import { loadMyRooms, sendRoomInvite, type MyRoom } from './invitesApi'

type InviteFriendDialogProps = {
  friendId: string
  friendName: string
  onClose: () => void
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function InviteFriendDialog({ friendId, friendName, onClose }: InviteFriendDialogProps) {
  const [rooms, setRooms] = useState<MyRoom[] | null>(null)
  const [sendingRoomId, setSendingRoomId] = useState<string | null>(null)
  const [sentRoomIds, setSentRoomIds] = useState<string[]>([])
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    let cancelled = false

    loadMyRooms()
      .then((list) => {
        if (!cancelled) setRooms(list)
      })
      .catch((error) => {
        if (!cancelled) {
          setRooms([])
          setFeedback(errorMessage(error, 'Não foi possível carregar suas salas.'))
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  async function handleInvite(room: MyRoom) {
    setSendingRoomId(room.id)
    setFeedback('')

    try {
      await sendRoomInvite(room.id, friendId)
      setSentRoomIds((list) => [...list, room.id])
      setFeedback(`Convite para "${room.name}" enviado a ${friendName}. Vale por 10 minutos.`)
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível enviar o convite.'))
    } finally {
      setSendingRoomId(null)
    }
  }

  return (
    <div
      className="vv-invite-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vv-invite-dialog-title"
      onClick={onClose}
      data-testid="invite-dialog"
    >
      <section className="vv-invite-dialog" onClick={(event) => event.stopPropagation()}>
        <header className="vv-invite-dialog-header">
          <div>
            <small>CONVIDAR PARA SALA</small>
            <h2 id="vv-invite-dialog-title">{friendName}</h2>
          </div>
          <button
            type="button"
            className="vv-dm-toast-close"
            onClick={onClose}
            aria-label="Fechar"
            data-testid="invite-dialog-close"
          >
            ×
          </button>
        </header>

        <p className="vv-invite-dialog-hint">Escolha uma das suas salas:</p>

        {feedback && (
          <p className="vv-invite-dialog-feedback" role="status" data-testid="invite-dialog-feedback">
            {feedback}
          </p>
        )}

        {rooms === null ? (
          <div className="vv-dm-empty is-small">CARREGANDO SALAS...</div>
        ) : rooms.length === 0 ? (
          <div className="vv-dm-empty is-small" data-testid="invite-dialog-empty">
            Você ainda não tem salas. Crie uma no painel principal.
          </div>
        ) : (
          <ul className="vv-invite-room-list" data-testid="invite-dialog-rooms">
            {rooms.map((room) => {
              const sent = sentRoomIds.includes(room.id)
              return (
                <li key={room.id} className="vv-invite-room">
                  <span className="room-symbol">V</span>
                  <div className="vv-invite-room-info">
                    <strong>{room.name}</strong>
                    <small>ATÉ {room.max_participants} PARTICIPANTES</small>
                  </div>
                  <button
                    type="button"
                    className={sent ? 'vv-friends-btn vv-friends-btn-ghost' : 'vv-friends-btn vv-friends-btn-primary'}
                    disabled={sent || sendingRoomId !== null}
                    onClick={() => void handleInvite(room)}
                    data-testid={`invite-dialog-send-${room.id}`}
                  >
                    {sent ? '✓ ENVIADO' : sendingRoomId === room.id ? 'ENVIANDO...' : 'CONVIDAR'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

export default InviteFriendDialog
