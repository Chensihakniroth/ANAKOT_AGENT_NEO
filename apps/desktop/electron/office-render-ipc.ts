import path from 'node:path'

import { app, ipcMain } from 'electron'

import { resolveIpcFileReadPath } from './local-read-path'
import { type OfficePdfRender, renderOfficePdf } from './office-render'
/**
 * `anakot:renderOfficePdf` — the preview pane asks the machine to lay a
 * .docx/.xlsx out through LibreOffice and hand back a `data:` PDF URL. The
 * renderer keeps its own Office renderer for when this answers `ok: false`
 * (no LibreOffice here, a remote backend, or a file LibreOffice rejects).
 */
export function registerOfficeRenderIpc(): void {
  ipcMain.handle('anakot:renderOfficePdf', async (_event, filePath: unknown): Promise<OfficePdfRender> => {
    if (typeof filePath !== 'string' || !filePath) {
      return { ok: false, reason: 'failed' }
    }

    // A per-install cache: the same PDF is reused across windows and sessions.
    const cacheDir = path.join(app.getPath('userData'), 'office-preview-cache')

    return renderOfficePdf(resolveIpcFileReadPath(filePath), { cacheDir })
  })
}
