import {
  Button,
  Codicon,
  Contribute,
  EmptyState,
  ErrorState,
  host,
  Loader,
  queryClient,
  SearchField,
  SegmentedControl,
  surfaceModelSwitchConfirm,
  useQuery,
  WORKSPACE_PAGE_HEADER_AREA
} from '@anakot/plugin-sdk'
import { useMemo, useState } from 'react'

import { applyModel, CATALOG_KEY, fetchCatalog, verifyModels } from './api'
import { filterFreeModelGroups, flattenFreeModelGroups, freeModelCount, type FreeProof, healthKey } from './catalog'
import { useFreeModels } from './i18n'
import { ModelRow } from './model-row'
import type { ModelAssignmentResult, ModelHealth, ModelOptionProvider } from './types'

type ViewFilter = 'all' | 'verified' | 'working' | 'stealth'

function CatalogHeader({
  loading,
  onRefresh,
  onTestVisible,
  testDisabled,
  testProgressLabel
}: {
  loading: boolean
  onRefresh: () => void
  onTestVisible: () => void
  testDisabled: boolean
  testProgressLabel: string | null
}) {
  const copy = useFreeModels()

  return (
    <>
      <Contribute area={WORKSPACE_PAGE_HEADER_AREA} id="free-model-suite:test-visible">
        <Button disabled={testDisabled} onClick={onTestVisible} size="sm" variant="ghost">
          <Codicon
            className={testProgressLabel ? 'animate-spin' : undefined}
            name={testProgressLabel ? 'loading' : 'zap'}
            size="0.75rem"
          />
          {testProgressLabel ?? copy.testVisible}
        </Button>
      </Contribute>
      <Contribute area={WORKSPACE_PAGE_HEADER_AREA} id="free-model-suite:refresh">
        <Button disabled={loading} onClick={onRefresh} size="sm" variant="ghost">
          <Codicon className={loading ? 'animate-spin' : undefined} name="refresh" size="0.75rem" />
          {copy.refresh}
        </Button>
      </Contribute>
    </>
  )
}

