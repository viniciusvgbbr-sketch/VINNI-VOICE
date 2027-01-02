// VINNI VOICE — aviso visual de nova mensagem privada (etapa 2)
import type { DmToast } from './useDmNotifications'

type DmToastViewProps = {
  toast: DmToast | null
  onOpen: (toast: DmToast) => void
  onClose: () => void
}

function DmToastView({ toast, onOpen, onClose }: DmToastViewProps) {
  if (!toast) return null

  return (
    <div className="vv-dm-toast" role="status" aria-live="polite" data-testid="dm-toast">
      <button
        type="button"
        className="vv-dm-toast-open"
        onClick={() => onOpen(toast)}
        data-testid="dm-toast-open"
      >
        <span className="vv-friends-avatar" aria-hidden="true">
          {(toast.senderName.trim()[0] || 'V').toUpperCase()}
        </span>
        <span className="vv-dm-toast-text">
          <small>NOVA MENSAGEM</small>
          <strong>{toast.senderName}</strong>
          <span>{toast.body}</span>
        </span>
      </button>
      <button
        type="button"
        className="vv-dm-toast-close"
        onClick={onClose}
        aria-label="Fechar aviso"
        data-testid="dm-toast-close"
      >
        ×
      </button>
    </div>
  )
}

export default DmToastView
