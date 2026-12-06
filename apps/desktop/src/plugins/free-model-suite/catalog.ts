import type { ModelHealth, ModelOptionProvider, ModelPricing } from './types'

/**
 * A provider's unnamed preview SKU — free by naming convention, here today and gone tomorrow.
 * The convention is the codebase's own: `agent/credits_tracker.py::is_free_tier_model` and
 * `agent/auxiliary_client.py::_is_free_model` both treat a `stealth/` prefix as free.
 */
const STEALTH_PREFIX = 'stealth/'

/** Section id of the cross-provider stealth section. */
const STEALTH_ID = 'stealth'

export type FreeProof = 'verified' | 'free-tier' | 'name' | 'stealth'

export interface FreeModelEntry {
  model: string
  proof: FreeProof
  provider: ModelOptionProvider
}

export interface FreeModelFilterOptions {
  /** Health results keyed `${providerSlug}:${model}` from batch/single probes. */
  health?: Readonly<Record<string, ModelHealth>>
  /** Only keep models whose latest probe actually answered cleanly. */
  requireWorking?: boolean
  /** Only keep entries with one of these free proofs. */
  proofs?: readonly FreeProof[]
}

export function healthKey(providerSlug: string, model: string): string {
  return `${providerSlug}:${model}`
}

export interface FreeModelGroup {
  entries: FreeModelEntry[]
  freeTier: boolean
  /** Section identity — `stealth`, or the owning provider's slug. Also the React key. */
  id: string
  /** Heading text. */
  label: string
  /** Provider slug shown beside the heading; empty for the stealth section, which spans providers. */
  slug: string
  stealth: boolean
}

/**
 * True for a `stealth/` preview SKU. Such a model carries no pricing row, so it is the naming
 * convention — not the catalog — that marks it free.
 */
export function isStealthModel(model: string): boolean {
  return model.trim().toLowerCase().startsWith(STEALTH_PREFIX)
}

function priceValue(raw: string | null | undefined): number | null {
  if (!raw) {
    return null
  }
  const text = raw.trim()
  if (!text.startsWith('$')) {
    return null
  }
  const value = Number.parseFloat(text.slice(1).replace(/,/g, ''))
  return Number.isFinite(value) ? value : null
}

/** True when the provider's own pricing row charges for this model. That always
 * vetoes a free claim — a name marker or tier flag can never override a price. */
export function hasPaidPricing(pricing: ModelPricing | undefined): boolean {
  if (!pricing) {
    return false
  }
  const input = priceValue(pricing.input)
  const output = priceValue(pricing.output)
  const cache = priceValue(pricing.cache)
  return (input !== null && input > 0) || (output !== null && output > 0) || (cache !== null && cache > 0)
}

/**
 * How we know a model is free — strongest evidence first:
 * - `verified`: provider pricing says $0 (backend computes this from raw prices)
 * - `stealth`: unpriced preview SKU; the codebase-wide `stealth/` convention is
 *   the only signal, so it stays labelled unverified, never "verified"
 * - `free-tier`: Nous entitlement says this account may use it ($0 on that tier)
 * - `name`: provider's own `:free` / `-free` SKU marker, no pricing row either way
 * Returns null when not free. Any positive price vetoes every signal above.
 */
export function freeProof(provider: ModelOptionProvider, model: string): FreeProof | null {
  const pricing = provider.pricing?.[model]
  if (hasPaidPricing(pricing)) {
    return null
  }
  if (pricing?.free) {
    return 'verified'
  }
  if (isStealthModel(model)) {
    return 'stealth'
  }
  if (provider.free_tier && !provider.unavailable_models?.includes(model)) {
    return 'free-tier'
  }
  const normalized = model.toLowerCase()
  if (normalized.endsWith(':free') || normalized.endsWith('-free')) {
    return 'name'
  }
  return null
}

export function isModelFree(provider: ModelOptionProvider, model: string): boolean {
  return freeProof(provider, model) !== null
}

function entryMatches(entry: FreeModelEntry, terms: string[]): boolean {
  const providerText = `${entry.provider.name} ${entry.provider.slug}`.toLowerCase()
  const modelText = entry.model.toLowerCase()

  return terms.every(term => providerText.includes(term) || modelText.includes(term))
}

/**
 * Free models grouped for the page: one section per authenticated provider, preceded by a single
 * `Stealth` section holding every provider's preview SKUs — they are the same kind of thing whoever
 * happens to be serving them. Empty sections drop out, and a search filters within each section.
 */
export function filterFreeModelGroups(
  providers: readonly ModelOptionProvider[],
  search = '',
  stealthLabel = 'Stealth',
  options: FreeModelFilterOptions = {}
): FreeModelGroup[] {
  const query = search.trim().toLowerCase()
  const terms = query ? query.split(/\s+/) : []
  const stealth: FreeModelEntry[] = []
  const groups: FreeModelGroup[] = []

  for (const provider of providers) {
    if (provider.authenticated !== true) {
      continue
    }

    const entries = (provider.models ?? [])
      .map(model => {
        const proof = freeProof(provider, model)
        return proof ? { model, proof, provider } : null
      })
      .filter((entry): entry is FreeModelEntry => entry !== null)
      .filter(entry => !options.proofs || options.proofs.includes(entry.proof))
      .filter(
        entry =>
          !options.requireWorking || options.health?.[healthKey(entry.provider.slug, entry.model)]?.status === 'works'
      )
      .sort((a, b) => a.model.localeCompare(b.model))

    if (!entries.length) {
      continue
    }

    const owned = entries.filter(entry => !isStealthModel(entry.model))

    stealth.push(...entries.filter(entry => isStealthModel(entry.model)))

    if (owned.length) {
      groups.push({
        entries: owned,
        freeTier: Boolean(provider.free_tier),
        id: provider.slug,
        label: provider.name,
        slug: provider.slug,
        stealth: false
      })
    }
  }

  stealth.sort((a, b) => a.model.localeCompare(b.model))

  const sections = stealth.length
    ? [{ entries: stealth, freeTier: false, id: STEALTH_ID, label: stealthLabel, slug: '', stealth: true }, ...groups]
    : groups

  if (!terms.length) {
    return sections
  }

  return sections
    .map(section => ({ ...section, entries: section.entries.filter(entry => entryMatches(entry, terms)) }))
    .filter(section => section.entries.length > 0)
}

export function freeModelCount(groups: readonly FreeModelGroup[]): number {
  return groups.reduce((total, group) => total + group.entries.length, 0)
}

export function flattenFreeModelGroups(groups: readonly FreeModelGroup[]): FreeModelEntry[] {
  return groups.flatMap(group => group.entries)
}
