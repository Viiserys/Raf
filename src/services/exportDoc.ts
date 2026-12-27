import type { ID } from '../core/types';
import { buildBridgeScript } from '../core/bridge/buildBridge';
import { renderDocument } from '../core/render';
import { safeFileName } from '../core/util';
import { getStorage } from '../storage';
import { downloadBlob } from '../platform/files';

/**
 * Belgeyi tüm varlıkları gömülü, bağımsız bir .html olarak üretir.
 * withState: kayıtlı durum da gömülür; dosya açılınca localStorage bu veriyle doldurulur.
 */
export async function buildStandaloneHtml(docId: ID, opts: { withState: boolean; versionId?: ID }): Promise<{ html: string; fileName: string }> {
  const st = getStorage();
  const doc = await st.getDocument(docId);
  if (!doc) throw new Error('Belge bulunamadı');
  const version = await st.getVersion(opts.versionId ?? doc.currentVersionId);
  if (!version) throw new Error('Sürüm bulunamadı');
  let headScript: string | undefined;
  if (opts.withState) {
    const ps = await st.getPageState(docId);
    headScript = buildBridgeScript({
      token: '',
      local: ps?.local ?? {},
      form: ps?.form ?? {},
      scrollY: ps?.scrollY ?? 0,
      formAutosave: doc.formAutosave,
      standalone: true,
    });
  }
  const html = await renderDocument(version.html, st, { headScript });
  return { html, fileName: safeFileName(doc.title) + '.html' };
}

export async function exportStandalone(docId: ID, withState: boolean) {
  const { html, fileName } = await buildStandaloneHtml(docId, { withState });
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
}
