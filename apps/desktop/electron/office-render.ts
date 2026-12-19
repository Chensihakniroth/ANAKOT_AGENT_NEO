import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** Formats LibreOffice renders: both are OOXML packages with a faithful PDF export. */
export const OFFICE_RENDER_EXTENSIONS = new Set(['.docx', '.xlsx'])

const RENDER_TIMEOUT_MS = 120_000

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

/** Content key for one source revision, so an edited file re-renders and a settled one never redoes the work. */
function revisionKey(sourcePath: string, stat: fs.Stats) {
  return createHash('sha1')
    .update(`${fs.realpathSync(sourcePath)}\0${stat.size}\0${stat.mtimeMs}`)
    .digest('hex')
}

function dataUrlFor(filePath: string) {
  return `data:application/pdf;base64,${fs.readFileSync(filePath).toString('base64')}`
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
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        sourcePath
      ],
      { stdio: 'ignore', windowsHide: true }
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

  const cached = path.join(deps.cacheDir, `${revisionKey(sourcePath, stat)}.pdf`)

  if (fs.existsSync(cached)) {
    return { dataUrl: dataUrlFor(cached), ok: true }
  }

  const soffice = deps.convert ? '' : deps.soffice === undefined ? findSoffice() : deps.soffice

  if (!deps.convert && !soffice) {
    return { ok: false, reason: 'missing-soffice' }
  }

  let bytes: Buffer

  try {
    bytes = await convertToPdf(sourcePath, deps, soffice ?? '')
  } catch {
    return { ok: false, reason: 'failed' }
  }

  try {
    fs.mkdirSync(deps.cacheDir, { recursive: true })
    fs.writeFileSync(cached, bytes)
  } catch {
    return { ok: false, reason: 'failed' }
  }

  return { dataUrl: `data:application/pdf;base64,${bytes.toString('base64')}`, ok: true }
}
