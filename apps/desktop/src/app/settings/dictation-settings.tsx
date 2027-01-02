import { useStore } from '@nanostores/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import {
  getDictationState,
  updateDictationConfig
} from '@/anakot'
import type { ResolvedOwner } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useI18n } from '@/i18n'
import { Plus, X } from '@/lib/icons'
import { notifyError } from '@/store/notifications'
import { $settingsScopeProfile } from '@/store/settings-scope'
import type {
  DictationConfigPatch,
  DictationReplacement,
  DictationSnippet,
  DictationStyle
} from '@/types/anakot'

import { ListRow, ToggleRow } from './primitives'
import { useSettingsOwner } from './profile-scope'
import { SettingsCard } from './settings-card'

const DICTATION_QUERY = 'dictation-state'

/** One removable line: a replacement (`say` → `insert`) or a snippet (trigger → text). */
function PairRow({
  first,
  second,
  firstLabel,
  secondLabel,
  onRemove,
  onCommit
}: {
  first: string
  second: string
  firstLabel: string
  secondLabel: string
  onRemove: () => void
  onCommit: (first: string, second: string) => void
}) {
  const [one, setOne] = useState(first)
  const [two, setTwo] = useState(second)

  return (
    <div className="flex items-center gap-2 py-1">
      <Input
        aria-label={firstLabel}
        className="min-w-0 flex-1"
        onBlur={() => {
          if (one !== first || two !== second) {
            onCommit(one, two)
          }
        }}
        onChange={event => setOne(event.target.value)}
        placeholder={firstLabel}
        value={one}
      />
      <Input
        aria-label={secondLabel}
        className="min-w-0 flex-[2]"
        onBlur={() => {
          if (one !== first || two !== second) {
            onCommit(one, two)
          }
        }}
        onChange={event => setTwo(event.target.value)}
        placeholder={secondLabel}
        value={two}
      />
      <Button aria-label={secondLabel} onClick={onRemove} size="icon-xs" variant="ghost">
        <X className="size-3" />
      </Button>
    </div>
  )
}

/**
 * Settings › Voice › Speech: the profile's dictation dictionary, replacements, snippets,
 * clean-up and numbers — everything `POST /api/audio/dictation` applies to a transcript.
 * Reads `GET /api/audio/dictation`; every edit replaces just the field it touches, since the
 * config route takes any subset.
 */
