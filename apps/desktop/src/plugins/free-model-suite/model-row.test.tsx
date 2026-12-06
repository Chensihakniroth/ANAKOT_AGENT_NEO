import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ModelRow } from './model-row'
import type { ModelOptionProvider } from './types'

const provider: ModelOptionProvider = {
  authenticated: true,
  models: ['vendor/model:free'],
  name: 'OpenRouter',
  pricing: { 'vendor/model:free': { free: true, input: 'free', output: 'free' } },
  slug: 'openrouter'
}

afterEach(() => vi.restoreAllMocks())

describe('Free Model Suite model row', () => {
  it('shows the raw model identity and applies the chosen provider/model pair', () => {
    const onApply = vi.fn()
    render(<ModelRow current={false} model="vendor/model:free" onApply={onApply} provider={provider} />)

    expect(screen.getByText('vendor/model:free')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onApply).toHaveBeenCalledWith(provider, 'vendor/model:free')
  })

  it('marks the configured default as current and does not offer another apply', () => {
    render(<ModelRow current model="vendor/model:free" onApply={vi.fn()} provider={provider} />)

    expect(screen.getByText('Current')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
  })

  it('shows the free proof and the latest probe verdict on the row', () => {
    render(
      <ModelRow
        current={false}
        health={{ checked_at: Date.now(), latency_ms: 1200, status: 'works' }}
        model="vendor/model:free"
        onApply={vi.fn()}
        provider={provider}
      />
    )

    expect(screen.getByText('Verified $0')).toBeTruthy()
    expect(screen.getByText(/Works/)).toBeTruthy()
    expect(screen.getByText(/1\.2s/)).toBeTruthy()
  })

  it('surfaces a failed probe reason instead of hiding it', () => {
    render(
      <ModelRow
        current={false}
        health={{ category: 'rate_limit', checked_at: Date.now(), detail: 'slow down', status: 'failed' }}
        model="vendor/model:free"
        onApply={vi.fn()}
        provider={provider}
      />
    )

    expect(screen.getByText('Does not work')).toBeTruthy()
    expect(screen.getByText(/rate limit/)).toBeTruthy()
  })
})
