import { icons, writeClipboardText } from '@anakot/plugin-sdk'
import { useMemo, useRef, useState } from 'react'

const { AlertTriangle, Brain, Check, CheckCircle2, Copy, Play, Wrench, X, Zap } = icons

import { probeModel } from './api'
import { freeProof, type FreeProof } from './catalog'
import { useFreeModels } from './i18n'
import type { ModelHealth, ModelOptionProvider, ModelProbeResult } from './types'

function issuesFor(result: ModelProbeResult, copy: ReturnType<typeof useFreeModels>): string[] {
  const hasContent = Boolean(result.content.trim())
  const hasReasoning = Boolean(result.reasoning.trim())
  const issues: string[] = []

  if (!hasContent && !hasReasoning) {
    issues.push(
      result.tool_calls.length ? '' : result.finish_reason === 'content_filter' ? copy.filtered : copy.emptyReply
    )
  } else if (!hasContent && hasReasoning) {
    issues.push(copy.reasoningOnly)
  } else if (result.finish_reason === 'length') {
    issues.push(copy.truncated)
  } else if (result.finish_reason === 'content_filter') {
    issues.push(copy.filtered)
  }

  return issues.filter(Boolean)
}

function healthFromProbe(result: ModelProbeResult): ModelHealth {
  const base = { checked_at: Date.now(), finish_reason: result.finish_reason, latency_ms: result.latency_ms }
  if (result.content.trim()) {
    if (result.finish_reason === 'length' || result.finish_reason === 'content_filter') {
      return { ...base, category: result.finish_reason, status: 'degraded' }
    }
    return { ...base, status: 'works' }
  }
  if (result.reasoning.trim()) {
    return { ...base, category: 'reasoning_only', status: 'degraded' }
  }
  if (result.tool_calls.length > 0) {
    return { ...base, category: 'tool_call_only', status: 'degraded' }
  }
  return { ...base, category: 'empty_reply', status: 'degraded' }
}

function Probe({
  model,
  onHealth,
  provider
}: {
  model: string
  onHealth?: (health: ModelHealth) => void
  provider: ModelOptionProvider
}) {
  const copy = useFreeModels()
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState(copy.prompt)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ModelProbeResult | null>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)

  const run = async () => {
    const value = prompt.trim()

    if (!value || busy) {
      return
    }

    setBusy(true)
    setError('')
    setResult(null)

    try {
      const result = await probeModel({
        max_tokens: 1024,
        model,
        prompt: value,
        provider: provider.slug,
        timeout_s: 30
      })
      setResult(result)
      onHealth?.(healthFromProbe(result))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      onHealth?.({ checked_at: Date.now(), detail: message, status: 'failed' })
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        className="inline-flex items-center gap-1 text-[0.65rem] text-(--ui-text-tertiary) hover:text-foreground"
        onClick={() => {
          setOpen(true)
          requestAnimationFrame(() => promptRef.current?.focus())
        }}
        type="button"
      >
        <Zap className="size-3" />
        {copy.probe}
      </button>
    )
  }

  return (
    <div className="mt-2 grid gap-2 border-t border-(--ui-stroke-secondary)/30 pt-2">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-[0.65rem] font-semibold text-(--ui-text-secondary)">
          <Zap className="size-3" />
          {copy.probe}
        </span>
        <button
          aria-label={copy.close}
          className="text-(--ui-text-tertiary) hover:text-foreground"
          onClick={() => {
            setOpen(false)
            setResult(null)
            setError('')
          }}
          type="button"
        >
          <X className="size-3" />
        </button>
      </div>
      <textarea
        className="min-h-14 resize-y rounded-[3px] bg-(--ui-bg-quaternary) px-2 py-1.5 font-mono text-[0.7rem] text-foreground outline-none focus:ring-1 focus:ring-ring"
        maxLength={1000}
        onChange={event => setPrompt(event.target.value)}
        ref={promptRef}
        rows={2}
        value={prompt}
      />
      <button
        className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-foreground underline-offset-4 hover:underline disabled:opacity-50"
        disabled={busy || !prompt.trim()}
        onClick={() => void run()}
        type="button"
      >
        <Play className="size-3" />
        {busy ? copy.running : copy.run}
      </button>
      {error && <p className="text-[0.65rem] text-destructive">{error}</p>}
      {result && <ProbeResult result={result} />}
    </div>
  )
}

