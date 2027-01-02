// VINNI VOICE — aviso de convite recebido / resultado da resposta (etapa 3)
import { inviteMinutesLeft, type RoomInvite } from './invitesApi'

type InviteToastViewProps = {
  invite: RoomInvite | null
  feedback: string
  busy: boolean
  now: number
  onAccept: (invite: RoomInvite) => void
  onReject: (invite: RoomInvite) => void
  onClose: () => void
  onCloseFeedback: () => void
}

function InviteToastView({
  invite,
  feedback,
  busy,
  now,
  onAccept,
  onReject,
  onClose,
  onCloseFeedback,
}: InviteToastViewProps) {
  if (!invite && !feedback) return null

  if (!invite) {
    return (
      <div className="vv-invite-toast is-feedback" role="status" data-testid="invite-feedback">
        <span>{feedback}</span>
        <button
          type="button"
          className="vv-dm-toast-close"
          onClick={onCloseFeedback}
          aria-label="Fechar"
          data-testid="invite-feedback-close"
        >
          ×
        </button>
      </div>
    )
  }

  return (
    <div className="vv-invite-toast" role="alertdialog" aria-live="assertive" data-testid="invite-toast">
      <div className="vv-invite-toast-heading">
        <span className="vv-invite-icon" aria-hidden="true">🎧</span>
        <div className="vv-invite-toast-text">
          <small>CONVITE PARA SALA</small>
          <strong data-testid="invite-toast-room">{invite.room_name}</strong>
          <span>
            {invite.sender_username} te convidou · expira em {inviteMinutesLeft(invite, now)} min
          </span>
        </div>
        <button
          type="button"
          className="vv-dm-toast-close"
          onClick={onClose}
          aria-label="Fechar aviso"
          data-testid="invite-toast-close"
        >
          ×
        </button>
      </div>

      {feedback && <p className="vv-invite-toast-feedback">{feedback}</p>}

      <div className="vv-invite-toast-actions">
        <button
          type="button"
          className="vv-friends-btn vv-friends-btn-primary"
          disabled={busy}
          onClick={() => onAccept(invite)}
          data-testid="invite-toast-accept"
        >
          {busy ? 'ENTRANDO...' : 'ACEITAR E ENTRAR'}
        </button>
        <button
          type="button"
          className="vv-friends-btn vv-friends-btn-ghost"
          disabled={busy}
          onClick={() => onReject(invite)}
          data-testid="invite-toast-reject"
        >
          RECUSAR
        </button>
      </div>
    </div>
  )
}

export default InviteToastView
