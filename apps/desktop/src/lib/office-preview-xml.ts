import { unzipSync } from 'fflate'

import { OfficePreviewError } from './office-preview'
import type { OfficeAlign } from './office-preview'

const MAX_OFFICE_ENTRY_BYTES = 24 * 1024 * 1024
const MAX_OFFICE_ENTRIES = 256
const TWIPS_PER_PT = 20
const FLAG_OFF_RE = /^(?:0|false|off|none)$/i
const textDecoder = new TextDecoder('utf-8')

export function unzipOffice(bytes: Uint8Array, accept: (name: string) => boolean): Record<string, Uint8Array> {
  let accepted = 0

  try {
    return unzipSync(bytes, {
      filter: file => {
        if (!accept(file.name) || file.originalSize > MAX_OFFICE_ENTRY_BYTES) {
          return false
        }

        accepted += 1

        return accepted <= MAX_OFFICE_ENTRIES
      }
    })
  } catch {
    throw new OfficePreviewError('The file is not a readable Office package')
  }
}

export function decodeEntry(files: Record<string, Uint8Array>, name: string): string | null {
  const entry = files[name]

  return entry && entry.byteLength > 0 ? textDecoder.decode(entry) : null
}

export function parseXml(xml: string, what: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')

  if (doc.getElementsByTagName('parsererror').length > 0 || doc.documentElement?.localName === 'parsererror') {
    throw new OfficePreviewError(`The ${what} part of this file is not valid XML`)
  }

  return doc
}

export function childElements(element: Element | undefined, localName?: string): Element[] {
  if (!element) {
    return []
  }

  return Array.from(element.children).filter(child => !localName || child.localName === localName)
}

export function allElements(root: Document | Element, localName: string): Element[] {
  // A namespace-agnostic localName lookup: producers pick their own prefixes
  // (`w:`, `x:`, `ns0:`), and a live collection beats scanning every descendant.
  return Array.from(root.getElementsByTagNameNS('*', localName)) as Element[]
}

/** Attribute lookup by local name, so `w:val` / `r:id` work whichever prefix the producer chose. */
export function attr(element: Element | undefined, localName: string): string {
  if (!element) {
    return ''
  }

  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === localName) {
      return attribute.value
    }
  }

  return ''
}

/** `RRGGBB` / `FFRRGGBB` / `#RRGGBB` → `#rrggbb`; anything else (auto, theme refs) → undefined. */
export function hexColor(raw: string): string | undefined {
  const value = raw.trim().replace(/^#/, '').toLowerCase()

  if (/^[0-9a-f]{8}$/.test(value)) {
    return `#${value.slice(2)}`
  }

  return /^[0-9a-f]{6}$/.test(value) ? `#${value}` : undefined
}

export function flagValue(element: Element | undefined): boolean | undefined {
  if (!element) {
    return undefined
  }

  const value = attr(element, 'val').trim()

  return value === '' || !FLAG_OFF_RE.test(value)
}

export function twipsToPt(raw: string): number | undefined {
  const value = Number(raw)

  return Number.isFinite(value) && raw !== '' ? Math.round((value / TWIPS_PER_PT) * 100) / 100 : undefined
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000
  let binary = ''

  for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }

  return btoa(binary)
}

export function parseRelationships(xml: string | null, what: string): Map<string, string> {
  const relationships = new Map<string, string>()

  if (!xml) {
    return relationships
  }

  let doc: Document

  try {
    doc = parseXml(xml, what)
  } catch {
    return relationships
  }

  for (const relationship of allElements(doc, 'Relationship')) {
    const id = attr(relationship, 'Id')
    const target = attr(relationship, 'Target')

    if (id && target) {
      relationships.set(id, target)
    }
  }

  return relationships
}

export function themeFonts(themeXml: string | null): { major?: string; minor?: string } {
  if (!themeXml) {
    return {}
  }

  let doc: Document

  try {
    doc = parseXml(themeXml, 'theme')
  } catch {
    return {}
  }

  const fontOf = (tag: string) => {
    const group = allElements(doc, tag)[0]
    const latin = group ? childElements(group, 'latin')[0] : undefined

    return attr(latin, 'typeface') || undefined
  }

  return { major: fontOf('majorFont'), minor: fontOf('minorFont') }
}

export function officeAlign(raw: string): OfficeAlign | undefined {
  switch (raw) {
    case 'center':
      return 'center'
    case 'end':
    case 'right':
      return 'right'
    case 'both':
    case 'distribute':
      return 'justify'
    case 'start':
    case 'left':
      return 'left'
    default:
      return undefined
  }
}
