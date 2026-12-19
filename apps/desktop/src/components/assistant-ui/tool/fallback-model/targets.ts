import { isWindowsAbsolutePath } from '@/lib/path-compare'

import type { ToolPart } from './types'

export function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//i.test(value)
}

export function looksLikePath(value: string): boolean {
  return /^file:\/\//i.test(value) || /^(?:\/|\.{1,2}\/|~\/).+/.test(value) || isWindowsAbsolutePath(value)
}

export function isPreviewableTarget(target: string): boolean {
  // Renderer metadata is not a deliverable; app.asar.unpacked is a real directory.
  if (/^file:\/\//i.test(target) && target.replace(/\\/g, '/').split('/').includes('app.asar')) {
    return false
  }

  return Boolean(
    target &&
    (/^file:\/\//i.test(target) ||
      // The pane renders these natively: HTML in a webview, Word and Excel
      // through the office renderer (electron/preview-kind.ts).
      (looksLikePath(target) && /\.(?:html?|docx|xlsx)$/i.test(target)) ||
      /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(target))
  )
}

const WRITTEN_OFFICE_FILE = /(?:[A-Za-z]:)?[^\s"'`<>|]+\.(?:docx|xlsx)(?=\s|$|["'`])/gi

/**
 * The Office file a tool's own output says it wrote ("Saved: D:\work\q4.docx"),
 * so a script-built document still reaches the preview chip. Last match wins:
 * a script prints the final path after any intermediates.
 */
export function officePathFromText(value: unknown): string {
  if (typeof value !== 'string' || !value) {
    return ''
  }

  let found = ''

  for (const match of value.matchAll(WRITTEN_OFFICE_FILE)) {
    found = match[0]
  }

  return found
}

export function stableHash(value: string): string {
  let hash = 0

  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(31, hash) + value.charCodeAt(index)
  }

  return Math.abs(hash).toString(36)
}

export function toolPartDisclosureId(part: Pick<ToolPart, 'toolCallId' | 'toolName' | 'args'>): string {
  if (part.toolCallId) {
    return `tool:${part.toolCallId}`
  }

  return `tool:${part.toolName}:${stableHash(JSON.stringify(part.args ?? ''))}`
}

export function toolGroupDisclosureId(parts: ToolPart[]): string {
  return `tool-group:${parts.map(toolPartDisclosureId).join('|')}`
}

/** Shared by a tool row and the activity summaries that open it. */
export function toolEntryDisclosureId(
  messageId: string,
  part: Pick<ToolPart, 'toolCallId' | 'toolName' | 'args'>
): string {
  return `tool-entry:${messageId}:${toolPartDisclosureId(part)}`
}

/**
 * A file edit's inline diff is the deliverable the user is reviewing, not
 * activity scaffolding. Its own namespace keeps it outside
 * `isToolDrawerDisclosureId()`, so the next step never retracts it and a reload
 * never drops its open state.
 */
export function toolDiffDisclosureId(
  messageId: string,
  part: Pick<ToolPart, 'toolCallId' | 'toolName' | 'args'>
): string {
  return `tool-diff:${messageId}:${toolPartDisclosureId(part)}`
}

export const URL_PATTERN = /https?:\/\/[^\s'"<>)\]]+/i

export function findFirstUrl(...sources: unknown[]): string {
  for (const src of sources) {
    if (typeof src === 'string') {
      const m = src.match(URL_PATTERN)

      if (m) {
        return m[0]
      }
    } else if (src && typeof src === 'object') {
      for (const v of Object.values(src as Record<string, unknown>)) {
        const found = findFirstUrl(v)

        if (found) {
          return found
        }
      }
    }
  }

  return ''
}

export function hostnameOf(value: string): string {
  try {
    const url = new URL(value)

    return `${url.hostname}${url.pathname && url.pathname !== '/' ? url.pathname : ''}`
  } catch {
    return value
  }
}

const RESULT_TEXT_FIELDS = ['output', 'stdout', 'text', 'detail'] as const

/** The Office file a deliverable tool's own output names, if any. */
export function officePathFromResult(result: Record<string, unknown>): string {
  for (const field of RESULT_TEXT_FIELDS) {
    const written = officePathFromText(result[field])

    if (written) {
      return written
    }
  }

  return ''
}
