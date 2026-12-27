import type { BridgeMessage } from '../core/bridge/messages';
import { applyStorageOp } from '../core/bridge/messages';
import type { ID, PageState } from '../core/types';
import { emptyPageState } from '../core/types';
import type { StorageAdapter } from '../storage/StorageAdapter';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Açık bir belgenin durumunu bellekte tutar; köprüden gelen yazmaları uygular ve
 * 300 ms debounce ile kaydeder. pagehide / visibilitychange'de anında kaydeder.
 */
export class StateSession {
  private state: PageState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private saving: Promise<void> | null = null;
  private disposed = false;

  constructor(
    private storage: StorageAdapter,
    readonly docId: ID,
    initial: PageState | undefined,
    private onStatus: (s: SaveStatus) => void,
    private delay = 300,
  ) {
    this.state = initial ? { ...initial, local: { ...initial.local }, form: { ...initial.form } } : emptyPageState(docId);
  }

  get current(): PageState {
    return this.state;
  }

  /** Köprü mesajını uygular. Durumla ilgiliyse true döner. */
  apply(msg: BridgeMessage): boolean {
    if (this.disposed) return false;
    switch (msg.type) {
      case 'raf:storage':
        this.state = { ...this.state, local: applyStorageOp(this.state.local, msg) };
        break;
      case 'raf:form':
        this.state = { ...this.state, form: { ...this.state.form, [msg.key]: msg.value } };
        break;
      case 'raf:scroll':
        if (this.state.scrollY === msg.y) return true;
        this.state = { ...this.state, scrollY: msg.y };
        break;
      default:
        return false;
    }
    this.schedule();
    return true;
  }

  /** Durumu tamamen değiştirir (sıfırla / kopyaya dön) ve hemen kaydeder. */
  async replace(data: Pick<PageState, 'local' | 'form' | 'scrollY'>) {
    this.state = { docId: this.docId, local: { ...data.local }, form: { ...data.form }, scrollY: data.scrollY, updatedAt: Date.now() };
    this.dirty = true;
    await this.flush();
  }

  private schedule() {
    this.dirty = true;
    this.onStatus('saving');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.saving) await this.saving;
    if (!this.dirty) return;
    this.dirty = false;
    const snapshot: PageState = { ...this.state, updatedAt: Date.now() };
    this.saving = this.storage
      .putPageState(snapshot)
      .then(() => {
        if (!this.dirty) this.onStatus('saved');
      })
      .catch((e) => {
        console.error('Durum kaydedilemedi', e);
        this.dirty = true;
        this.onStatus('error');
      })
      .finally(() => {
        this.saving = null;
      });
    await this.saving;
  }

  async dispose() {
    await this.flush();
    this.disposed = true;
  }
}
