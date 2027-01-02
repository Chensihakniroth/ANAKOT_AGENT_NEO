// @vitest-environment jsdom
// Flow keys (hold to talk): the dictation key goes down → the mic opens; its release after the hold
// threshold → the words land in the draft. A short tap is dropped after the double-tap window, two
// quick taps lock hands-free, another key while held (or Esc) cancels, and key repeat is ignored.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { useVoiceRecorder } from './use-voice-recorder'

const rig = vi.hoisted(() => ({
  handle: { cancel: vi.fn(), start: vi.fn(), stop: vi.fn() },
  partial: null as ((text: string) => void) | null,
  recording: { value: false }
}))

vi.mock('./use-mic-recorder', () => ({
  useMicRecorder: () => ({
    handle: rig.handle,
    levelStore: { get: () => 0, listen: () => () => {}, subscribe: () => () => {} },
    recording: rig.recording.value
  })
}))

vi.mock('../scope', () => ({
  useComposerScope: () => ({ connectionId: null, profile: null, target: 'main' })
}))

vi.mock('@/anakot', () => ({
  resolveOwnerNow: () => ({ connectionId: null, profile: 'default' })
}))

vi.mock('@/lib/stt-lease', () => ({
  VOICE_INPUT_LEASE: 'voice',
  syncSttLease: vi.fn().mockResolvedValue(true)
}))

vi.mock('@/lib/voice-client-direct', () => ({
  fetchVoiceClientConfigFor: vi.fn().mockResolvedValue({ stt: { preview: true, streaming: false } })
}))

vi.mock('@/lib/stt-gate', () => ({ readOwnerSttGate: vi.fn(async () => 'on') }))

vi.mock('@/lib/voice-stream', () => ({
  openDictationStream: vi.fn(async (_owner: unknown, _rate: number, onPartial: (text: string) => void) => {
    rig.partial = onPartial

    return { cancel: vi.fn(), preview: true, pushAudio: vi.fn(), stop: vi.fn(async () => '') }
  })
}))

vi.mock('@/store/notifications', () => ({ notify: vi.fn(), notifyError: vi.fn() }))

function wrapper({ children }: { children: ReactNode }) {
  return (
    <I18nProvider configClient={null} initialLocale="en">
      {children}
    </I18nProvider>
  )
}

function mount(onTranscribeAudio = vi.fn().mockResolvedValue('book a table for two')) {
  const onTranscript = vi.fn()
  const view = renderHook(
    () => useVoiceRecorder({ focusInput: vi.fn(), onTranscribeAudio, onTranscript }),
    { wrapper }
  )

  return { onTranscript, view }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

beforeEach(() => {
  rig.partial = null
  rig.recording.value = false
  rig.handle.cancel.mockReset()
  rig.handle.start.mockReset().mockImplementation(async (options: { onPcmRate?: (rate: number) => void }) => {
    rig.recording.value = true
    options.onPcmRate?.(16_000)
  })
  rig.handle.stop.mockReset().mockImplementation(async () => {
    rig.recording.value = false

    return { audio: new Blob(['pcm']), durationMs: 2_000, heardSpeech: true }
  })
})

afterEach(cleanup)

describe('Flow dictation keys', () => {
  it('hold to talk: the press opens the mic, the release after the hold threshold inserts the words', async () => {
    const { onTranscript, view } = mount()

    act(() => view.result.current.dictationKeyDown())
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('recording'))

    // Key repeat while held must not restart or stop the take.
    act(() => view.result.current.dictationKeyDown())
    expect(rig.handle.start).toHaveBeenCalledTimes(1)

    await sleep(330)
    act(() => view.result.current.dictationKeyUp())

    await waitFor(() => expect(onTranscript).toHaveBeenCalledExactlyOnceWith('book a table for two'))
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('idle'))
  })

  it('a short tap is dropped after the double-tap window instead of toggling or transcribing', async () => {
    const { onTranscript, view } = mount()

    act(() => {
      view.result.current.dictationKeyDown()
      view.result.current.dictationKeyUp()
    })
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('recording'))

    await sleep(470)

    expect(rig.handle.cancel).toHaveBeenCalled()
    expect(rig.handle.stop).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('idle'))
  })

  it('two quick taps lock hands-free; the next press finishes the take', async () => {
    const { onTranscript, view } = mount()

    act(() => {
      view.result.current.dictationKeyDown()
      view.result.current.dictationKeyUp()
      view.result.current.dictationKeyDown()
    })
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('recording'))

    // Past the double-tap window the take keeps listening (locked, not canceled).
    await sleep(470)
    expect(rig.handle.cancel).not.toHaveBeenCalled()
    expect(view.result.current.voiceStatus).toBe('recording')

    // Another key does not interrupt hands-free listening.
    act(() => view.result.current.dictationKeyOther())
    expect(view.result.current.voiceStatus).toBe('recording')

    act(() => view.result.current.dictationKeyDown())
    await waitFor(() => expect(onTranscript).toHaveBeenCalledExactlyOnceWith('book a table for two'))
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('idle'))
  })

  it('another key while the key is held cancels the take', async () => {
    const { onTranscript, view } = mount()

    act(() => view.result.current.dictationKeyDown())
    await waitFor(() => expect(view.result.current.voiceStatus).toBe('recording'))

    act(() => view.result.current.dictationKeyOther())

    await waitFor(() => expect(view.result.current.voiceStatus).toBe('idle'))
    expect(rig.handle.cancel).toHaveBeenCalled()
    expect(rig.handle.stop).not.toHaveBeenCalled()
    expect(onTranscript).not.toHaveBeenCalled()
  })
})
