import { describe, it, expect, beforeEach } from 'vitest';
import { DexieAdapter, RafDB } from '../../src/storage/dexie/DexieAdapter';
import { setStorage } from '../../src/storage';
import { StudyTimer, IDLE_MS, formatDuration, totalsByDoc, dayKey } from '../../src/services/studyTimer';
import { buildBackupZip, parseBackupZip } from '../../src/backup/zipBackup';
import { createDocument } from '../../src/services/documents';

let n = 0;
let a: DexieAdapter;
beforeEach(() => {
  a = new DexieAdapter(new RafDB('study-' + n++));
  setStorage(a);
});

describe('çalışma süresi', () => {
  it('etkin süreyi sayar, 5 dk etkinlik yoksa durur', async () => {
    let t = 1_000_000;
    const timer = new StudyTimer('d1', () => t);
    (timer as any).lastTick = (timer as any).lastActivity = t;
    for (let i = 0; i < 12; i++) {
      t += 5000;
      timer.step();
    } // 60 sn (son etkinlikten bu yana)
    for (let i = 0; i < (IDLE_MS + 120_000) / 5000; i++) {
      t += 5000;
      timer.step();
    } // 5 dk sonrasında boşta: yalnızca ilk 5 dk sayılır
    await timer.flush();
    const logs = await a.listStudy();
    expect(logs).toHaveLength(1);
    expect(logs[0].seconds).toBe(IDLE_MS / 1000); // son etkinlikten sonraki 5 dk sayılır, sonrası değil
    expect(logs[0].docId).toBe('d1');
    timer.activity();
    t += 5000;
    timer.step();
    await timer.flush();
    expect((await a.listStudy())[0].seconds).toBe(5 + IDLE_MS / 1000);
  });

  it('uyku sonrası uzun boşluk sayılmaz', async () => {
    let t = 0;
    const timer = new StudyTimer('d1', () => t);
    (timer as any).lastTick = (timer as any).lastActivity = 0;
    t = 3 * 3600_000;
    timer.activity();
    timer.step();
    await timer.flush();
    expect((await a.listStudy())[0].seconds).toBe(15);
  });

  it('biçimlendirme ve toplama', () => {
    expect(formatDuration(30)).toBe('1 dk’dan az');
    expect(formatDuration(25 * 60)).toBe('25 dk');
    expect(formatDuration(125 * 60)).toBe('2 sa 5 dk');
    const m = totalsByDoc([
      { id: '1', deviceId: 'a', docId: 'x', day: '2026-01-01', seconds: 60, updatedAt: 0 },
      { id: '2', deviceId: 'b', docId: 'x', day: '2026-01-01', seconds: 30, updatedAt: 0 },
    ]);
    expect(m.get('x')).toBe(90);
  });

  it('yedekte korunur, belge silinince silinir', async () => {
    const doc = await createDocument({ title: 'A', html: '<p>a</p>', text: 'a', folderId: null, offlineReady: true, missingAssets: [] });
    await a.putStudy({ id: `c|${doc.id}|${dayKey()}`, deviceId: 'c', docId: doc.id, day: dayKey(), seconds: 120, updatedAt: 1 });
    const zip = await buildBackupZip(a);
    await a.clearAll();
    await a.importAll(await parseBackupZip(zip), 'replace');
    expect((await a.listStudy())[0].seconds).toBe(120);
    await a.deleteDocument(doc.id);
    expect(await a.listStudy()).toHaveLength(0);
  });
});
