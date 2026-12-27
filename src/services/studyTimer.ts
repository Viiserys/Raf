import type { ID, StudyLog } from '../core/types';
import { uid } from '../core/util';
import { getStorage } from '../storage';

/** Bu cihaza özel kimlik (çalışma süresi kayıtları cihaz başına tutulur). */
export function deviceId(): string {
  try {
    let id = localStorage.getItem('raf-device-id');
    if (!id) {
      id = uid('c');
      localStorage.setItem('raf-device-id', id);
    }
    return id;
  } catch {
    return 'cihaz';
  }
}

export function dayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Bu kadar süre hiçbir etkinlik olmazsa sayaç durur. */
export const IDLE_MS = 5 * 60_000;
const TICK_MS = 5_000;
const FLUSH_MS = 60_000;

/**
 * Açık belgede geçirilen etkin süreyi sayar: pencere görünürken ve son 5 dakika içinde
 * bir etkinlik (tıklama, tuş, kaydırma — belgenin içinde ya da dışında) olduysa.
 */
export class StudyTimer {
  private pending = 0;
  private lastTick = Date.now();
  private lastActivity = Date.now();
  private tick: ReturnType<typeof setInterval> | null = null;
  private flushT: ReturnType<typeof setInterval> | null = null;
  private off: Array<() => void> = [];
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    readonly docId: ID,
    private now: () => number = () => Date.now(),
  ) {}

  start() {
    this.lastTick = this.lastActivity = this.now();
    this.tick = setInterval(() => this.step(), TICK_MS);
    this.flushT = setInterval(() => void this.flush(), FLUSH_MS);
    const act = () => this.activity();
    const vis = () => {
      if (document.visibilityState === 'visible') {
        this.lastTick = this.now();
        this.activity();
      } else {
        this.step();
        void this.flush();
      }
    };
    const hide = () => {
      this.step();
      void this.flush();
    };
    for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'] as const) {
      window.addEventListener(t, act, { passive: true });
      this.off.push(() => window.removeEventListener(t, act));
    }
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', hide);
    this.off.push(() => document.removeEventListener('visibilitychange', vis), () => window.removeEventListener('pagehide', hide));
  }

  activity() {
    this.lastActivity = this.now();
  }

  /** Son adımdan bu yana geçen süreyi, etkin sayılıyorsa ekler. */
  step() {
    const t = this.now();
    const dt = t - this.lastTick;
    this.lastTick = t;
    const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
    if (!visible || t - this.lastActivity > IDLE_MS) return;
    // Bilgisayar uykudan dönerse arada geçen süre sayılmaz
    this.pending += Math.min(dt, TICK_MS * 3);
  }

  /** Biriken süreyi bugünün kaydına ekler. */
  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      const secs = Math.floor(this.pending / 1000);
      if (secs < 1) return;
      this.pending -= secs * 1000;
      const st = getStorage();
      const dev = deviceId();
      const day = dayKey(new Date(this.now()));
      const id = `${dev}|${this.docId}|${day}`;
      const cur = await st.getStudy(id);
      const rec: StudyLog = { id, deviceId: dev, docId: this.docId, day, seconds: (cur?.seconds ?? 0) + secs, updatedAt: Date.now() };
      await st.putStudy(rec);
    });
    return this.flushing;
  }

  async stop() {
    if (this.tick) clearInterval(this.tick);
    if (this.flushT) clearInterval(this.flushT);
    this.tick = this.flushT = null;
    this.off.forEach((f) => f());
    this.off = [];
    this.step();
    await this.flush();
  }
}

export function formatDuration(sec: number): string {
  if (!sec || sec < 60) return sec > 0 ? '1 dk’dan az' : '0 dk';
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} sa ${r} dk` : `${h} sa`;
}

/** Belge başına toplam süre (tüm cihazlar). */
export function totalsByDoc(logs: StudyLog[]): Map<string, number> {
  const m = new Map<string, number>();
  logs.forEach((l) => m.set(l.docId, (m.get(l.docId) ?? 0) + l.seconds));
  return m;
}