function ProbeResult({ result }: { result: ModelProbeResult }) {
  const copy = useFreeModels()
  const issues = useMemo(() => issuesFor(result, copy), [copy, result])

  return (
    <div className="grid gap-2">
      {issues.length > 0 && (
        <ul className="grid gap-1 rounded-[3px] border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[0.65rem] text-amber-700 dark:text-amber-300">
          {issues.map(issue => (
            <li className="flex items-start gap-1" key={issue}>
              <AlertTriangle className="mt-0.5 size-3 shrink-0" />
              {issue}
            </li>
          ))}
        </ul>
      )}
      {result.reasoning && (
        <details className="rounded-[3px] bg-(--ui-bg-quaternary) px-2 py-1 text-[0.65rem] text-(--ui-text-tertiary)">
          <summary className="flex cursor-pointer items-center gap-1 font-semibold">
            <Brain className="size-3" />
            {copy.reasoning}
          </summary>
          <p className="mt-1 whitespace-pre-wrap break-words font-mono">{result.reasoning}</p>
        </details>
      )}
      {result.content && (
        <div className="rounded-[3px] bg-(--ui-bg-quaternary) px-2 py-1.5 text-[0.7rem] leading-relaxed whitespace-pre-wrap break-words">
          {result.content}
        </div>
      )}
      {result.tool_calls.length > 0 && (
        <details className="rounded-[3px] bg-(--ui-bg-quaternary) px-2 py-1 text-[0.65rem] text-(--ui-text-tertiary)">
          <summary className="flex cursor-pointer items-center gap-1 font-semibold text-amber-600">
            <Wrench className="size-3" />
            {copy.toolCalls(result.tool_calls.length)}
          </summary>
          <pre className="mt-1 overflow-auto whitespace-pre-wrap break-words font-mono">
            {result.tool_calls.map(call => `${call.name} ${call.arguments}`).join('\n')}
          </pre>
        </details>
      )}
    </div>
  )
}

type FreeCopy = ReturnType<typeof useFreeModels>

function proofPresentation(proof: FreeProof, copy: FreeCopy): { className: string; label: string } {
  const labels: Record<FreeProof, string> = {
    'free-tier': copy.freeTierProof,
    name: copy.freeByName,
    stealth: copy.proofStealth,
    verified: copy.verifiedFree
  }
  const classes: Record<FreeProof, string> = {
    'free-tier': 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
    name: 'border-(--ui-stroke-secondary) text-(--ui-text-secondary)',
    stealth: 'border-amber-500/40 text-amber-700 dark:text-amber-300',
    verified: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  }
  return { className: classes[proof], label: labels[proof] }
}

function priceTextFor(proof: FreeProof, copy: FreeCopy): string {
  if (proof === 'verified') {
    return copy.priceZero
  }
  if (proof === 'free-tier') {
    return copy.freeTierProof
  }
  return copy.priceUnknown
}

function healthDetailText(health: ModelHealth | undefined): string {
  if (!health || health.status === 'works') {
    return ''
  }
  return [health.category?.replace(/_/g, ' '), health.detail].filter(Boolean).join(' · ')
}

