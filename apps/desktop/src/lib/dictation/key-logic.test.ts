import { describe, expect, it } from 'vitest'

import { Combo, comboHasKey, DictationKeyLogic, DOUBLE_TAP_WINDOW_MS, HOLD_THRESHOLD_MS } from './key-logic'

describe('DictationKeyLogic', () => {
  it('starts listening on the press and finishes when the key is let go after a hold', () => {
    const logic = new DictationKeyLogic()

    expect(logic.keyDown(0)).toBe('start')
    expect(logic.current).toBe('holding')
    expect(logic.keyUp(HOLD_THRESHOLD_MS)).toBe('finish')
    expect(logic.current).toBe('idle')
  })

  it('ignores key repeat while the key is held', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)

    expect(logic.keyDown(50)).toBe('none')
    expect(logic.current).toBe('holding')
  })

  it('waits for a second tap after a short press and locks hands-free on it', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)

    expect(logic.keyUp(100)).toBe('none')
    expect(logic.current).toBe('tap-wait')

    expect(logic.keyDown(DOUBLE_TAP_WINDOW_MS)).toBe('lock')
    expect(logic.current).toBe('locked')

    // The next press ends a hands-free take.
    expect(logic.keyDown(5000)).toBe('finish')
    expect(logic.current).toBe('idle')
  })

  it('drops a single short tap once its window runs out', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)
    logic.keyUp(100)
    expect(logic.tick(100 + DOUBLE_TAP_WINDOW_MS + 1)).toBe('cancel')
    expect(logic.current).toBe('idle')
  })

  it('locks on one short tap with oneTap', () => {
    const logic = new DictationKeyLogic(true)

    logic.keyDown(0)

    expect(logic.keyUp(100)).toBe('lock')
    expect(logic.current).toBe('locked')
  })

  it('restarts when a press lands after the wait ran out unnoticed', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)
    logic.keyUp(100)

    expect(logic.keyDown(DOUBLE_TAP_WINDOW_MS + 500)).toBe('restart')
    expect(logic.current).toBe('holding')
  })

  it('cancels on Escape and on another key while holding', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)
    expect(logic.escape()).toBe('cancel')
    expect(logic.current).toBe('idle')

    logic.keyDown(1000)
    expect(logic.otherKey()).toBe('cancel')
    expect(logic.current).toBe('idle')

    // Nothing to cancel while idle.
    expect(logic.escape()).toBe('none')
  })

  it('reports the tap-wait window it still has left', () => {
    const logic = new DictationKeyLogic()

    logic.keyDown(0)
    logic.keyUp(0)

    expect(logic.tapWaitRemaining(DOUBLE_TAP_WINDOW_MS / 2)).toBe(DOUBLE_TAP_WINDOW_MS / 2)
    logic.tick(DOUBLE_TAP_WINDOW_MS + 1)
    expect(logic.tapWaitRemaining(999)).toBeNull()
  })
})

describe('Combo', () => {
  it('reports down once all keys are held and up when one is released', () => {
    const combo = new Combo(3)

    expect(combo.key(0, true)).toBe('part')
    expect(combo.key(1, true)).toBe('part')
    expect(combo.key(2, true)).toBe('down')
    expect(combo.key(2, true)).toBe('repeat')
    expect(combo.key(0, false)).toBe('up')
    expect(combo.allHeld()).toBe(false)
    // A second release while the combo is broken is neither an edge nor an error.
    expect(combo.key(1, false)).toBe('part')
    expect(combo.key(9, true)).toBe('outside')
  })

  it('tells which event keys belong to a combo', () => {
    expect(comboHasKey('ctrl+shift+d', { key: 'd' })).toBe(true)
    expect(comboHasKey('ctrl+shift+d', { key: 'Control' })).toBe(true)
    expect(comboHasKey('ctrl+shift+d', { key: 'x' })).toBe(false)
    expect(comboHasKey('alt+space', { key: 'Alt' })).toBe(true)
  })
})
