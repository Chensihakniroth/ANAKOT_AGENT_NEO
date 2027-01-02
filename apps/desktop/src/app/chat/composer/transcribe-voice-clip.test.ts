// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'

import { dictateAudio, transcribeAudio } from '@/anakot'
import { anakotApiAs } from '@/api/client'
import { STT_GATE_TIMEOUT_MS } from '@/lib/stt-gate'
import { transcribeAudioClientDirect } from '@/lib/voice-client-direct'

import { transcribeVoiceClip } from './transcribe-voice-clip'

vi.mock('@/anakot', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dictateAudio: vi.fn(),
  transcribeAudio: vi.fn(async () => ({ transcript: 'from the relay' }))
}))
vi.mock('@/api/client', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  anakotApi: vi.fn(),
  anakotApiAs: vi.fn()
}))
vi.mock('@/lib/voice-client-direct', () => ({ transcribeAudioClientDirect: vi.fn(async () => 'from the provider') }))

const clip = new Blob(['x'], { type: 'audio/webm' })
const tileAgent = { connectionId: 'remote-1', profile: 'quiet' }

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

// A session tile or a plugin's text field: the same per-agent gate as the composer.
it("a tile's take follows its agent's speech-to-text switch before the client-direct call", async () => {
  vi.mocked(anakotApiAs).mockResolvedValueOnce({ stt: { enabled: false } })
  await expect(transcribeVoiceClip(clip, tileAgent)).rejects.toThrow('Speech-to-text is disabled')
  expect(anakotApiAs).toHaveBeenCalledWith(tileAgent, expect.objectContaining({ path: '/api/config' }))
  expect(transcribeAudioClientDirect).not.toHaveBeenCalled()
  expect(transcribeAudio).not.toHaveBeenCalled()

  vi.mocked(anakotApiAs).mockResolvedValueOnce({ stt: { enabled: true } })
  // An older runtime: the dictation route is not there, so the plain ladder takes the clip.
  vi.mocked(dictateAudio).mockRejectedValueOnce(new Error('404: no such api endpoint'))
  await expect(transcribeVoiceClip(clip, tileAgent)).resolves.toBe('from the provider')
  expect(transcribeAudioClientDirect).toHaveBeenCalledTimes(1)
})

it("a tile's take refuses when its agent's config read fails or stalls", async () => {
  vi.mocked(anakotApiAs).mockRejectedValueOnce(new Error('offline'))
  await expect(transcribeVoiceClip(clip, tileAgent)).rejects.toThrow("Couldn't check")

  vi.useFakeTimers()
  vi.mocked(anakotApiAs).mockReturnValueOnce(new Promise(() => {}))
  const outcome = expect(transcribeVoiceClip(clip, tileAgent)).rejects.toThrow("Couldn't check")
  await vi.advanceTimersByTimeAsync(STT_GATE_TIMEOUT_MS)
  await outcome
  expect(transcribeAudioClientDirect).not.toHaveBeenCalled()
})

// The dictation route is the path a tile's take prefers: the backend has already applied the
// profile's dictionary, snippets and clean-up, and recorded the clip in the dictation numbers.
it('a dictation clip comes back from the dictation route, not the plain ladder', async () => {
  vi.mocked(anakotApiAs).mockResolvedValueOnce({ stt: { enabled: true } })
  vi.mocked(dictateAudio).mockResolvedValueOnce({
    cleaned: false,
    ok: true,
    raw: 'supabase',
    transcript: 'Supabase'
  })

  await expect(transcribeVoiceClip(clip, tileAgent)).resolves.toBe('Supabase')
  expect(dictateAudio).toHaveBeenCalledWith(expect.stringContaining('data:audio/webm;base64,'), 'audio/webm', tileAgent)
  expect(transcribeAudioClientDirect).not.toHaveBeenCalled()
  expect(transcribeAudio).not.toHaveBeenCalled()
})

it('a transcription the dictation route refused surfaces instead of re-running the plain ladder', async () => {
  vi.mocked(anakotApiAs).mockResolvedValueOnce({ stt: { enabled: true } })
  vi.mocked(dictateAudio).mockRejectedValueOnce(new Error('400: Parakeet model not found'))

  await expect(transcribeVoiceClip(clip, tileAgent)).rejects.toThrow('Parakeet model not found')
  expect(dictateAudio).toHaveBeenCalledTimes(1)
  expect(transcribeAudioClientDirect).not.toHaveBeenCalled()
  expect(transcribeAudio).not.toHaveBeenCalled()
})