export function DictationSettings({ subpage }: { subpage?: string }) {
  const { t } = useI18n()
  const c = t.settings.config
  const settingsOwner = useSettingsOwner()
  const scopedProfile = useStore($settingsScopeProfile)
  const connectionId = settingsOwner?.connectionId ?? null
  const profile = settingsOwner?.profile ?? scopedProfile
  const owner = useMemo<ResolvedOwner>(() => ({ connectionId, profile }), [connectionId, profile])
  const queryKey = useMemo(() => [DICTATION_QUERY, connectionId, profile], [connectionId, profile])
  const queryClient = useQueryClient()

  const [word, setWord] = useState('')
  const [newReplacement, setNewReplacement] = useState({ from: '', to: '' })
  const [newSnippet, setNewSnippet] = useState({ trigger: '', text: '' })

  // The panel belongs to the transcription tab (stt.*); a page drawn without tabs shows it too.
  const visible = subpage === undefined || subpage === 'transcription'

  const { data, error } = useQuery({
    enabled: visible,
    queryFn: () => getDictationState(owner),
    queryKey,
    retry: false
  })

  const save = useMutation({
    mutationFn: (patch: DictationConfigPatch) => updateDictationConfig(patch, owner),
    onError: err => notifyError(err, c.dictationSaveFailed),
    onSuccess: next => queryClient.setQueryData(queryKey, next)
  })

  if (!visible) {
    return null
  }

  const words = data?.words ?? []
  const replacements = data?.replacements ?? []
  const snippets = data?.snippets ?? []
  const prefs = data?.prefs
  const stats = data?.stats

  const addWord = () => {
    const next = word.trim()
    if (!next || words.includes(next)) {
      return
    }
    save.mutate({ words: [...words, next] })
    setWord('')
  }

  const removeWord = (target: string) => save.mutate({ words: words.filter(word => word !== target) })

  const saveReplacements = (rows: DictationReplacement[]) =>
    save.mutate({ replacements: rows.map(row => ({ from: row.from ?? '', to: row.to ?? '' })) })

  const saveSnippets = (rows: DictationSnippet[]) =>
    save.mutate({ snippets: rows.map(row => ({ text: row.text ?? '', trigger: row.trigger ?? '' })) })

  return (
    <SettingsCard>
      <ListRow description={c.dictationDesc} title={c.dictationTitle} wide />
      {error ? (
        <ListRow description={c.dictationLoadFailed} title={c.dictationTitle} />
      ) : data ? (
        <>
          <ToggleRow
            checked={prefs?.cleanup ?? true}
            description={c.dictationCleanupDesc}
            label={c.dictationCleanupTitle}
            onChange={cleanup => save.mutate({ prefs: { cleanup } })}
          />
          <ListRow
            action={
              <SegmentedControl<DictationStyle>
                onChange={style => save.mutate({ prefs: { style } })}
                options={[
                  { id: 'verbatim', label: c.dictationStyleVerbatim },
                  { id: 'natural', label: c.dictationStyleNatural },
                  { id: 'polished', label: c.dictationStylePolished }
                ]}
                value={prefs?.style ?? 'natural'}
              />
            }
            description={c.dictationStyleDesc}
            title={c.dictationStyleTitle}
          />
          <ListRow
            below={
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {words.map(word => (
                  <span
                    className="inline-flex items-center gap-1 rounded-[3px] bg-(--ui-bg-tertiary) px-2 py-0.5 text-xs text-foreground"
                    key={word}
                  >
                    {word}
                    <button
                      aria-label={`${c.dictationRemove} ${word}`}
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => removeWord(word)}
                      type="button"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                <Input
                  className="w-44"
                  onChange={event => setWord(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addWord()
                    }
                  }}
                  placeholder={c.dictationWordsPlaceholder}
                  value={word}
                />
                <Button disabled={!word.trim()} onClick={addWord} size="xs" variant="ghost">
                  <Plus className="size-3" />
                  {c.dictationAdd}
                </Button>
              </div>
            }
            description={c.dictationWordsDesc}
            title={c.dictationWordsTitle}
            wide
          />
          <ListRow
            below={
              <div className="mt-2 grid gap-1">
                {replacements.map((row, index) => (
                  <PairRow
                    first={row.from ?? ''}
                    firstLabel={c.dictationSay}
                    key={`replacement-${row.id ?? index}`}
                    onCommit={(first, second) =>
                      saveReplacements(
                        replacements.map((row, i) => (i === index ? { from: first, to: second } : row))
                      )
                    }
                    onRemove={() => saveReplacements(replacements.filter((_, i) => i !== index))}
                    second={row.to ?? ''}
                    secondLabel={c.dictationInsert}
                  />
                ))}
                <div className="flex items-center gap-2">
                  <Input
                    className="min-w-0 flex-1"
                    onChange={event => setNewReplacement({ ...newReplacement, from: event.target.value })}
                    placeholder={c.dictationSay}
                    value={newReplacement.from}
                  />
                  <Input
                    className="min-w-0 flex-[2]"
                    onChange={event => setNewReplacement({ ...newReplacement, to: event.target.value })}
                    placeholder={c.dictationInsert}
                    value={newReplacement.to}
                  />
                  <Button
                    disabled={!newReplacement.from.trim() || !newReplacement.to.trim()}
                    onClick={() => {
                      save.mutate({
                        replacements: [...replacements, { from: newReplacement.from.trim(), to: newReplacement.to.trim() }]
                      })
                      setNewReplacement({ from: '', to: '' })
                    }}
                    size="icon-xs"
                    variant="ghost"
                  >
                    <Plus className="size-3" />
                  </Button>
                </div>
              </div>
            }
            description={c.dictationReplacementsDesc}
            title={c.dictationReplacementsTitle}
            wide
          />
          <ListRow
            below={
              <div className="mt-2 grid gap-1">
                {snippets.map((row, index) => (
                  <PairRow
                    first={row.trigger ?? ''}
                    firstLabel={c.dictationTrigger}
                    key={`snippet-${row.id ?? index}`}
                    onCommit={(first, second) =>
                      saveSnippets(snippets.map((row, i) => (i === index ? { text: second, trigger: first } : row)))
                    }
                    onRemove={() => saveSnippets(snippets.filter((_, i) => i !== index))}
                    second={row.text ?? ''}
                    secondLabel={c.dictationInsert}
                  />
                ))}
                <div className="flex items-center gap-2">
                  <Input
                    className="min-w-0 flex-1"
                    onChange={event => setNewSnippet({ ...newSnippet, trigger: event.target.value })}
                    placeholder={c.dictationTrigger}
                    value={newSnippet.trigger}
                  />
                  <Input
                    className="min-w-0 flex-[2]"
                    onChange={event => setNewSnippet({ ...newSnippet, text: event.target.value })}
                    placeholder={c.dictationInsert}
                    value={newSnippet.text}
                  />
                  <Button
                    disabled={!newSnippet.trigger.trim() || !newSnippet.text.trim()}
                    onClick={() => {
                      save.mutate({ snippets: [...snippets, { trigger: newSnippet.trigger.trim(), text: newSnippet.text.trim() }] })
                      setNewSnippet({ trigger: '', text: '' })
                    }}
                    size="icon-xs"
                    variant="ghost"
                  >
                    <Plus className="size-3" />
                  </Button>
                </div>
              </div>
            }
            description={c.dictationSnippetsDesc}
            title={c.dictationSnippetsTitle}
            wide
          />
          {stats ? (
            <ListRow
              action={
                <Button
                  disabled={data.history.length === 0}
                  onClick={() => save.mutate({ clear_history: true })}
                  size="xs"
                  variant="ghost"
                >
                  {c.dictationClearHistory}
                </Button>
              }
              description={c.dictationStatsSummary(stats.total.words, stats.minutes_saved, stats.total.dictations)}
              title={c.dictationStatsTitle}
            />
          ) : null}
        </>
      ) : null}
    </SettingsCard>
  )
}
