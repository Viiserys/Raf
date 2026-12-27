/**
 * Platforma özgü dosya işlemleri.
 * - Tarayıcı / Windows (Electron): <a download> ile indirme (Electron "Farklı kaydet" penceresi açar).
 * - Android (Capacitor): WebView blob indirmelerini desteklemez; dosya önbelleğe yazılıp
 *   paylaşım menüsü açılır (Drive'a, Dosyalar'a kaydet, e-postayla gönder…).
 */
import { bytesToBase64 } from '../core/util';

export const isNativeApp = () => !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

export async function downloadBlob(blob: Blob, fileName: string) {
  if (isNativeApp()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const data = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
    const res = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache, recursive: true });
    try {
      await Share.share({ title: fileName, files: [res.uri], dialogTitle: 'Kaydet ya da paylaş' });
    } catch {
      /* kullanıcı paylaşımı kapattı */
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
