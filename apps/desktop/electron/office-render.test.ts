import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, test } from 'vitest'

import { findSoffice, renderOfficePdf, sofficeEnv } from './office-render'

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

test('re-renders when LibreOffice itself changes, not just the document', async () => {
  const dir = tempDir()
  const source = path.join(dir, 'report.docx')
  const soffice = path.join(dir, 'soffice-bin')
  const cacheDir = path.join(dir, 'cache')
  let conversions = 0

  fs.writeFileSync(source, 'PK')
  fs.writeFileSync(soffice, 'libreoffice 24.8')

  const convert = async (sourcePath: string, outDir: string) => {
    conversions += 1
    fs.writeFileSync(path.join(outDir, `${path.parse(sourcePath).name}.pdf`), '%PDF-1.4 v' + conversions)
  }

  const deps = { cacheDir, convert, soffice }

  assert.equal((await renderOfficePdf(source, deps)).ok, true)

  // Same file, same mtime: the cached PDF is reused.
  assert.equal((await renderOfficePdf(source, deps)).ok, true)
  assert.equal(conversions, 1)

  // A LibreOffice upgrade (new bytes/mtime) must invalidate the cached layout.
  fs.writeFileSync(soffice, 'libreoffice 25.2 (upgraded)')
  const upgraded = new Date(Date.now() + 5000)

  fs.utimesSync(soffice, upgraded, upgraded)

  const afterUpgrade = await renderOfficePdf(source, deps)

  assert.equal(afterUpgrade.ok, true)
  assert.equal(afterUpgrade.ok && Buffer.from(afterUpgrade.dataUrl.split(',')[1], 'base64').toString(), '%PDF-1.4 v2')
  assert.equal(conversions, 2)
})

test('prunes the oldest cached PDFs once the cache passes its budget', async () => {
  const dir = tempDir()
  const cacheDir = path.join(dir, 'cache')

  fs.mkdirSync(cacheDir, { recursive: true })
  // Two stale renders, older than anything this run will write.
  for (const [name, age] of [
    ['old-a.pdf', 3],
    ['old-b.pdf', 2]
  ] as const) {
    const file = path.join(cacheDir, name)

    fs.writeFileSync(file, Buffer.alloc(64, 1))
    const when = new Date(Date.now() - age * 60_000)

    fs.utimesSync(file, when, when)
  }

  const source = path.join(dir, 'report.docx')

  fs.writeFileSync(source, 'PK')

  const result = await renderOfficePdf(source, {
    cacheDir,
    convert: async (sourcePath, outDir) => {
      fs.writeFileSync(path.join(outDir, `${path.parse(sourcePath).name}.pdf`), Buffer.alloc(64, 2))
    },
    maxCacheBytes: 130
  })

  assert.equal(result.ok, true)

  const left = fs.readdirSync(cacheDir).sort()

  assert.equal(left.length, 2, 'only the newest render and one older entry fit in 130 bytes')
  assert.ok(!left.includes('old-a.pdf'), 'the oldest entry is evicted first')
})

test('disables LibreOffice printer probing, which stalls on an unreachable printer', () => {
  const env = sofficeEnv({ PATH: '/usr/bin' })

  assert.equal(env.SAL_DISABLE_DEFAULTPRINTER, '1')
  assert.equal(env.SAL_DISABLE_PRINTERLIST, '1')
  assert.equal(env.PATH, '/usr/bin')
})
