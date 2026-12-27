import { describe, it, expect } from 'vitest';
import { SearchIndex } from '../../src/core/search';
import type { DocumentRecord } from '../../src/core/types';

const mk = (id: string, title: string, tags: string[] = []): DocumentRecord => ({
  id, title, tags, folderId: null, pinned: false, currentVersionId: 'v', createdAt: 0, updatedAt: 0, lastOpenedAt: null,
  sizeBytes: 0, offlineReady: true, missingAssets: [], formAutosave: false,
});

describe('arama', () => {
  it('başlık, etiket ve metinde Türkçe duyarlı arar', () => {
    const s = new SearchIndex();
    s.sync([mk('1', 'Işık ve Optik', ['fizik']), mk('2', 'Hücre Bölünmesi', ['biyoloji'])], new Map([['1', 'kırılma indisi'], ['2', 'mitoz mayoz']]));
    expect(s.search('isik').map((r) => r.id)).toEqual(['1']);
    expect(s.search('biyo').map((r) => r.id)).toEqual(['2']);
    expect(s.search('mitoz').map((r) => r.id)).toEqual(['2']);
    expect(s.search('kirilma').map((r) => r.id)).toEqual(['1']);
  });

  it('200 belgede 100 ms altında', () => {
    const s = new SearchIndex();
    const words = 'matematik fizik kimya biyoloji tarih coğrafya edebiyat felsefe türev integral limit vektör'.split(' ');
    const docs = Array.from({ length: 200 }, (_, i) => mk(String(i), `Ders notu ${i} ${words[i % words.length]}`, [words[(i * 7) % words.length]]));
    const texts = new Map(docs.map((d, i) => [d.id, Array.from({ length: 600 }, (_, j) => words[(i + j) % words.length]).join(' ')]));
    s.sync(docs, texts);
    const t0 = performance.now();
    for (const q of ['integral', 'kimya', 'ders 15', 'vekt']) s.search(q);
    expect((performance.now() - t0) / 4).toBeLessThan(100);
  });

  it('silinen belgeler indeksten çıkar', () => {
    const s = new SearchIndex();
    s.sync([mk('1', 'Alfa'), mk('2', 'Beta')], new Map());
    s.sync([mk('2', 'Beta')], new Map());
    expect(s.search('alfa')).toEqual([]);
    expect(s.size).toBe(1);
  });
});
