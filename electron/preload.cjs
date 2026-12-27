// Raf masaüstü köprüsü: yalnızca "dosya ile aç" için dar bir arayüz sunar.
// (contextIsolation + sandbox açık; sayfalara Node erişimi verilmez.)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rafDesktop', {
  /** Windows'ta çift tıklanan / "Birlikte aç → Raf" ile açılan dosyalar. */
  onOpenFiles(callback) {
    const handler = (_event, files) => callback(files);
    ipcRenderer.on('raf:open-files', handler);
    ipcRenderer.send('raf:renderer-ready');
    return () => ipcRenderer.removeListener('raf:open-files', handler);
  },
});
