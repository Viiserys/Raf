import runtimeSource from './bridgeRuntime.js?raw';

export interface BridgeConfig {
  token: string;
  local: Record<string, string>;
  form: Record<string, string>;
  scrollY: number;
  formAutosave: boolean;
  /** Dışa aktarılmış bağımsız dosya: gerçek localStorage tohumlanır, mesaj gönderilmez. */
  standalone?: boolean;
}

export const BRIDGE_RUNTIME = runtimeSource.trim();

/** Bir <script> içine güvenle konabilecek JSON. */
export function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Belgenin <head>'ine gömülecek köprü scriptinin içeriği. */
export function buildBridgeScript(config: BridgeConfig): string {
  return `${BRIDGE_RUNTIME}(window, ${scriptSafeJson(config)});`;
}
