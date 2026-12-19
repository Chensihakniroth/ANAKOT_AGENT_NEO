import assert from 'node:assert/strict'

import { test } from 'vitest'

import { previewKindForFile } from './preview-kind'

test('classifies Office packages by extension even though their bytes sniff as binary', () => {
  assert.equal(previewKindForFile({ binary: true, ext: '.docx', mimeType: 'application/octet-stream' }), 'docx')
  assert.equal(previewKindForFile({ binary: true, ext: '.XLSX', mimeType: 'application/octet-stream' }), 'xlsx')
})

test('keeps the existing html / image / pdf / text / binary ladder', () => {
  assert.equal(previewKindForFile({ binary: false, ext: '.htm', mimeType: 'text/html' }), 'html')
  assert.equal(previewKindForFile({ binary: false, ext: '.png', mimeType: 'image/png' }), 'image')
  assert.equal(previewKindForFile({ binary: false, ext: '.pdf', mimeType: 'application/pdf' }), 'pdf')
  assert.equal(previewKindForFile({ binary: false, ext: '.md', mimeType: 'application/octet-stream' }), 'text')
  assert.equal(previewKindForFile({ binary: true, ext: '.zip', mimeType: 'application/octet-stream' }), 'binary')
})

test('legacy .doc/.xls stay binary rather than claiming a preview', () => {
  assert.equal(previewKindForFile({ binary: true, ext: '.doc', mimeType: 'application/octet-stream' }), 'binary')
  assert.equal(previewKindForFile({ binary: true, ext: '.xls', mimeType: 'application/octet-stream' }), 'binary')
})
