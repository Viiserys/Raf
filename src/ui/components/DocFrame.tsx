import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { parseBridgeMessage, type BridgeMessage } from '../../core/bridge/messages';

const FRAME_URL = `${import.meta.env.BASE_URL}frame.html`;

export interface DocFrameHandle {
  element: HTMLIFrameElement | null;
}

/**
 * Belgeyi sandbox'lı bir iframe'de gösterir.
 * Katmanlar: uygulama → /frame.html (aynı origin aktarıcı) → srcdoc iframe (allow-same-origin YOK).
 * Mesajlar yalnızca aktarıcı pencereden, aynı origin'den ve doğru token ile gelirse kabul edilir.
 */
export const DocFrame = forwardRef<
  DocFrameHandle,
  {
    html: string | null;
    token: string;
    onMessage?: (msg: BridgeMessage) => void;
    className?: string;
    title?: string;
    testId?: string;
  }
>(function DocFrame({ html, token, onMessage, className, title, testId }, ref) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [hostReady, setHostReady] = useState(false);
  const onMsg = useRef(onMessage);
  onMsg.current = onMessage;

  useImperativeHandle(ref, () => ({ element: iframe.current }), []);

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const win = iframe.current?.contentWindow;
      if (!win || e.source !== win || e.origin !== location.origin) return;
      if (e.data && e.data.type === 'raf:host-ready') {
        setHostReady(true);
        return;
      }
      const msg = parseBridgeMessage(e.data, token);
      if (msg) onMsg.current?.(msg);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [token]);

  useEffect(() => {
    if (!hostReady || html == null) return;
    iframe.current?.contentWindow?.postMessage({ type: 'raf:render', html, token }, location.origin);
  }, [hostReady, html, token]);

  return (
    <iframe
      ref={iframe}
      src={FRAME_URL}
      title={title ?? 'Belge'}
      data-testid={testId ?? 'doc-frame'}
      className={className ?? 'h-full w-full border-0 bg-white'}
      allow="fullscreen; clipboard-write; autoplay"
      referrerPolicy="no-referrer"
      onLoad={() => {
        // host-ready mesajı kaçırıldıysa aktarıcıdan yeniden iste
        if (!hostReady) iframe.current?.contentWindow?.postMessage({ type: 'raf:ping' }, location.origin);
      }}
    />
  );
});
