// Raf — Windows masaüstü uygulaması (Electron).
// Derlenmiş web uygulamasını (dist/) "app://raf/" adresinden sunar. Bu adres standart ve güvenli
// bir origin olarak kaydedilir; böylece IndexedDB, localStorage ve postMessage origin kontrolleri
// tarayıcıdaki gibi çalışır. Belgeler yine sandbox'lı iframe'lerde açılır.
const { app, BrowserWindow, protocol, net, shell, Menu, session, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const SCHEME = 'app';
const HOST = 'raf';
const DIST = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
  },
]);

// Testler için ayrı veri klasörü
if (process.env.RAF_USER_DATA) app.setPath('userData', process.env.RAF_USER_DATA);

// Tek örnek: ikinci kez açılınca mevcut pencere öne gelir (ve .html dosyası iletilir)
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

// ---------------------------------------------------------------------------
// Dosya ile aç: komut satırında gelen .html/.htm/.zip dosyaları arayüze iletilir
// ---------------------------------------------------------------------------
const OPENABLE = /\.(html?|zip)$/i;
const MAX_FILE = 200 * 1024 * 1024;
let pendingFiles = [];
let rendererReady = false;

function filesFromArgv(argv) {
  return argv
    .filter((a) => a && !a.startsWith('-') && OPENABLE.test(a))
    .map((a) => path.resolve(a))
    .filter((p) => {
      try {
        const st = fs.statSync(p);
        return st.isFile() && st.size <= MAX_FILE;
      } catch {
        return false;
      }
    });
}

function deliverFiles(paths) {
  if (!paths.length) return;
  pendingFiles.push(...paths);
  flushFiles();
}

function flushFiles() {
  if (!win || !rendererReady || !pendingFiles.length) return;
  const files = pendingFiles.map((p) => ({ name: path.basename(p), data: fs.readFileSync(p) }));
  pendingFiles = [];
  win.webContents.send('raf:open-files', files);
}

ipcMain.on('raf:renderer-ready', (e) => {
  if (!win || e.sender !== win.webContents) return;
  rendererReady = true;
  flushFiles();
});

function isExternal(url) {
  return /^(https?:|mailto:|tel:)/i.test(url);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 360,
    minHeight: 480,
    title: 'Raf',
    backgroundColor: '#f6f1e7',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Yeni pencere istekleri (belge içindeki dış linkler dahil) varsayılan tarayıcıda açılır
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Ana pencere uygulama dışına gidemez
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) {
      e.preventDefault();
      if (isExternal(url)) shell.openExternal(url);
    }
  });

  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });
  win.loadURL(`${SCHEME}://${HOST}/index.html`);
}

app.on('second-instance', (_e, argv) => {
  deliverFiles(filesFromArgv(argv.slice(1)));
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  // dist/ içeriğini app://raf/ altından sun; dizin dışına çıkışı engelle
  protocol.handle(SCHEME, (req) => {
    const { host, pathname } = new URL(req.url);
    if (host !== HOST) return new Response('Bulunamadı', { status: 404 });
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('Yasak', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Kalıcı depolama izni ve indirme davranışı
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['clipboard-sanitized-write', 'fullscreen', 'persistent-storage', 'fileSystem'].includes(permission));
  });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Raf',
        submenu: [
          { label: 'Yeniden yükle', role: 'reload' },
          { label: 'Geliştirici araçları', role: 'toggleDevTools' },
          { type: 'separator' },
          { label: 'Tam ekran', role: 'togglefullscreen' },
          { label: 'Yakınlaştır', role: 'zoomIn' },
          { label: 'Uzaklaştır', role: 'zoomOut' },
          { label: 'Gerçek boyut', role: 'resetZoom' },
          { type: 'separator' },
          { label: 'Çıkış', role: 'quit' },
        ],
      },
      {
        label: 'Düzen',
        submenu: [
          { label: 'Geri al', role: 'undo' },
          { label: 'Yinele', role: 'redo' },
          { type: 'separator' },
          { label: 'Kes', role: 'cut' },
          { label: 'Kopyala', role: 'copy' },
          { label: 'Yapıştır', role: 'paste' },
          { label: 'Tümünü seç', role: 'selectAll' },
        ],
      },
    ]),
  );

  createWindow();
  deliverFiles(filesFromArgv(process.argv.slice(1)));
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
