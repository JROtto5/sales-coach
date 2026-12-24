// A small Mac window around the web app. The speech model runs inside it; calls are saved to the same account.
const { app, BrowserWindow, Menu, desktopCapturer, dialog, session, shell, systemPreferences } = require('electron')
const HOME = 'https://sales-coach-sandy.vercel.app/', ORIGIN = new URL(HOME).origin
const ours = url => { try { return new URL(url).origin === ORIGIN } catch { return false } }
let win

async function open() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 420, minHeight: 600, title: 'Sales Coach', backgroundColor: '#111113', webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} SalesCoachMac/${app.getVersion()}`)
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) e.preventDefault() })
  win.webContents.on('will-prevent-unload', e => { if (dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Keep the call', 'Leave'], message: 'This call is still running.', detail: 'Leave without saving it?' }) === 1) e.preventDefault() })
  win.webContents.on('did-fail-load', async (_e, code, _d, url, main) => {
    if (!main || code === -3) return
    const { response } = await dialog.showMessageBox(win, { message: 'Sales Coach needs the internet to open.', buttons: ['Try again', 'Quit'] })
    if (response === 0) win.loadURL(HOME); else app.quit()
  })
  await win.loadURL(HOME).catch(() => {})
}

app.whenReady().then(async () => {
  const s = session.defaultSession, allowed = new Set(['media', 'display-capture', 'screen-wake-lock', 'clipboard-sanitized-write'])
  s.setPermissionRequestHandler((wc, p, ok) => ok(allowed.has(p) && ours(wc.getURL())))
  s.setPermissionCheckHandler((_wc, p, origin) => allowed.has(p) && ours(origin))
  // "Also hear the call from this Mac": the sound the Mac is playing, with no picture kept.
  s.setDisplayMediaRequestHandler(async (_req, done) => { try { const [screen] = await desktopCapturer.getSources({ types: ['screen'] }); done({ video: screen, audio: 'loopback' }) } catch { done({}) } })
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]))
  if (process.platform === 'darwin' && !process.env.SC_TEST) await systemPreferences.askForMediaAccess('microphone').catch(() => false)
  await open()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open() })
})
app.on('window-all-closed', () => app.quit())
