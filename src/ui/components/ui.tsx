import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  labelledBy,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  labelledBy?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    requestAnimationFrame(() => {
      const el = ref.current?.querySelector<HTMLElement>('[autofocus], input, textarea, select, button:not([data-close])');
      el?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-[min(1400px,96vw)]' };
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        data-testid={testId}
        className={`anim-in flex max-h-[92vh] w-full ${widths[size]} flex-col overflow-hidden rounded-t-2xl bg-paper shadow-2xl sm:rounded-2xl dark:bg-night-2`}
      >
        {title != null && (
          <div className="flex items-center gap-3 border-b border-ink/10 px-5 py-3.5 dark:border-white/10">
            <h2 id={labelledBy} className="flex-1 font-serif text-lg font-semibold">
              {title}
            </h2>
            <button className="icon-btn -mr-2" onClick={onClose} aria-label="Kapat" data-close>
              <Icon name="x" />
            </button>
          </div>
        )}
        <div className="scroll-thin flex-1 overflow-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink/10 bg-paper-2/50 px-5 py-3 dark:border-white/10 dark:bg-night-3/40">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Açılır menü
// ---------------------------------------------------------------------------
export interface MenuItem {
  label: string;
  icon?: IconName;
  onSelect?: () => void;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  hint?: string;
  separator?: boolean;
  testId?: string;
}

export function Menu({
  trigger,
  items,
  align = 'right',
  label,
  testId,
}: {
  trigger: (props: { onClick: (e: React.MouseEvent) => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  items: MenuItem[] | (() => MenuItem[]);
  align?: 'left' | 'right';
  label?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const list = open ? (typeof items === 'function' ? items() : items) : [];

  useLayoutEffect(() => {
    if (!open || !anchor.current || !menuRef.current) return;
    const r = anchor.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    let left = align === 'right' ? r.right - m.width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8));
    let top = r.bottom + 4;
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, r.top - m.height - 4);
    setPos({ top, left });
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || anchor.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        anchor.current?.focus();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', () => setOpen(false), { once: true });
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  return (
    <>
      <span
        ref={(el) => {
          anchor.current = el?.firstElementChild as HTMLElement | null;
        }}
        className="contents"
      >
        {trigger({
          onClick: (e) => {
            e.stopPropagation();
            e.preventDefault();
            setPos(null);
            setOpen((o) => !o);
          },
          'aria-expanded': open,
          'aria-haspopup': 'menu',
        })}
      </span>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            data-testid={testId}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
            className="anim-in fixed z-[60] min-w-52 max-w-[90vw] rounded-xl border border-ink/10 bg-paper p-1 shadow-xl dark:border-white/10 dark:bg-night-2"
            onClick={(e) => e.stopPropagation()}
          >
            {list.map((it, i) =>
              it.separator ? (
                <div key={i} className="my-1 border-t border-ink/10 dark:border-white/10" />
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  disabled={it.disabled}
                  data-testid={it.testId}
                  className={`menu-item disabled:opacity-40 ${it.danger ? 'text-red-700 dark:text-red-400' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    it.onSelect?.();
                  }}
                >
                  {it.icon ? <Icon name={it.icon} size={16} /> : it.checked !== undefined ? <span className="w-4" /> : null}
                  <span className="flex-1">{it.label}</span>
                  {it.checked && <Icon name="check" size={16} />}
                  {it.hint && <span className="text-xs text-ink-soft dark:text-cream-soft">{it.hint}</span>}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Bildirimler
// ---------------------------------------------------------------------------
type ToastKind = 'info' | 'success' | 'error' | 'warning';
interface Toast {
  id: number;
  text: ReactNode;
  kind: ToastKind;
  action?: { label: string; onClick: () => void };
}

const ToastCtx = createContext<(text: ReactNode, kind?: ToastKind, opts?: { action?: Toast['action']; ms?: number }) => void>(
  () => undefined,
);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: ReactNode, kind: ToastKind = 'info', opts?: { action?: Toast['action']; ms?: number }) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind, action: opts?.action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), opts?.ms ?? (kind === 'error' ? 8000 : 4500));
  }, []);
  const colors: Record<ToastKind, string> = {
    info: 'bg-ink text-paper dark:bg-cream dark:text-night',
    success: 'bg-emerald-800 text-white',
    error: 'bg-red-800 text-white',
    warning: 'bg-amber-700 text-white',
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`anim-in pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl px-4 py-2.5 text-sm shadow-lg ${colors[t.kind]}`}
            >
              <span className="flex-1">{t.text}</span>
              {t.action && (
                <button
                  className="rounded-md bg-white/15 px-2 py-1 text-xs font-semibold hover:bg-white/25"
                  onClick={() => {
                    t.action!.onClick();
                    setToasts((all) => all.filter((x) => x.id !== t.id));
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------------------
// Onay / girdi diyalogları (promise tabanlı)
// ---------------------------------------------------------------------------
interface DialogReq {
  kind: 'confirm' | 'prompt';
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  defaultValue?: string;
  placeholder?: string;
  resolve: (v: any) => void;
}

const DialogCtx = createContext<{
  confirm: (o: Omit<DialogReq, 'kind' | 'resolve'>) => Promise<boolean>;
  prompt: (o: Omit<DialogReq, 'kind' | 'resolve'>) => Promise<string | null>;
}>({ confirm: async () => false, prompt: async () => null });

export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<DialogReq | null>(null);
  const [value, setValue] = useState('');
  const api = useRef({
    confirm: (o: Omit<DialogReq, 'kind' | 'resolve'>) =>
      new Promise<boolean>((resolve) => {
        setReq({ ...o, kind: 'confirm', resolve });
      }),
    prompt: (o: Omit<DialogReq, 'kind' | 'resolve'>) =>
      new Promise<string | null>((resolve) => {
        setValue(o.defaultValue ?? '');
        setReq({ ...o, kind: 'prompt', resolve });
      }),
  }).current;
  const close = (v: unknown) => {
    req?.resolve(v);
    setReq(null);
  };
  return (
    <DialogCtx.Provider value={api}>
      {children}
      <Modal
        open={!!req}
        onClose={() => close(req?.kind === 'confirm' ? false : null)}
        title={req?.title}
        size="sm"
        testId="dialog"
        footer={
          <>
            <button className="btn-ghost" onClick={() => close(req?.kind === 'confirm' ? false : null)}>
              Vazgeç
            </button>
            <button
              className={req?.danger ? 'btn-danger' : 'btn-primary'}
              data-testid="dialog-confirm"
              onClick={() => close(req?.kind === 'confirm' ? true : value)}
            >
              {req?.confirmLabel ?? 'Tamam'}
            </button>
          </>
        }
      >
        {req?.message && <div className="text-sm text-ink-soft dark:text-cream-soft">{req.message}</div>}
        {req?.kind === 'prompt' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              close(value);
            }}
          >
            <input
              className="input mt-2"
              autoFocus
              value={value}
              placeholder={req.placeholder}
              onChange={(e) => setValue(e.target.value)}
              data-testid="dialog-input"
            />
          </form>
        )}
      </Modal>
    </DialogCtx.Provider>
  );
}

export const useDialogs = () => useContext(DialogCtx);

// ---------------------------------------------------------------------------
// Küçük yardımcı bileşenler
// ---------------------------------------------------------------------------
export function Toggle({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  testId?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-wood dark:bg-amber' : 'bg-ink/20 dark:bg-white/15'}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-ink/15 bg-white/70 px-1.5 py-0.5 font-mono text-[11px] text-ink-soft dark:border-white/15 dark:bg-white/5 dark:text-cream-soft">
      {children}
    </kbd>
  );
}
