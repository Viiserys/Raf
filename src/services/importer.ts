import JSZip from 'jszip';
import type { DocumentRecord, ID } from '../core/types';
import {
  ZIP_BASE,
  fetchLoader,
  snapshotHtml,
  type ResourceLoader,
  type SnapshotResult,
} from '../core/snapshot/snapshot';
import { mimeFromPath } from '../core/snapshot/resources';
import { getStorage } from '../storage';
import { addVersion, createDocument, findDuplicates } from './documents';

export interface ImportSource {
  kind: 'file' | 'paste' | 'url' | 'zip';
  /** Görüntülenecek ad (dosya adı ya da URL). */
  name: string;
  html: string;
  baseUrl: string | null;
  loader: ResourceLoader;
  sourceUrl?: string;
  fileName?: string;
}

export interface PreparedImport {
  source: ImportSource;
  result: SnapshotResult;
  title: string;
  duplicates: DocumentRecord[];
}

export class UrlImportError extends Error {
  constructor(message: string, readonly hint: string) {
    super(message);
  }
}

const stripExt = (name: string) => name.replace(/\.(html?|zip)$/i, '');

export function isHtmlFile(f: File) {
  return /\.html?$/i.test(f.name) || f.type === 'text/html';
}
export function isZipFile(f: File) {
  return /\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed';
}

async function readText(f: Blob): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  // <meta charset> farklıysa ona göre çöz
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048));
  const m = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  const enc = m?.[1]?.toLowerCase();
  try {
    return new TextDecoder(enc && enc !== 'utf-8' && enc !== 'utf8' ? enc : 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function sourcesFromFiles(files: File[]): Promise<{ sources: ImportSource[]; skipped: string[] }> {
  const sources: ImportSource[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (isZipFile(f)) {
      try {
        sources.push(...(await sourcesFromZip(f)));
      } catch (e) {
        skipped.push(`${f.name}: zip okunamadı (${e instanceof Error ? e.message : e})`);
      }
    } else if (isHtmlFile(f)) {
      sources.push({
        kind: 'file',
        name: f.name,
        html: await readText(f),
        baseUrl: null,
        loader: fetchLoader,
        fileName: f.name,
      });
    } else {
      skipped.push(`${f.name}: desteklenmeyen dosya türü`);
    }
  }
  return { sources, skipped };
}

/** .zip: index.html (ya da en sığ .html dosyaları) + göreli varlıklar. */
export async function sourcesFromZip(file: Blob & { name?: string }): Promise<ImportSource[]> {
  const zip = await JSZip.loadAsync(file);
  const entries = new Map<string, JSZip.JSZipObject>();
  zip.forEach((path, entry) => {
    if (!entry.dir && !path.startsWith('__MACOSX/')) entries.set(path.replace(/\\/g, '/'), entry);
  });
  const htmlPaths = Array.from(entries.keys()).filter((p) => /\.html?$/i.test(p));
  if (!htmlPaths.length) throw new Error('zip içinde .html dosyası yok');
  const depth = (p: string) => p.split('/').length;
  const indexes = htmlPaths.filter((p) => /(^|\/)index\.html?$/i.test(p)).sort((a, b) => depth(a) - depth(b));
  let chosen: string[];
  if (indexes.length) chosen = [indexes[0]];
  else {
    const min = Math.min(...htmlPaths.map(depth));
    chosen = htmlPaths.filter((p) => depth(p) === min);
  }

  const loader: ResourceLoader = async (absUrl) => {
    if (!absUrl.startsWith(ZIP_BASE)) return fetchLoader(absUrl);
    const path = decodeURIComponent(new URL(absUrl).pathname.slice(1));
    const entry = entries.get(path) ?? Array.from(entries).find(([k]) => k.toLowerCase() === path.toLowerCase())?.[1];
    if (!entry) throw new Error('zip içinde bulunamadı');
    return { bytes: await entry.async('uint8array'), mime: mimeFromPath(path) ?? null, finalUrl: absUrl };
  };

  const zipName = file.name ?? 'arsiv.zip';
  return Promise.all(
    chosen.map(async (p) => ({
      kind: 'zip' as const,
      name: chosen.length > 1 ? `${zipName} › ${p}` : zipName,
      html: await readText(await entries.get(p)!.async('blob')),
      baseUrl: ZIP_BASE + p.split('/').map(encodeURIComponent).join('/'),
      loader,
      fileName: chosen.length > 1 ? p : zipName,
    })),
  );
}

export function sourceFromPaste(html: string, name = 'Yapıştırılan sayfa'): ImportSource {
  return { kind: 'paste', name, html, baseUrl: null, loader: fetchLoader };
}

export async function sourceFromUrl(raw: string): Promise<ImportSource> {
  let url: URL;
  try {
    url = new URL(raw.trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    throw new UrlImportError('Geçerli bir http(s) adresi girin.', '');
  }
  const hint =
    'Bu site, tarayıcı uygulamalarının sayfasını doğrudan indirmesine izin vermiyor (CORS) ya da giriş gerektiriyor. ' +
    'Sayfayı tarayıcıda açın, Ctrl+S ile "Web sayfası, tamamı" ya da ".html" olarak kaydedin ve dosyayı Raf\'a sürükleyin.';
  let res: Response;
  try {
    res = await fetch(url.href, { mode: 'cors', credentials: 'omit' });
  } catch {
    throw new UrlImportError('Sayfa indirilemedi.', hint);
  }
  if (!res.ok) throw new UrlImportError(`Sayfa indirilemedi (HTTP ${res.status}).`, hint);
  const ct = res.headers.get('content-type') || '';
  if (ct && !/html|text\/plain|xml/i.test(ct)) throw new UrlImportError(`Bu adres bir HTML sayfası değil (${ct}).`, '');
  const html = await res.text();
  if (/<input[^>]+type=["']?password/i.test(html) && html.length < 20000)
    throw new UrlImportError('Sayfa bir giriş formu gibi görünüyor.', hint);
  return { kind: 'url', name: url.href, html, baseUrl: res.url || url.href, loader: fetchLoader, sourceUrl: url.href };
}

export async function prepareImport(
  source: ImportSource,
  onProgress?: (done: number, total: number) => void,
): Promise<PreparedImport> {
  const st = getStorage();
  const result = await snapshotHtml(source.html, {
    baseUrl: source.baseUrl,
    loader: source.loader,
    sink: { has: (h) => st.hasAsset(h), put: (a) => st.putAsset(a) },
    onProgress: (d, t) => onProgress?.(d, t),
    fallbackTitle: stripExt(source.fileName ?? source.name),
  });
  const title = result.title;
  const docs = await st.listDocuments();
  const duplicates = findDuplicates(docs, { title, sourceUrl: source.sourceUrl, fileName: source.fileName });
  return { source, result, title, duplicates };
}

export type ImportDecision = { kind: 'separate' } | { kind: 'new-version'; docId: ID };

export async function commitImport(p: PreparedImport, decision: ImportDecision, folderId: ID | null) {
  const common = {
    html: p.result.html,
    text: p.result.text,
    offlineReady: !p.result.needsNetwork,
    missingAssets: p.result.missing.map((m) => m.url),
  };
  if (decision.kind === 'new-version') {
    await addVersion(decision.docId, {
      ...common,
      note: `Yeniden içe aktarıldı (${p.source.name})`,
    });
    return decision.docId;
  }
  const doc = await createDocument({
    ...common,
    title: p.title,
    folderId,
    sourceUrl: p.source.sourceUrl,
    fileName: p.source.fileName,
  });
  return doc.id;
}
