import { BrowserWindow, ipcMain, webContents } from 'electron'

import { registerOfficeRenderIpc } from './office-render-ipc'
import { notePreviewGuestHidden } from './preview-guest-offscreen'
import { beginPreviewGuestActivity, endPreviewGuestActivity, executePreviewGuestScript } from './preview-guest-throttle'

export function registerPreviewGuestIpc(holdWindow: (owner: BrowserWindow) => () => void): void {
  // The preview surface's own file readers register alongside its guest control:
  // one entry point keeps the IPC surface discoverable from a single place.
  registerOfficeRenderIpc()

  // Kept-alive, off-screen pages must not receive focused-guest gestures.
  ipcMain.on('anakot:preview-guest-hidden', (event, payload) => {
    notePreviewGuestHidden(event.sender, webContents.fromId(Number(payload?.webContentsId)), Boolean(payload?.hidden))
  })

  ipcMain.handle('anakot:preview-guest-activity:begin', (event, webContentsId: unknown) => {
    if (!Number.isSafeInteger(webContentsId)) {
      throw new Error('Invalid preview guest')
    }

    const owner = BrowserWindow.fromWebContents(event.sender)

    if (!owner) {
      throw new Error('Preview owner window is unavailable')
    }

    return beginPreviewGuestActivity(event.sender, webContents.fromId(webContentsId as number) ?? undefined, () =>
      holdWindow(owner)
    )
  })

  ipcMain.handle('anakot:preview-guest-activity:end', (event, token: unknown) => {
    if (Number.isSafeInteger(token)) {
      endPreviewGuestActivity(event.sender, token as number)
    }
  })

  ipcMain.handle('anakot:preview-guest-activity:script', (event, token: unknown, code: unknown) => {
    if (!Number.isSafeInteger(token) || typeof code !== 'string') {
      throw new Error('Invalid preview script request')
    }

    return executePreviewGuestScript(event.sender, token as number, code)
  })
}
