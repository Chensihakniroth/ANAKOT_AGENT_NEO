export interface ModelPricing {
  cache?: string | null
  free: boolean
  input: string
  output: string
}

export interface ModelOptionProvider {
  authenticated?: boolean | null
  capabilities?: Record<string, { fast?: boolean; reasoning?: boolean }> | null
  free_tier?: boolean | null
  free_tier_pending?: boolean | null
  models?: string[] | null
  name: string
  pricing?: Record<string, ModelPricing> | null
  pricing_pending?: boolean | null
  slug: string
  unavailable_models?: string[] | null
  warning?: string | null
}

export interface ModelCatalog {
  model?: string
  provider?: string
  providers: ModelOptionProvider[]
}

export interface ModelAssignmentResult {
  confirm_message?: string
  confirm_required?: boolean
  model: string
  ok: boolean
  provider: string
}

export interface ModelProbeResult {
  content: string
  finish_reason: null | string
  latency_ms?: number
  model: string
  ok: boolean
  provider: string
  reasoning: string
  tool_calls: Array<{ arguments: string; name: string }>
}

export type ModelHealthStatus = 'works' | 'degraded' | 'failed'

export interface ModelHealth {
  category?: string
  checked_at: number
  detail?: string
  finish_reason?: null | string
  latency_ms?: number
  status: ModelHealthStatus
}

export interface ModelVerifyResult {
  category?: string
  detail?: string
  finish_reason?: null | string
  latency_ms?: number
  model: string
  provider: string
  status: ModelHealthStatus
}

export interface ModelVerifyResponse {
  checked_at: string
  results: ModelVerifyResult[]
}
