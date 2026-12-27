import { useMemo } from 'react';
import { getStorage } from '../../storage';
import { dayKey, formatDuration } from '../../services/studyTimer';
import { backToLibrary, href } from '../router';
import { useLive } from '../hooks/useLive';
import { Icon } from '../components/Icon';

const DAYS = 14;

function lastDays(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    out.push(dayKey(x));
  }
  return out;
}

function weekStart(): string {
  const d = new Date();
  const dow = (d.getDay() + 6) % 7; // Pazartesi = 0
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow));
}

const dayLabel = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric' });
};

/** Çalışma süresi özeti: bugün, bu hafta, seri, son 14 gün, derslere ve belgelere göre. */
export function StatsPage() {
  const logs = useLive(() => getStorage().listStudy(), [], ['study']);
  const docs = useLive(() => getStorage().listDocuments(), [], ['documents']);
  const folders = useLive(() => getStorage().listFolders(), [], ['folders']);

  const s = useMemo(() => {
    const L = logs ?? [];
    const byDay = new Map<string, number>();
    L.forEach((l) => byDay.set(l.day, (byDay.get(l.day) ?? 0) + l.seconds));
    const today = dayKey();
    const ws = weekStart();
    const week = L.filter((l) => l.day >= ws);
    const sum = (arr: typeof L) => arr.reduce((a, l) => a + l.seconds, 0);
    // Seri: bugünden (bugün çalışılmadıysa dünden) geriye kesintisiz çalışılan günler (en az 1 dk)
    let streak = 0;
    const d = new Date();
    if ((byDay.get(today) ?? 0) < 60) d.setDate(d.getDate() - 1);
    while ((byDay.get(dayKey(d)) ?? 0) >= 60) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    const docMap = new Map((docs ?? []).map((x) => [x.id, x]));
    const folderMap = new Map((folders ?? []).map((f) => [f.id, f]));
    const perDoc = new Map<string, { week: number; all: number }>();
    L.forEach((l) => {
      const c = perDoc.get(l.docId) ?? { week: 0, all: 0 };
      c.all += l.seconds;
      if (l.day >= ws) c.week += l.seconds;
      perDoc.set(l.docId, c);
    });
    const perFolder = new Map<string, { name: string; emoji: string; color: string; week: number; all: number }>();
    perDoc.forEach((v, docId) => {
      const doc = docMap.get(docId);
      if (!doc) return;
      const f = doc.folderId ? folderMap.get(doc.folderId) : undefined;
      const key = f?.id ?? '_';
      const c = perFolder.get(key) ?? { name: f?.name ?? 'Derssiz', emoji: f?.emoji ?? '📥', color: f?.color ?? '#8a7a68', week: 0, all: 0 };
      c.week += v.week;
      c.all += v.all;
      perFolder.set(key, c);
    });
    return {
      today: byDay.get(today) ?? 0,
      week: sum(week),
      all: sum(L),
      streak,
      days: lastDays(DAYS).map((k) => ({ k, sec: byDay.get(k) ?? 0, today: k === today })),
      docs: Array.from(perDoc, ([id, v]) => ({ doc: docMap.get(id), ...v }))
        .filter((x) => x.doc)
        .sort((a, b) => b.week - a.week || b.all - a.all)
        .slice(0, 12),
      folders: Array.from(perFolder.values()).sort((a, b) => b.week - a.week || b.all - a.all),
    };
  }, [logs, docs, folders]);

  const maxDay = Math.max(60, ...s.days.map((d) => d.sec));
  const maxDoc = Math.max(60, ...s.docs.map((d) => d.all));
  const maxFolder = Math.max(60, ...s.folders.map((f) => f.all));
  const empty = logs !== undefined && logs.length === 0;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-ink/10 px-2 dark:border-white/10">
        <button className="btn-ghost !px-2" onClick={backToLibrary} aria-label="Kitaplığa dön">
          <Icon name="back" /> <span className="hidden sm:inline">Kitaplık</span>
        </button>
        <h1 className="font-serif text-lg font-semibold">Çalışma</h1>
      </header>
      <div className="scroll-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-5 px-4 py-6" data-testid="stats-page">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['Bugün', formatDuration(s.today), 'stat-today'],
                ['Bu hafta', formatDuration(s.week), 'stat-week'],
                ['Toplam', formatDuration(s.all), 'stat-all'],
                ['Seri', `${s.streak} gün`, 'stat-streak'],
              ] as const
            ).map(([label, value, id]) => (
              <div key={id} className="panel p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-ink-soft dark:text-cream-soft">{label}</div>
                <div className="mt-1 font-serif text-2xl font-semibold" data-testid={id}>
                  {value}
                </div>
              </div>
            ))}
          </div>

          {empty && (
            <p className="panel p-4 text-sm text-ink-soft dark:text-cream-soft">
              Henüz kayıtlı çalışma yok. Bir belge açıp kullandığınızda süre kendiliğinden sayılır; 5 dakika hiçbir şeye dokunmazsanız ya da pencere arka plandaysa sayaç durur.
            </p>
          )}

          <section className="panel p-5">
            <h2 className="mb-4 font-serif text-lg font-semibold">Son {DAYS} gün</h2>
            <div className="flex h-40 items-end gap-1.5" data-testid="stats-days">
              {s.days.map((d) => (
                <div key={d.k} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${dayLabel(d.k)}: ${formatDuration(d.sec)}`}>
                  <div
                    className={`w-full rounded-t-md ${d.today ? 'bg-wood dark:bg-amber' : 'bg-wood/40 dark:bg-amber/40'}`}
                    style={{ height: `${d.sec ? Math.max(4, (d.sec / maxDay) * 100) : 0}%` }}
                  />
                  <span className={`text-[10px] ${d.today ? 'font-bold' : 'text-ink-soft dark:text-cream-soft'}`}>{dayLabel(d.k).split(' ')[0]}</span>
                </div>
              ))}
            </div>
          </section>

          {s.folders.length > 0 && (
            <section className="panel p-5">
              <h2 className="mb-3 font-serif text-lg font-semibold">Derslere göre</h2>
              <ul className="space-y-2.5">
                {s.folders.map((f) => (
                  <li key={f.name} className="text-sm">
                    <div className="mb-1 flex justify-between gap-2">
                      <span className="truncate">
                        {f.emoji} {f.name}
                      </span>
                      <span className="shrink-0 text-ink-soft dark:text-cream-soft">
                        bu hafta {formatDuration(f.week)} · toplam {formatDuration(f.all)}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                      <div className="h-full rounded-full" style={{ width: `${(f.all / maxFolder) * 100}%`, background: f.color }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {s.docs.length > 0 && (
            <section className="panel p-5">
              <h2 className="mb-3 font-serif text-lg font-semibold">Belgelere göre</h2>
              <ul className="space-y-2.5" data-testid="stats-docs">
                {s.docs.map(({ doc, week, all }) => (
                  <li key={doc!.id} className="text-sm">
                    <div className="mb-1 flex justify-between gap-2">
                      <a className="truncate hover:underline" href={href({ name: 'doc', id: doc!.id })}>
                        {doc!.emoji ?? '📄'} {doc!.title}
                      </a>
                      <span className="shrink-0 text-ink-soft dark:text-cream-soft">
                        bu hafta {formatDuration(week)} · toplam {formatDuration(all)}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                      <div className="h-full rounded-full bg-wood dark:bg-amber" style={{ width: `${(all / maxDoc) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-center text-xs text-ink-soft dark:text-cream-soft">
            Süre, belge açıkken ve kullanılırken sayılır.
          </p>
        </div>
      </div>
    </div>
  );
}
