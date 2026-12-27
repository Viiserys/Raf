import { useEffect, useRef, useState } from 'react';
import type { TableName } from '../../core/types';
import { getStorage } from '../../storage';

/**
 * StorageAdapter'dan veri okur ve ilgili tablolar değiştikçe yeniden çalışır.
 * (Dexie'ye bağlı değildir; 2. aşamada dosya sistemi adapter'ı ile de çalışır.)
 */
export function useLive<T>(fn: () => Promise<T>, deps: unknown[], tables?: TableName[]): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let alive = true;
    let seq = 0;
    const run = () => {
      const my = ++seq;
      fnRef.current().then(
        (v) => {
          if (alive && my === seq) setValue(v);
        },
        (e) => console.error(e),
      );
    };
    run();
    const unsub = getStorage().subscribe((changed) => {
      if (!tables || tables.some((t) => changed.has(t))) run();
    });
    return () => {
      alive = false;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

export function useSetting<T>(key: string, fallback: T): [T, (v: T) => void, boolean] {
  const v = useLive(() => getStorage().getSetting<T>(key), [key], ['settings']);
  return [v === undefined ? fallback : v, (nv: T) => void getStorage().setSetting(key, nv), v !== undefined];
}
