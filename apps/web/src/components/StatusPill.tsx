import React, { useState, useEffect } from 'react';
import type { TransportStatus } from '../net/TransportAdapter';
import { gameEvents } from '../engine/events';

export interface StatusPillProps {
  status?: TransportStatus;
}

const STATUS_LABELS: Record<TransportStatus, string> = {
  connected: 'Connected',
  connecting: 'Connecting...',
  reconnecting: 'Reconnecting...',
  disconnected: 'Disconnected',
  room_full: 'Room Full',
};

const STATUS_COLORS: Record<TransportStatus, string> = {
  connected: 'var(--hud-focus)',
  connecting: 'var(--hud-accent)',
  reconnecting: 'var(--hud-accent)',
  disconnected: 'var(--hud-danger)',
  room_full: 'var(--hud-danger)',
};

export const StatusPill: React.FC<StatusPillProps> = ({ status: propStatus }) => {
  const [status, setStatus] = useState<TransportStatus>(() => propStatus ?? 'connected');

  useEffect(() => {
    if (propStatus !== undefined) {
      setStatus(propStatus);
      return;
    }

    const unsub = gameEvents.on('connectionStatusChanged', ({ status: s }) => {
      setStatus(s);
    });
    return unsub;
  }, [propStatus]);

  const color = STATUS_COLORS[status] || STATUS_COLORS.connected;
  const label = STATUS_LABELS[status] || status;
  // When all is well a dot is enough; trouble is spelled out
  const quiet = status === 'connected';

  return (
    <div
      className={`${quiet ? '' : 'hud-panel '}hud-status-pill status-${status}`}
      aria-label={`Connection Status: ${label}`}
      title={label}
    >
      <span className="hud-status-dot" style={{ backgroundColor: color }} />
      <span className={quiet ? 'sr-only' : undefined}>{label}</span>
    </div>
  );
};

export default StatusPill;