export function FreeModelSuitePage() {
  const copy = useFreeModels()
  const [search, setSearch] = useState('')
  const [view, setView] = useState<ViewFilter>('all')
  const [refreshGeneration, setRefreshGeneration] = useState(0)
  const [health, setHealth] = useState<Record<string, ModelHealth>>({})
  const [testingKeys, setTestingKeys] = useState<ReadonlySet<string>>(new Set())
  const [testProgress, setTestProgress] = useState<{ done: number; total: number } | null>(null)
  const [verifyError, setVerifyError] = useState('')

  const catalog = useQuery({
    queryFn: () => fetchCatalog(refreshGeneration > 0),
    queryKey: [...CATALOG_KEY, refreshGeneration]
  })

  const providers = useMemo(() => catalog.data?.providers ?? [], [catalog.data])
  const baseGroups = useMemo(() => filterFreeModelGroups(providers, '', copy.stealth), [providers, copy.stealth])
  const baseEntries = useMemo(() => flattenFreeModelGroups(baseGroups), [baseGroups])
  const workingCount = useMemo(
    () => baseEntries.filter(entry => health[healthKey(entry.provider.slug, entry.model)]?.status === 'works').length,
    [baseEntries, health]
  )
  const providerCount = useMemo(() => new Set(baseEntries.map(entry => entry.provider.slug)).size, [baseEntries])

  const groups = useMemo(() => {
    const filterOptions =
      view === 'verified'
        ? { proofs: ['verified'] as FreeProof[] }
        : view === 'stealth'
          ? { proofs: ['stealth'] as FreeProof[] }
          : view === 'working'
            ? { health, requireWorking: true }
            : {}
    return filterFreeModelGroups(providers, search, copy.stealth, filterOptions)
  }, [providers, copy.stealth, health, search, view])

  const total = useMemo(() => freeModelCount(groups), [groups])

  const recordHealth = (providerSlug: string, model: string, next: ModelHealth) => {
    setHealth(prev => ({ ...prev, [healthKey(providerSlug, model)]: next }))
  }

  const runVerify = async () => {
    if (testingKeys.size > 0) {
      return
    }
    const entries = flattenFreeModelGroups(groups).slice(0, 40)
    if (!entries.length) {
      return
    }
    setVerifyError('')
    setTestProgress({ done: 0, total: entries.length })

    for (let index = 0; index < entries.length; index += 10) {
      const chunk = entries.slice(index, index + 10)
      const keys = chunk.map(entry => healthKey(entry.provider.slug, entry.model))
      setTestingKeys(prev => new Set([...prev, ...keys]))
      try {
        const data = await verifyModels(chunk.map(entry => ({ model: entry.model, provider: entry.provider.slug })))
        const checkedAt = Date.parse(data.checked_at) || Date.now()
        setHealth(prev => {
          const next = { ...prev }
          for (const result of data.results) {
            next[healthKey(result.provider, result.model)] = {
              category: result.category,
              checked_at: checkedAt,
              detail: result.detail,
              finish_reason: result.finish_reason,
              latency_ms: result.latency_ms,
              status: result.status
            }
          }
          return next
        })
      } catch (err) {
        setVerifyError(err instanceof Error ? err.message : String(err))
      } finally {
        setTestingKeys(prev => {
          const next = new Set(prev)
          for (const key of keys) {
            next.delete(key)
          }
          return next
        })
        setTestProgress({ done: Math.min(index + 10, entries.length), total: entries.length })
      }
    }
    setTestProgress(null)
  }

  const finishApply = async (provider: ModelOptionProvider, model: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['model-options'] }),
      queryClient.invalidateQueries({ queryKey: CATALOG_KEY, refetchType: 'active' })
    ])
    host.notify({ kind: 'success', message: `${copy.switched} · ${model}` })
  }

  const apply = async (provider: ModelOptionProvider, model: string) => {
    let result: ModelAssignmentResult

    try {
      result = await applyModel(provider.slug, model)
    } catch (error) {
      host.notifyError(error, copy.switchFailed)

      return
    }

    if (!result.confirm_required) {
      if (!result.ok) {
        host.notifyError(new Error(result.confirm_message || copy.switchFailed), copy.switchFailed)

        return
      }

      await finishApply(provider, model)

      return
    }

    void surfaceModelSwitchConfirm({
      confirmMessage: result.confirm_message,
      failureMessage: copy.switchFailed,
      finish: () => finishApply(provider, model),
      model,
      requestConfirmed: () => applyModel(provider.slug, model, true)
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-(--ui-surface-background)">
      <CatalogHeader
        loading={catalog.isFetching}
        onRefresh={() => setRefreshGeneration(generation => generation + 1)}
        onTestVisible={() => void runVerify()}
        testDisabled={catalog.isPending || groups.length === 0 || testingKeys.size > 0}
        testProgressLabel={testProgress ? copy.testProgress(testProgress.done, testProgress.total) : null}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto grid w-full max-w-4xl gap-4">
          <header className="grid gap-1.5">
            <div className="flex items-center gap-2">
              <Codicon className="text-(--ui-accent)" name="sparkle" size="1rem" />
              <h1 className="text-base font-semibold text-(--ui-text-primary)">{copy.title}</h1>
            </div>
            <p className="text-xs text-(--ui-text-tertiary)">
              {catalog.data ? copy.stats(baseEntries.length, workingCount, providerCount) : copy.description(total)}
            </p>
          </header>

          <SearchField
            containerClassName="w-full max-w-md"
            loading={catalog.isFetching}
            onChange={setSearch}
            placeholder={copy.search}
            value={search}
          />

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              onChange={(id: string) => setView(id as ViewFilter)}
              options={[
                { id: 'all', label: copy.filterAll },
                { id: 'verified', label: copy.filterVerified },
                { id: 'working', label: copy.filterWorking },
                { id: 'stealth', label: copy.filterStealth }
              ]}
              sizing="content"
              value={view}
            />
            {testProgress && (
              <span className="text-xs text-(--ui-text-tertiary)">
                {copy.testProgress(testProgress.done, testProgress.total)}
              </span>
            )}
          </div>
          {verifyError && <p className="text-xs text-destructive">{verifyError}</p>}

          {catalog.isPending ? (
            <div className="grid min-h-56 place-items-center">
              <Loader label={copy.loading} type="lemniscate-bloom" />
            </div>
          ) : catalog.isError ? (
            <ErrorState
              description={catalog.error instanceof Error ? catalog.error.message : String(catalog.error)}
              title={copy.failed}
            >
              <Button onClick={() => void catalog.refetch()} variant="outline">
                {copy.refresh}
              </Button>
            </ErrorState>
          ) : groups.length === 0 ? (
            <EmptyState
              description={view === 'working' ? copy.noWorking : search ? copy.noResults : copy.emptyHelp}
              title={search ? copy.noResults : view === 'working' ? copy.filterWorking : copy.empty}
            />
          ) : (
            <div className="grid gap-5 pb-2">
              {groups.map(group => (
                <section className="grid gap-2" key={group.id}>
                  <div className="flex items-baseline gap-2 border-b border-(--ui-stroke-secondary)/30 pb-1.5">
                    <h2 className="text-xs font-semibold text-(--ui-text-primary)">{group.label}</h2>
                    <span className="font-mono text-[0.62rem] text-(--ui-text-tertiary)">
                      {group.slug ? `${group.slug} · ${group.entries.length}` : group.entries.length}
                    </span>
                    {group.freeTier && (
                      <span className="ml-auto text-[0.6rem] font-semibold tracking-wide text-emerald-600 uppercase dark:text-emerald-400">
                        {copy.freeTier}
                      </span>
                    )}
                  </div>
                  {!group.stealth && group.entries[0]?.provider.warning && (
                    <p className="-mt-1 text-[0.65rem] text-amber-700 dark:text-amber-300">
                      {group.entries[0].provider.warning}
                    </p>
                  )}
                  {group.stealth && <p className="text-[0.65rem] text-(--ui-text-tertiary)">{copy.stealthNote}</p>}
                  <div className="grid gap-1.5">
                    {group.entries.map(entry => (
                      <ModelRow
                        current={catalog.data?.provider === entry.provider.slug && catalog.data?.model === entry.model}
                        health={health[healthKey(entry.provider.slug, entry.model)]}
                        key={`${entry.provider.slug}:${entry.model}`}
                        model={entry.model}
                        onApply={(provider, selected) => void apply(provider, selected)}
                        onHealth={nextHealth => recordHealth(entry.provider.slug, entry.model, nextHealth)}
                        proof={entry.proof}
                        provider={entry.provider}
                        testing={testingKeys.has(healthKey(entry.provider.slug, entry.model))}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          <p className="pb-3 text-[0.65rem] text-(--ui-text-quaternary)">{copy.footer}</p>
        </div>
      </div>
    </div>
  )
}
