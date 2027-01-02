// VINNI VOICE — indicador de presença (bolinha verde/cinza + texto)
import { formatLastSeen, isOnline, type FriendRoomActivity } from './presenceApi'

type PresenceDotProps = {
  lastSeen: string | null | undefined
  now: number
  testId?: string
}

export function PresenceDot({ lastSeen, now, testId }: PresenceDotProps) {
  const online = isOnline(lastSeen, now)

  return (
    <span
      className={online ? 'vv-presence-dot is-online' : 'vv-presence-dot'}
      title={online ? 'Online' : formatLastSeen(lastSeen, now)}
      aria-label={online ? 'Online' : 'Offline'}
      data-testid={testId}
    />
  )
}

type PresenceLabelProps = PresenceDotProps & {
  activity?: FriendRoomActivity | null
}

export function PresenceLabel({ lastSeen, now, activity, testId }: PresenceLabelProps) {
  const online = isOnline(lastSeen, now)

  return (
    <span className="vv-presence-label" data-testid={testId}>
      <span className={online ? 'vv-presence-text is-online' : 'vv-presence-text'}>
        {online ? 'ONLINE' : formatLastSeen(lastSeen, now)}
      </span>
      {activity && (
        <span className="vv-presence-activity" title={`Em: ${activity.roomName}`}>
          🎧 EM: {activity.roomName}
        </span>
      )}
    </span>
  )
}
