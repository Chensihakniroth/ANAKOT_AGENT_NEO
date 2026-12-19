import { describe, expect, it } from 'vitest'

import { classifyLocalPreviewFile } from './preview-file-target'

describe('classifyLocalPreviewFile', () => {
  it.each([
    ['/work/report.docx', 'docx'],
    ['/work/Book.XLSX', 'xlsx'],
    ['/work/page.html', 'html'],
    ['/work/spec.pdf', 'pdf'],
    ['/work/photo.png', 'image'],
    ['/work/notes.md', 'text'],
    ['/work/report.doc', 'text'],
    ['/work/legacy.xls', 'text']
  ] as const)('classifies %s as %s', (path, expected) => {
    expect(classifyLocalPreviewFile(path).previewKind).toBe(expected)
  })
})
