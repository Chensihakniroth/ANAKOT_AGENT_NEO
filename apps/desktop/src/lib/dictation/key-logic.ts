/**
 * The key logic of Flow-style dictation, with nothing from the DOM in it (port of KOHI's
 * `flow/logic.rs`).
 *
 * - Hold the key: listening starts on the press. Release it: the words are inserted.
 * - Two quick taps: hands-free, until the next press. With `oneTap`, one short press is enough.
 * - Esc, or another key pressed while the key is held, cancels.
 *
 * Listening starts on the first press, so a word said right away is not lost; a press too short
 * to be a hold waits a moment for the second tap (without `oneTap`), and is dropped if none comes.
 */

export type DictationPhase = 'idle' | 'holding' | 'tap-wait' | 'locked'

export type DictationAction =
  | 'none'
  /** Open the microphone and show the strip. */
  | 'start'
  /** Hands-free: keep listening after the key is released. */
  | 'lock'
  /** Stop listening and insert what was said. */
  | 'finish'
  /** Stop listening and insert nothing. */
  | 'cancel'
  /** The last listen was dropped (too short) and a new one begins. */
  | 'restart'

/** A press shorter than this is a tap. */
export const HOLD_THRESHOLD_MS = 300
/** The second tap of a double tap comes within this. */
export const DOUBLE_TAP_WINDOW_MS = 400

export class DictationKeyLogic {
  private phase: DictationPhase = 'idle'
  private heldSince = 0
  private tapWaitUntil = 0

  constructor(public oneTap = false) {}

  get current(): DictationPhase {
    return this.phase
  }

  isActive(): boolean {
    return this.phase !== 'idle'
  }

  /** Milliseconds until the tap-wait runs out, or null when no window is open. */
  tapWaitRemaining(now: number): number | null {
    return this.phase === 'tap-wait' ? Math.max(this.tapWaitUntil - now, 0) : null
  }

  keyDown(now: number): DictationAction {
    switch (this.phase) {
      case 'idle':
        this.phase = 'holding'
        this.heldSince = now
        return 'start'
      case 'holding':
        return 'none' // key repeat
      case 'tap-wait':
        if (now <= this.tapWaitUntil) {
          this.phase = 'locked'
          return 'lock'
        }
        // The wait ran out unnoticed: start afresh.
        this.phase = 'holding'
        this.heldSince = now
        return 'restart'
      case 'locked':
        this.phase = 'idle'
        return 'finish'
    }
  }

  keyUp(now: number): DictationAction {
    if (this.phase !== 'holding') {
      return 'none'
    }
    if (now - this.heldSince >= HOLD_THRESHOLD_MS) {
      this.phase = 'idle'
      return 'finish'
    }
    if (this.oneTap) {
      this.phase = 'locked'
      return 'lock'
    }
    this.phase = 'tap-wait'
    this.tapWaitUntil = now + DOUBLE_TAP_WINDOW_MS
    return 'none'
  }

  /** Another key while the key is held, or between the two taps: it was a shortcut, not dictation. */
  otherKey(): DictationAction {
    if (this.phase === 'holding' || this.phase === 'tap-wait') {
      this.phase = 'idle'
      return 'cancel'
    }
    return 'none'
  }

  escape(): DictationAction {
    if (this.phase === 'idle') {
      return 'none'
    }
    this.phase = 'idle'
    return 'cancel'
  }

  /** Called when the double-tap window may have run out. */
  tick(now: number): DictationAction {
    if (this.phase === 'tap-wait' && now > this.tapWaitUntil) {
      this.phase = 'idle'
      return 'cancel'
    }
    return 'none'
  }

  /** Hands-free straight away. */
  lock(): void {
    this.phase = 'locked'
  }

  /** The listen ended on its own (no microphone, nothing heard...). */
  reset(): void {
    this.phase = 'idle'
  }
}

/** The keys of a shortcut, which are down: a combo like `ctrl+shift+d` holds three keys. */
export class Combo {
  private held: boolean[]

  constructor(length: number) {
    this.held = Array.from({ length }, () => false)
  }

  allHeld(): boolean {
    return this.held.length > 0 && this.held.every(Boolean)
  }

  /**
   * Member `index` went down (`down`) or up. An edge only reports the first press and the first
   * release of the whole combo: the middle keys of a multi-key chord keep the state as it was.
   */
  key(index: number, down: boolean): 'outside' | 'part' | 'down' | 'repeat' | 'up' {
    if (index < 0 || index >= this.held.length) {
      return 'outside'
    }
    const wasAll = this.allHeld()
    const was = this.held[index]
    this.held[index] = down
    const nowAll = this.allHeld()
    if (!wasAll && nowAll) {
      return 'down'
    }
    if (wasAll && nowAll) {
      return down && was ? 'repeat' : 'part'
    }
    if (wasAll && !nowAll) {
      return 'up'
    }
    return 'part'
  }
}

/** The keys a combo string holds, lowercase (`ctrl+shift+d` → `['ctrl', 'shift', 'd']`). */
export function comboTokens(combo: string): string[] {
  return combo
    .split('+')
    .map(token => token.trim().toLowerCase())
    .filter(Boolean)
}

/** Whether the keyboard event's key is one of the combo's keys (modifiers included). */
export function comboHasKey(combo: string, event: { key: string; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  const tokens = comboTokens(combo)
  const key = event.key.toLowerCase()
  if (key === 'control') {
    return tokens.includes('ctrl')
  }
  if (key === 'meta' || key === 'os') {
    return tokens.includes('meta') || tokens.includes('cmd') || tokens.includes('super')
  }
  if (key === 'alt') {
    return tokens.includes('alt') || tokens.includes('option')
  }
  if (key === 'shift') {
    return tokens.includes('shift')
  }
  return tokens.includes(key) || tokens.includes(event.key.toLowerCase())
}
