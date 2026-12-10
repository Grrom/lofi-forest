import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { generateRoomCode } from '../net/roomCode';
import { TrysteroTransport } from '../net/TrysteroTransport';
import { LocalTransport } from '../net/LocalTransport';
import { gameEngine } from '../engine/game';
import { gameEvents } from '../engine/events';
import type { TransportAdapter } from '../net/TransportAdapter';

export interface RoomControlsProps {
  onTransportChange?: (transport: TransportAdapter) => void;
}

export function RoomControls({ onTransportChange }: RoomControlsProps) {
  const [currentRoom, setCurrentRoom] = useState<string | null>(null);
  const [isLockedRoom, setIsLockedRoom] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [pendingJoinRoom, setPendingJoinRoom] = useState<string | null>(null);

  const [createPassword, setCreatePassword] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [roomWarning, setRoomWarning] = useState<string | null>(null);
  const [isRoomFull, setIsRoomFull] = useState(false);

  const lockedTimeoutRef = useRef<any>(null);
  const hasPeersRef = useRef(false);

  // Initialize from URL search params on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const lockedParam = params.get('locked');

    if (roomParam) {
      if (lockedParam === '1') {
        // Locked room requires password prompt before connecting
        setPendingJoinRoom(roomParam);
        setShowPasswordPrompt(true);
      } else {
        // Open room connects directly
        setCurrentRoom(roomParam);
        setIsLockedRoom(false);
      }
    }
  }, []);

  // Monitor peers in locked rooms for the 10-second warning
  useEffect(() => {
    if (!currentRoom || !isLockedRoom) {
      if (lockedTimeoutRef.current) {
        clearTimeout(lockedTimeoutRef.current);
        lockedTimeoutRef.current = null;
      }
      setRoomWarning(null);
      return;
    }

    hasPeersRef.current = false;
    setRoomWarning(null);

    // In a locked room with no peers after 10 s, show "Nobody here yet, or the password is wrong"
    lockedTimeoutRef.current = setTimeout(() => {
      if (!hasPeersRef.current) {
        setRoomWarning('Nobody here yet, or the password is wrong');
      }
    }, 10000);

    const unsub = gameEvents.on('playersChanged', ({ players }) => {
      if (players && players.size > 0) {
        hasPeersRef.current = true;
        setRoomWarning(null);
        if (lockedTimeoutRef.current) {
          clearTimeout(lockedTimeoutRef.current);
          lockedTimeoutRef.current = null;
        }
      }
    });

    return () => {
      unsub();
      if (lockedTimeoutRef.current) {
        clearTimeout(lockedTimeoutRef.current);
        lockedTimeoutRef.current = null;
      }
    };
  }, [currentRoom, isLockedRoom]);

  // Monitor connection status changes for room_full
  useEffect(() => {
    const unsub = gameEvents.on('connectionStatusChanged', ({ status }) => {
      if (status === 'room_full') {
        if (currentRoom) {
          setIsRoomFull(true);
        }
      } else if (status === 'connected') {
        setIsRoomFull(false);
      }
    });

    return () => {
      unsub();
    };
  }, [currentRoom]);

  const handleCreateRoom = async () => {
    const code = generateRoomCode();
    const pwd = createPassword.trim();

    // Sets the URL via history.replaceState to ?room=<code>, plus &locked=1 when a password is set
    const url = pwd ? `?room=${code}&locked=1` : `?room=${code}`;
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', url);
    }

    const transport = new TrysteroTransport(code, {
      ...(pwd ? { password: pwd } : {}),
      isHost: true,
    });
    if (onTransportChange) {
      onTransportChange(transport);
    } else if (gameEngine?.setTransport) {
      await gameEngine.setTransport(transport);
    } else {
      await transport.connect();
    }

    setCurrentRoom(code);
    setIsLockedRoom(Boolean(pwd));
    setIsRoomFull(false);
    setShowCreateDialog(false);
    setCreatePassword('');
  };

  const handleJoinLockedRoom = async () => {
    if (!pendingJoinRoom) return;
    const pwd = joinPassword.trim();
    const code = pendingJoinRoom;

    const transport = new TrysteroTransport(code, {
      ...(pwd ? { password: pwd } : {}),
      isHost: false,
    });
    if (onTransportChange) {
      onTransportChange(transport);
    } else if (gameEngine?.setTransport) {
      await gameEngine.setTransport(transport);
    } else {
      await transport.connect();
    }

    setCurrentRoom(code);
    setIsLockedRoom(true);
    setIsRoomFull(false);
    setShowPasswordPrompt(false);
    setJoinPassword('');
    setPendingJoinRoom(null);
  };

  const handleCancelJoinLockedRoom = () => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }
    setShowPasswordPrompt(false);
    setPendingJoinRoom(null);
    setJoinPassword('');
  };

  const handleLeaveRoom = async () => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', window.location.pathname);
    }

    const solo = new LocalTransport();
    if (onTransportChange) {
      onTransportChange(solo);
    } else if (gameEngine?.setTransport) {
      await gameEngine.setTransport(solo);
    } else {
      solo.connect();
    }

    setCurrentRoom(null);
    setIsLockedRoom(false);
    setIsRoomFull(false);
    setRoomWarning(null);
    if (lockedTimeoutRef.current) {
      clearTimeout(lockedTimeoutRef.current);
      lockedTimeoutRef.current = null;
    }
  };

  const handleCopyLink = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    let success = false;

    if (navigator?.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        success = true;
      } catch (err) {
        console.warn('[RoomControls] navigator.clipboard.writeText failed:', err);
      }
    }

    if (!success && typeof document !== 'undefined') {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = url;
        textArea.style.position = 'fixed';
        textArea.style.top = '0';
        textArea.style.left = '0';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        success = document.execCommand('copy');
        document.body.removeChild(textArea);
      } catch (err) {
        console.warn('[RoomControls] document.execCommand fallback failed:', err);
      }
    }

    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      window.prompt('Copy room link:', url);
    }
  };

  return (
    <>
      <div className="hud-room-controls hud-wrap">
        {!currentRoom ? (
          <button
            type="button"
            className="hud-btn hud-create-room-btn"
            onClick={() => setShowCreateDialog(true)}
            aria-label="Create Room"
          >
            Create Room
          </button>
        ) : (
          <div className="hud-wrap">
            <span className="hud-room-code">
              Room: {currentRoom} {isLockedRoom && '🔒'}
            </span>
            {!isRoomFull && (
              <button
                type="button"
                className="hud-btn hud-copy-link-btn"
                onClick={handleCopyLink}
                aria-label="Copy link"
              >
                {copied ? 'Copied!' : 'Copy link'}
              </button>
            )}
            <button
              type="button"
              className="hud-btn danger hud-leave-room-btn"
              onClick={handleLeaveRoom}
              aria-label="Leave room"
            >
              Leave room
            </button>
          </div>
        )}
      </div>

      {createPortal(
        <>
      {/* Alert banner when room is full */}
      {isRoomFull && currentRoom && (
        <div
          role="alert"
          className="hud-room-full-alert"
        >
          This room is full (max 10)
        </div>
      )}

      {/* Warning banner for locked room without peers */}
      {roomWarning && (
        <div
          role="alert"
          className="hud-room-warning"
        >
          {roomWarning}
        </div>
      )}

      {/* Create Room Dialog */}
      {showCreateDialog && (
        <div
          className="create-room-modal"
          role="dialog"
          aria-label="Create Room"
        >
          <div className="hud-title">
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>
              Create P2P Room
            </h2>
            <button
              type="button"
              className="hud-btn"
              onClick={() => setShowCreateDialog(false)}
              aria-label="Close dialog"
            >
              ✕
            </button>
          </div>

          <div>
            <label
              htmlFor="create-room-password"
            >
              Password (optional)
            </label>
            <input
              id="create-room-password"
              className="hud-input"
              type="password"
              value={createPassword}
              onChange={(e) => setCreatePassword(e.target.value)}
              aria-label="Room password"
              placeholder="Optional password"
            />
          </div>

          <div className="hud-row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button
              type="button"
              className="hud-btn"
              onClick={() => setShowCreateDialog(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={handleCreateRoom}
              aria-label="Confirm create room"
            >
              Create
            </button>
          </div>
        </div>
      )}

      {/* Password Prompt Dialog for Locked Room */}
      {showPasswordPrompt && (
        <div
          className="password-prompt-modal"
          role="dialog"
          aria-label="Password Required"
        >
          <div className="hud-title">
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>
              Locked Room
            </h2>
            <button
              type="button"
              className="hud-btn"
              onClick={handleCancelJoinLockedRoom}
              aria-label="Close dialog"
            >
              ✕
            </button>
          </div>

          <p>
            This room requires a password to enter.
          </p>

          <div>
            <label
              htmlFor="join-room-password"
            >
              Password
            </label>
            <input
              id="join-room-password"
              className="hud-input"
              type="password"
              value={joinPassword}
              onChange={(e) => setJoinPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  handleJoinLockedRoom();
                }
              }}
              aria-label="Password"
              placeholder="Enter password"
              autoFocus
            />
          </div>

          <div className="hud-row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button
              type="button"
              className="hud-btn"
              onClick={handleCancelJoinLockedRoom}
              aria-label="Cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={handleJoinLockedRoom}
              aria-label="Join Room"
            >
              Join
            </button>
          </div>
        </div>
      )}
        </>,
        document.body
      )}
    </>
  );
}

export default RoomControls;
