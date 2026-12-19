export type PreviewKind = 'binary' | 'directory' | 'docx' | 'html' | 'image' | 'missing' | 'pdf' | 'text' | 'xlsx'

const HTML_EXTENSIONS = new Set(['.htm', '.html'])
const PDF_EXTENSIONS = new Set(['.pdf'])
const OFFICE_KINDS: Record<string, PreviewKind> = { '.docx': 'docx', '.xlsx': 'xlsx' }

/** Which preview surface a resolved local file takes. Office kinds come from the extension —
 *  a .docx/.xlsx is a zip package, so byte-sniffing classifies it as generic binary. */
export function previewKindForFile(input: { binary: boolean; ext: string; mimeType: string }): PreviewKind {
  const ext = input.ext.toLowerCase()
  const mimeType = input.mimeType.toLowerCase()

  if (HTML_EXTENSIONS.has(ext)) {
    return 'html'
  }

  if (mimeType.startsWith('image/')) {
    return 'image'
  }

  if (PDF_EXTENSIONS.has(ext) || mimeType === 'application/pdf') {
    return 'pdf'
  }

  return OFFICE_KINDS[ext] ?? (input.binary ? 'binary' : 'text')
}
