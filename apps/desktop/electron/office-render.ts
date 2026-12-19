import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** Formats LibreOffice renders: both are OOXML packages with a faithful PDF export. */
export const OFFICE_RENDER_EXTENSIONS = new Set(['.docx', '.xlsx'])

const RENDER_TIMEOUT_MS = 120_000

/**
 * LibreOffice probes the system printer when it opens a document, and on a
 * machine whose default printer is an unreachable network printer that probe
 * blocks on the print spooler for ~50 s per file (and pops the "Please wait
 * for printer connection" dialog — LibreOffice bug 42673). Neither flag costs
 * the preview anything: a PDF export never prints.
 */
export const SOFFICE_ENV_FLAGS: Record<string, string> = {
  SAL_DISABLE_DEFAULTPRINTER: '1',
  SAL_DISABLE_PRINTERLIST: '1'
}
/** Room for a few dozen real documents; the cache is a convenience, not an archive. */
const MAX_CACHE_BYTES = 256 * 1024 * 1024
/** LibreOffice is heavy: two conversions at once is plenty for a preview pane. */
const MAX_CONCURRENT_RENDERS = 2

let activeRenders = 0
const renderWaiters: (() => void)[] = []

async function acquireRenderSlot(): Promise<void> {
  if (activeRenders < MAX_CONCURRENT_RENDERS) {
    activeRenders += 1

    return
  }

  // The releasing call hands its slot straight over, so the count never dips.
  await new Promise<void>(resolve => renderWaiters.push(resolve))
}

function releaseRenderSlot(): void {
  const next = renderWaiters.shift()

  if (next) {
    next()
  } else {
    activeRenders -= 1
  }
}

export type OfficePdfRender =
  | { dataUrl: string; ok: true }
  | { ok: false; reason: 'failed' | 'missing-soffice' | 'unsupported' }

export type OfficeRenderDeps = {
  /** Where converted PDFs are cached; one file per source revision. */
  cacheDir: string
  /** Converter override for tests: writes `<stem>.pdf` into `outDir`. */
  convert?: (sourcePath: string, outDir: string) => Promise<void>
  /** Absolute soffice path, or null to skip conversion. */
  soffice?: null | string
  /** Cache budget; the oldest PDFs are evicted past it. */
  maxCacheBytes?: number
}

/**
 * The soffice binary for this machine: an explicit override wins, then the
 * platform's install locations, then anything on PATH. Null means the machine
 * has no LibreOffice, and the caller falls back to the in-app Office renderer.
 */
export function findSoffice(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (candidate: string) => boolean = fs.existsSync
): null | string {
  const explicit = env.ANAKOT_SOFFICE_PATH

  if (explicit && exists(explicit)) {
    return explicit
  }

  const roots =
    platform === 'win32'
      ? [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']
      : platform === 'darwin'
        ? ['/Applications']
        : ['/usr', '/usr/local', '/opt']

  const join = platform === 'win32' ? path.win32.join : path.posix.join

  const candidates = roots
    .filter((root): root is string => Boolean(root))
    .flatMap(root =>
      platform === 'darwin'
        ? [join(root, 'LibreOffice.app/Contents/MacOS/soffice')]
        : platform === 'win32'
          ? [join(root, 'LibreOffice', 'program', 'soffice.exe')]
          : [
              join(root, 'bin', 'soffice'),
              join(root, 'bin', 'libreoffice'),
              join(root, 'libreoffice', 'program', 'soffice')
            ]
    )

  for (const candidate of candidates) {
    if (exists(candidate)) {
      return candidate
    }
  }

  const names = platform === 'win32' ? ['soffice.exe', 'soffice'] : ['soffice', 'libreoffice']
  const pathDirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)

  for (const dir of pathDirs) {
    for (const name of names) {
      const candidate = join(dir, name)

      if (exists(candidate)) {
        return candidate
      }
    }
  }

  return null
}

/** Changes when LibreOffice itself is updated, so a new layout never serves an old PDF. */
function sofficeStamp(soffice: string | null): string {
  if (!soffice) {
    return 'none'
  }

  try {
    const stat = fs.statSync(soffice)

    return `${stat.size}:${stat.mtimeMs}`
  } catch {
    return 'unknown'
  }
}

/** Content key for one source revision + renderer build, so an edited file or a
 *  newer LibreOffice re-renders and a settled one never redoes the work. */
function revisionKey(sourcePath: string, stat: fs.Stats, stamp: string) {
  return createHash('sha1')
    .update(`${fs.realpathSync(sourcePath)}\0${stat.size}\0${stat.mtimeMs}\0${stamp}`)
    .digest('hex')
}

