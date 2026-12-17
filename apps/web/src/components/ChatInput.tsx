import React, { useEffect, useRef, useState } from 'react';
import { MAX_CHAT_LEN, sanitizeChat } from '@lofi/shared';
import { gameEngine } from '../engine/game';
import { gameEvents } from '../engine/events';

/** Say something from the UI. Returns false if it was empty or too soon after the last one. */
export function sendLocalChat(raw: string, now: number = Date.now()): boolean {
  if (gameEngine?.player) {
    return gameEngine.player.say(raw, now);
  }
  const message = sanitizeChat(raw);
  if (!message) return false;
  gameEvents.emit('localInput', {});
  gameEvents.emit('localChat', { message });
  return true;
}

/**
 * Talking, without a chat window. Press T (or the Talk button) and what you type appears over your own
 * character as a draft only you can see; Enter sends it as a speech bubble for everyone, Esc cancels. The
 * real text field is invisible: the draft bubble in the world is the interface.
 */
export function ChatInput() {
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const draft = (value: string | null) => gameEvents.emit('chatDraft', { text: value });

  // T opens the box from anywhere in the game; it is not typed into it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || active?.isContentEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      draft(null);
    };
  }, []);

  // Enter sends, and the box lets go of the keyboard either way: one message per press of T
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const sent = sendLocalChat(text);
    // Too soon after the last one: keep the words for next time
    if (sent || !sanitizeChat(text)) setText('');
    inputRef.current?.blur();
  };

  return (
    <form className="hud-chat" onSubmit={submit} aria-label="Say something">
      <input
        ref={inputRef}
        className="sr-only"
        type="text"
        value={text}
        maxLength={MAX_CHAT_LEN}
        aria-label="Chat message"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          draft(e.target.value);
        }}
        onFocus={() => {
          setTyping(true);
          draft(text);
        }}
        onBlur={() => {
          setTyping(false);
          draft(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            setText('');
            e.currentTarget.blur();
          }
        }}
      />
      <button
        type="button"
        className="hud-btn hud-talk-btn"
        aria-label="Talk"
        aria-pressed={typing}
        title="Type a message over your head (T), Enter to send, Esc to cancel"
        // Keep the box focused when it is the button that is pressed
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (typing ? inputRef.current?.blur() : inputRef.current?.focus())}
      >
        <span className="hud-chat-key" aria-hidden="true">{typing ? '↵' : 'T'}</span>
        <span>{typing ? 'Send' : 'Talk'}</span>
      </button>
    </form>
  );
}
