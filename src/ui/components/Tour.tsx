import { useState } from 'react';
import { Icon } from './Icon';
import { SAMPLE_TODO_HTML } from '../../sample/todoSample';
import { createDocument } from '../../services/documents';
import { extractTextFromHtml } from '../../core/text';

export const SAMPLE_FILE_NAME = 'raf-ornek-calisma-listesi.html';

export async function createSampleDocument(): Promise<string> {
  const doc = await createDocument({
    title: 'Örnek: Çalışma Listem',
    html: SAMPLE_TODO_HTML,
    text: extractTextFromHtml(SAMPLE_TODO_HTML),
    folderId: null,
    fileName: SAMPLE_FILE_NAME,
    offlineReady: true,
    missingAssets: [],
    tags: ['örnek'],
  });
  return doc.id;
}

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: 'Raf\'a hoş geldiniz 👋',
    body: 'Bu, kendi HTML sayfalarınızı ders notu gibi sakladığınız kişisel kitaplığınız. Her şey bu cihazda durur; internet gerekmez.',
  },
  {
    title: 'Sayfa sizin için hatırlar',
    body: 'Soldaki örnek sayfaya birkaç madde ekleyin ve işaretleyin. Sayfanın localStorage verisi bu sayfaya özel olarak otomatik kaydedilir — üstte "Kaydedildi ✓" görürsünüz.',
  },
  {
    title: 'Kapatın, yeniden açın',
    body: 'Esc ile kitaplığa dönüp sayfayı tekrar açın ya da uygulamayı tamamen kapatın. Maddeleriniz yerinde olacak.',
  },
  {
    title: 'Kendi sayfalarınızı ekleyin',
    body: '.html dosyalarını kitaplığa sürükleyin (Ctrl+O). CDN\'den yüklenen kütüphaneler bile indirilip saklanır, böylece sayfa internetsiz açılır. Notlar ve sürümler üst çubukta.',
  },
];

export function Tour({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i];
  return (
    <div
      className="anim-in absolute bottom-4 right-4 z-30 w-[min(360px,calc(100%-2rem))] rounded-2xl border border-ink/10 bg-paper p-4 shadow-2xl dark:border-white/10 dark:bg-night-2"
      role="dialog"
      aria-label="Nasıl çalışır"
      data-testid="tour"
    >
      <div className="mb-1 flex items-center gap-2">
        <Icon name="sparkle" size={16} className="text-wood dark:text-amber" />
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft dark:text-cream-soft">
          Nasıl çalışır · {i + 1}/{STEPS.length}
        </span>
        <button className="icon-btn ml-auto !h-7 !w-7" aria-label="Turu kapat" onClick={onDone}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <h3 className="font-serif text-lg font-semibold">{s.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft dark:text-cream-soft">{s.body}</p>
      <div className="mt-3 flex items-center gap-1.5">
        {STEPS.map((_, j) => (
          <span key={j} className={`h-1.5 rounded-full transition-all ${j === i ? 'w-5 bg-wood dark:bg-amber' : 'w-1.5 bg-ink/20 dark:bg-white/20'}`} />
        ))}
        <div className="ml-auto flex gap-1.5">
          {i > 0 && (
            <button className="btn-ghost !py-1 text-xs" onClick={() => setI(i - 1)}>
              Geri
            </button>
          )}
          <button className="btn-primary !py-1 text-xs" onClick={() => (i < STEPS.length - 1 ? setI(i + 1) : onDone())}>
            {i < STEPS.length - 1 ? 'İleri' : 'Anladım'}
          </button>
        </div>
      </div>
    </div>
  );
}
