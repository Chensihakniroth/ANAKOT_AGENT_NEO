// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DictationStateResponse } from '@/types/anakot'

import { DictationSettings } from './dictation-settings'

const mocks = vi.hoisted(() => ({
  getState: vi.fn(),
  update: vi.fn(),
  notifyError: vi.fn()
}))

vi.mock('@/anakot', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>

  return { ...actual, getDictationState: () => mocks.getState(), updateDictationConfig: (patch: unknown) => mocks.update(patch) }
})

vi.mock('@/store/notifications', () => ({ notifyError: (...args: unknown[]) => mocks.notifyError(...args) }))

const copy = {
  dictationTitle: 'Dictation',
  dictationDesc: 'What dictation inserts into the draft.',
  dictationCleanupTitle: 'Clean up dictation',
  dictationCleanupDesc: 'Tidy the transcript before it lands.',
  dictationStyleTitle: 'Clean-up style',
  dictationStyleDesc: 'How much the clean-up may change.',
  dictationStyleVerbatim: 'Verbatim',
  dictationStyleNatural: 'Natural',
  dictationStylePolished: 'Polished',
  dictationWordsTitle: 'Dictionary',
  dictationWordsDesc: 'Names dictation should spell this way.',
  dictationWordsPlaceholder: 'Add a word',
  dictationReplacementsTitle: 'Replacements',
  dictationReplacementsDesc: 'Swap a spoken phrase for fixed text.',
  dictationSnippetsTitle: 'Snippets',
  dictationSnippetsDesc: 'Say the trigger to insert its expansion.',
  dictationTrigger: 'Trigger',
  dictationSay: 'Say',
  dictationInsert: 'Insert',
  dictationAdd: 'Add',
  dictationRemove: 'Remove',
  dictationStatsTitle: 'Dictation numbers',
  dictationStatsSummary: (words: number, minutes: number, dictations: number) =>
    `${words} words · ${minutes} min saved · ${dictations} dictations`,
  dictationClearHistory: 'Clear history',
  dictationLoadFailed: 'Could not load the dictation settings.',
  dictationSaveFailed: 'Could not save the dictation settings.'
}

vi.mock('@/i18n', () => ({
  useI18n: () => ({ t: { settings: { config: copy } } })
}))

const STATE: DictationStateResponse = {
  ok: true,
  history: [{ app: 'Chat', date: 1, id: 'h1', seconds: 4, text: 'hello there', words: 2 }],
  prefs: { cleanup: true, style: 'natural' },
  replacements: [{ from: 'cloud code', id: 'r1', to: 'Claude Code' }],
  snippets: [{ id: 's1', text: 'Best regards, Niroth', trigger: 'my signature' }],
  stats: {
    days: ['2027-01-02'],
    minutes_saved: 3.5,
    today: { dictations: 1, seconds: 4, words: 2 },
    total: { dictations: 3, seconds: 120, words: 25 },
    words_per_minute: 120
  },
  words: ['Parakeet']
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(
    <QueryClientProvider client={client}>
      <DictationSettings subpage="transcription" />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  mocks.getState.mockReset().mockResolvedValue(STATE)
  mocks.update.mockReset().mockImplementation(async (patch: Partial<DictationStateResponse>) => ({ ...STATE, ...patch }))
  mocks.notifyError.mockReset()
})

afterEach(cleanup)

describe('DictationSettings', () => {
  it('renders the dictionary, clean-up and numbers the backend reports', async () => {
    mount()

    expect(await screen.findByText('Parakeet')).toBeTruthy()
    expect((screen.getByLabelText('Say') as HTMLInputElement).value).toBe('cloud code')
    expect((screen.getByLabelText('Trigger') as HTMLInputElement).value).toBe('my signature')
    expect(screen.getByText('25 words · 3.5 min saved · 3 dictations')).toBeTruthy()
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  })

  it('adds a dictionary word as a whole-list replace of just the words', async () => {
    mount()
    await screen.findByText('Parakeet')

    fireEvent.change(screen.getByPlaceholderText('Add a word'), { target: { value: 'sherpa-onnx' } })
    fireEvent.click(screen.getByText('Add'))

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ words: ['Parakeet', 'sherpa-onnx'] }))
    expect(await screen.findByText('sherpa-onnx')).toBeTruthy()
  })

  it('turns the clean-up off through prefs only', async () => {
    mount()
    await screen.findByText('Parakeet')

    fireEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ prefs: { cleanup: false } }))
  })

  it('picks a clean-up style through prefs only', async () => {
    mount()
    await screen.findByText('Parakeet')

    fireEvent.click(screen.getByText('Verbatim'))

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ prefs: { style: 'verbatim' } }))
  })

  it('clears the history without touching the numbers', async () => {
    mount()
    await screen.findByText('Parakeet')

    fireEvent.click(screen.getByText('Clear history'))

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ clear_history: true }))
  })

  it('stays off the text-to-speech tab', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={client}>
        <DictationSettings subpage="speech" />
      </QueryClientProvider>
    )

    expect(screen.queryByText('Dictation')).toBeNull()
    expect(mocks.getState).not.toHaveBeenCalled()
  })
})