function checkedTextFor(health: ModelHealth | undefined, copy: FreeCopy): string {
  if (!health) {
    return ''
  }
  return copy.checkedAt(new Date(health.checked_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
}

function ProofBadge({ copy, proof }: { copy: FreeCopy; proof: FreeProof }) {
  const { className, label } = proofPresentation(proof, copy)
  return <span className={`rounded-[3px] border px-1.5 py-px text-[0.58rem] font-semibold ${className}`}>{label}</span>
}

function HealthBadge({ copy, health, testing }: { copy: FreeCopy; health?: ModelHealth; testing: boolean }) {
  if (testing) {
    return (
      <span className="inline-flex items-center gap-1 text-[0.62rem] font-medium text-amber-700 dark:text-amber-300">
        <Zap className="size-3 animate-pulse" />
        {copy.testingBadge}
      </span>
    )
  }
  if (health?.status === 'works') {
    return (
      <span className="inline-flex items-center gap-1 text-[0.62rem] font-medium text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="size-3" />
        {copy.working}
        {health.latency_ms != null ? ` · ${(health.latency_ms / 1000).toFixed(1)}s` : ''}
      </span>
    )
  }
  if (health?.status === 'degraded') {
    return (
      <span className="inline-flex items-center gap-1 text-[0.62rem] font-medium text-amber-700 dark:text-amber-300">
        <AlertTriangle className="size-3" />
        {copy.degraded}
      </span>
    )
  }
  if (health?.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-[0.62rem] font-medium text-destructive">
        <X className="size-3" />
        {copy.broken}
      </span>
    )
  }
  return <span className="text-[0.62rem] text-(--ui-text-quaternary)">{copy.untested}</span>
}

export function ModelRow({
  current,
  health,
  model,
  onApply,
  onHealth,
  proof,
  provider,
  testing = false
}: {
  current: boolean
  health?: ModelHealth
  model: string
  onApply: (provider: ModelOptionProvider, model: string) => void
  onHealth?: (health: ModelHealth) => void
  proof?: FreeProof
  provider: ModelOptionProvider
  testing?: boolean
}) {
  const copy = useFreeModels()
  const capabilities = provider.capabilities?.[model]
  const [copied, setCopied] = useState(false)
  const resolvedProof: FreeProof = proof ?? freeProof(provider, model) ?? 'name'
  const priceText = priceTextFor(resolvedProof, copy)
  const copyId = async () => {
    try {
      await writeClipboardText(model)
    } catch {
      // clipboard unavailable in this shell; the model id stays selectable in the row
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }
  const healthDetail = healthDetailText(health)
  const checkedText = checkedTextFor(health, copy)

  return (
    <article
      className={`rounded-[5px] border px-3 py-2.5 transition-colors ${
        current
          ? 'border-(--ui-accent)/50 bg-(--ui-accent)/8'
          : 'border-(--ui-stroke-secondary)/35 bg-(--ui-bg-secondary)/45 hover:bg-(--chrome-action-hover)'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate font-mono text-xs text-(--ui-text-primary)">{model}</span>
          <span className="text-[0.62rem] text-(--ui-text-tertiary)">
            {capabilities?.reasoning ? 'Reasoning model' : 'Text model'}
            {capabilities?.fast ? ' · Fast routing' : ''} · {priceText}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1">
            <ProofBadge copy={copy} proof={resolvedProof} />
            <HealthBadge copy={copy} health={health} testing={testing} />
            {checkedText && <span className="text-[0.6rem] text-(--ui-text-quaternary)">{checkedText}</span>}
          </span>
          {healthDetail && (
            <span className="truncate text-[0.62rem] text-(--ui-text-tertiary)" title={healthDetail}>
              {healthDetail}
            </span>
          )}
        </div>
        <button
          aria-label={copied ? copy.copied : copy.copyModel}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-[3px] text-(--ui-text-tertiary) hover:text-foreground"
          onClick={() => void copyId()}
          title={copied ? copy.copied : copy.copyModel}
          type="button"
        >
          {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
        </button>
        {current && (
          <span className="rounded-[3px] bg-(--ui-accent) px-1.5 py-0.5 text-[0.6rem] font-semibold text-(--ui-accent-contrast)">
            {copy.current}
          </span>
        )}
        {!current && (
          <button
            className="text-xs font-semibold text-(--ui-text-secondary) underline-offset-4 hover:text-foreground hover:underline"
            onClick={() => onApply(provider, model)}
            type="button"
          >
            {copy.apply}
          </button>
        )}
      </div>
      {!current && <Probe model={model} onHealth={onHealth} provider={provider} />}
    </article>
  )
}
