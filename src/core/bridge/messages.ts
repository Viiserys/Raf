/** Belge (iframe) → uygulama mesaj protokolü ve sıkı doğrulama. */

export type BridgeMessage =
  | { type: 'raf:ready'; title: string }
  | { type: 'raf:storage'; op: 'set'; key: string; value: string }
  | { type: 'raf:storage'; op: 'remove'; key: string }
  | { type: 'raf:storage'; op: 'clear' }
  | { type: 'raf:form'; key: string; value: string }
  | { type: 'raf:scroll'; y: number }
  | { type: 'raf:unsupported'; feature: 'indexedDB' | 'cookie' }
  | { type: 'raf:key'; key: 'Escape' | 'k' }
  | { type: 'raf:activity' };

const MAX_KEY = 4096;
const MAX_VALUE = 10 * 1024 * 1024;

const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/**
 * Ham mesaj verisini doğrular. Token eşleşmezse ya da şema tutmazsa null döner;
 * beklenmeyen mesaj tipleri yok sayılır.
 */
export function parseBridgeMessage(data: unknown, token: string): BridgeMessage | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.token !== 'string' || d.token !== token || typeof d.type !== 'string') return null;
  switch (d.type) {
    case 'raf:ready':
      return { type: 'raf:ready', title: isStr(d.title, 1000) ? d.title : '' };
    case 'raf:storage':
      if (d.op === 'set' && isStr(d.key, MAX_KEY) && isStr(d.value, MAX_VALUE))
        return { type: 'raf:storage', op: 'set', key: d.key, value: d.value };
      if (d.op === 'remove' && isStr(d.key, MAX_KEY)) return { type: 'raf:storage', op: 'remove', key: d.key };
      if (d.op === 'clear') return { type: 'raf:storage', op: 'clear' };
      return null;
    case 'raf:form':
      if (isStr(d.key, MAX_KEY) && isStr(d.value, 1024 * 1024)) return { type: 'raf:form', key: d.key, value: d.value };
      return null;
    case 'raf:scroll':
      if (typeof d.y === 'number' && Number.isFinite(d.y) && d.y >= 0 && d.y < 1e8)
        return { type: 'raf:scroll', y: Math.round(d.y) };
      return null;
    case 'raf:unsupported':
      if (d.feature === 'indexedDB' || d.feature === 'cookie') return { type: 'raf:unsupported', feature: d.feature };
      return null;
    case 'raf:activity':
      return { type: 'raf:activity' };
    case 'raf:key':
      if (d.key === 'Escape' || d.key === 'k') return { type: 'raf:key', key: d.key };
      return null;
    default:
      return null;
  }
}

/** Durum kaydına bir depolama işlemini uygular (saf fonksiyon). */
export function applyStorageOp(
  local: Record<string, string>,
  msg: Extract<BridgeMessage, { type: 'raf:storage' }>,
): Record<string, string> {
  if (msg.op === 'clear') return {};
  const next = { ...local };
  if (msg.op === 'set') next[msg.key] = msg.value;
  else delete next[msg.key];
  return next;
}
