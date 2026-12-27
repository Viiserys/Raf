import { describe, it, expect, vi, afterEach } from 'vitest';
import { StateSession, type SaveStatus } from '../../src/services/stateSession';
import type { StorageAdapter } from '../../src/storage/StorageAdapter';

function fakeStorage() {
  const puts: any[] = [];
  return { puts, adapter: { putPageState: async (s: any) => void puts.push(s) } as unknown as StorageAdapter };
}

afterEach(() => vi.useRealTimers());

describe('StateSession (300 ms debounce ile kayıt)', () => {
  it('ardışık yazmaları tek kayıtta birleştirir', async () => {
    vi.useFakeTimers();
    const { puts, adapter } = fakeStorage();
    const statuses: SaveStatus[] = [];
    const s = new StateSession(adapter, 'd1', undefined, (x) => statuses.push(x));
    s.apply({ type: 'raf:storage', op: 'set', key: 'a', value: '1' });
    s.apply({ type: 'raf:storage', op: 'set', key: 'b', value: '2' });
    s.apply({ type: 'raf:form', key: '#x', value: 'y' });
    s.apply({ type: 'raf:scroll', y: 300 });
    expect(puts).toHaveLength(0);
    expect(statuses.at(-1)).toBe('saving');
    await vi.advanceTimersByTimeAsync(299);
    expect(puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2);
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ docId: 'd1', local: { a: '1', b: '2' }, form: { '#x': 'y' }, scrollY: 300 });
    expect(statuses.at(-1)).toBe('saved');
  });

  it('flush bekleyen yazmayı hemen kaydeder (pagehide)', async () => {
    const { puts, adapter } = fakeStorage();
    const s = new StateSession(adapter, 'd1', { docId: 'd1', local: { k: 'v' }, form: {}, scrollY: 0, updatedAt: 0 }, () => undefined);
    s.apply({ type: 'raf:storage', op: 'remove', key: 'k' });
    await s.flush();
    expect(puts).toHaveLength(1);
    expect(puts[0].local).toEqual({});
  });

  it('dispose sonrası mesajlar yok sayılır', async () => {
    const { puts, adapter } = fakeStorage();
    const s = new StateSession(adapter, 'd1', undefined, () => undefined);
    await s.dispose();
    expect(s.apply({ type: 'raf:storage', op: 'clear' })).toBe(false);
    await s.flush();
    expect(puts).toHaveLength(0);
  });
});