/** Drop the oldest cached PDFs past the budget: previews are revisitable, disk is finite. */
function pruneCache(cacheDir: string, keep: string, maxBytes: number): void {
  let entries: { at: number; file: string; size: number }[]

  try {
    entries = fs
      .readdirSync(cacheDir)
      .filter(name => name.endsWith('.pdf'))
      .map(name => {
        const file = path.join(cacheDir, name)
        const stat = fs.statSync(file)

        return { at: stat.mtimeMs, file, size: stat.size }
      })
      .sort((left, right) => left.at - right.at)
  } catch {
    return
  }

  let total = entries.reduce((sum, entry) => sum + entry.size, 0)

  for (const entry of entries) {
    if (total <= maxBytes) {
      return
    }

    if (entry.file === keep) {
      continue
    }

    try {
      fs.rmSync(entry.file, { force: true })
      total -= entry.size
    } catch {
      // A file another window is reading stays until the next prune.
    }
  }
}

function dataUrlFor(filePath: string) {
  return `data:application/pdf;base64,${fs.readFileSync(filePath).toString('base64')}`
}

/** The child environment for a headless LibreOffice run (printer probing off). */
export function sofficeEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...base, ...SOFFICE_ENV_FLAGS }
}

function runSoffice(soffice: string, sourcePath: string, outDir: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // A throwaway profile per run: two conversions sharing one UserInstallation
    // block each other, and the cache dir must not gain a LibreOffice profile.
    const profileDir = path.join(outDir, 'lo-profile')

    const child = spawn(
      soffice,
      [
        '--headless',
        '--norestore',
        '--nolockcheck',
        '--nodefault',
        '--nofirststartwizard',
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        sourcePath
      ],
      { env: sofficeEnv(), stdio: 'ignore', windowsHide: true }
    )

    const timer = setTimeout(() => {
      child.kill()

      reject(new Error(`soffice timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    child.on('error', error => {
      clearTimeout(timer)

      reject(error)
    })

    child.on('exit', code => {
      clearTimeout(timer)

      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`soffice exited with code ${code ?? 'null'}`))
      }
    })
  })
}

async function convertToPdf(sourcePath: string, deps: OfficeRenderDeps, soffice: string) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anakot-office-render-'))

  try {
    if (deps.convert) {
      await deps.convert(sourcePath, outDir)
    } else {
      await runSoffice(soffice, sourcePath, outDir, RENDER_TIMEOUT_MS)
    }

    const produced = path.join(outDir, `${path.parse(sourcePath).name}.pdf`)

    if (!fs.existsSync(produced)) {
      throw new Error('soffice produced no PDF')
    }

    return fs.readFileSync(produced)
  } finally {
    // The bytes are already in hand, so a failed or partial run leaves no debris.
    fs.rmSync(outDir, { force: true, recursive: true })
  }
}

/**
 * Render a .docx/.xlsx exactly as LibreOffice lays it out, as a `data:` PDF URL
 * the preview pane hands to Chromium's PDF viewer. Cached per file revision.
 */
export async function renderOfficePdf(sourcePath: string, deps: OfficeRenderDeps): Promise<OfficePdfRender> {
  const ext = path.extname(sourcePath).toLowerCase()

  if (!OFFICE_RENDER_EXTENSIONS.has(ext)) {
    return { ok: false, reason: 'unsupported' }
  }

  let stat: fs.Stats

  try {
    stat = fs.statSync(sourcePath)
  } catch {
    return { ok: false, reason: 'failed' }
  }

  // The binary is only needed for a real conversion, but a provided one always
  // names the renderer whose layout the cache was made with.
  const soffice = deps.soffice === undefined ? (deps.convert ? null : findSoffice()) : deps.soffice

  if (!deps.convert && !soffice) {
    return { ok: false, reason: 'missing-soffice' }
  }

  const cached = path.join(deps.cacheDir, `${revisionKey(sourcePath, stat, sofficeStamp(soffice))}.pdf`)

  if (fs.existsSync(cached)) {
    try {
      // A hit counts as a use, so the eviction order stays least-recently-opened.
      fs.utimesSync(cached, new Date(), new Date())
    } catch {
      // Best effort: the bytes are what the caller needs.
    }

    return { dataUrl: dataUrlFor(cached), ok: true }
  }

  let bytes: Buffer

  await acquireRenderSlot()

  try {
    bytes = await convertToPdf(sourcePath, deps, soffice ?? '')
  } catch {
    return { ok: false, reason: 'failed' }
  } finally {
    releaseRenderSlot()
  }

  try {
    fs.mkdirSync(deps.cacheDir, { recursive: true })
    fs.writeFileSync(cached, bytes)
    pruneCache(deps.cacheDir, cached, deps.maxCacheBytes ?? MAX_CACHE_BYTES)
  } catch {
    return { ok: false, reason: 'failed' }
  }

  return { dataUrl: `data:application/pdf;base64,${bytes.toString('base64')}`, ok: true }
}
