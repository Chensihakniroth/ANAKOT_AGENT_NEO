import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, test } from 'vitest'

import { findSoffice, renderOfficePdf } from './office-render'

const dirs: string[] = []

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-render-test-'))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  while (dirs.length) {
    fs.rmSync(dirs.pop()!, { force: true, recursive: true })
  }
})

test('findSoffice prefers an explicit override over the platform install paths', () => {
  const seen: string[] = []
  const exists = (candidate: string) => {
    seen.push(candidate)

    return candidate === 'C:\\Tools\\soffice.exe'
  }

  assert.equal(
    findSoffice('win32', { ANAKOT_SOFFICE_PATH: 'C:\\Tools\\soffice.exe' }, exists),
    'C:\\Tools\\soffice.exe'
  )
  assert.deepEqual(seen, ['C:\\Tools\\soffice.exe'])
})

test('findSoffice probes the standard install paths, then PATH', () => {
  const seen: string[] = []
  const exists = (candidate: string) => {
    seen.push(candidate)

    return candidate === '/usr/bin/soffice'
  }

  assert.equal(findSoffice('linux', { PATH: '/usr/bin' }, exists), '/usr/bin/soffice')
  assert.ok(seen.includes('/usr/bin/soffice'))
})

test('findSoffice returns null when the machine has no LibreOffice', () => {
  assert.equal(
    findSoffice('win32', { PATH: '', ProgramFiles: 'C:\\Program Files' }, () => false),
    null
  )
})

test('renderOfficePdf answers missing-soffice instead of failing when LibreOffice is absent', async () => {
  const dir = tempDir()
  const source = path.join(dir, 'report.docx')

  fs.writeFileSync(source, 'PK')

  assert.deepEqual(await renderOfficePdf(source, { cacheDir: path.join(dir, 'cache'), soffice: null }), {
    ok: false,
    reason: 'missing-soffice'
  })
})

test('renderOfficePdf converts once per file revision and serves the cached PDF afterwards', async () => {
  const dir = tempDir()
  const source = path.join(dir, 'report.docx')
  const cacheDir = path.join(dir, 'cache')
  let conversions = 0

  fs.writeFileSync(source, 'PK')

  const convert = async (sourcePath: string, outDir: string) => {
    conversions += 1
    fs.writeFileSync(path.join(outDir, `${path.parse(sourcePath).name}.pdf`), '%PDF-1.4 converted')
  }

  const first = await renderOfficePdf(source, { cacheDir, convert })

  assert.equal(first.ok, true)
  assert.equal(first.ok && Buffer.from(first.dataUrl.split(',')[1], 'base64').toString(), '%PDF-1.4 converted')

  const second = await renderOfficePdf(source, { cacheDir, convert })

  assert.equal(second.ok, true)
  assert.equal(conversions, 1, 'a settled file reuses its cached PDF')

  // A new revision (bytes and mtime change) must not serve the stale PDF.
  fs.writeFileSync(source, 'PK-updated')

  const third = await renderOfficePdf(source, { cacheDir, convert })

  assert.equal(third.ok, true)
  assert.equal(conversions, 2)
})

test('renderOfficePdf reports a failed conversion and leaves no cache entry behind', async () => {
  const dir = tempDir()
  const source = path.join(dir, 'broken.xlsx')
  const cacheDir = path.join(dir, 'cache')

  fs.writeFileSync(source, 'not a workbook')

  const result = await renderOfficePdf(source, {
    cacheDir,
    convert: async () => {
      throw new Error('soffice exited with code 1')
    }
  })

  assert.deepEqual(result, { ok: false, reason: 'failed' })
  assert.equal(fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir).length : 0, 0)
})

test('renderOfficePdf refuses formats without a LibreOffice PDF layout', async () => {
  const dir = tempDir()
  const source = path.join(dir, 'notes.txt')

  fs.writeFileSync(source, 'hello')

  assert.deepEqual(await renderOfficePdf(source, { cacheDir: path.join(dir, 'cache') }), {
    ok: false,
    reason: 'unsupported'
  })
})
