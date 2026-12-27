/*
 * Raf belge çerçevesi aktarıcısı.
 * - Yalnızca ebeveyn (ana uygulama, aynı origin) "raf:render" gönderebilir.
 * - Belge, allow-same-origin OLMADAN sandbox'lanmış bir srcdoc iframe'inde açılır.
 * - Belgeden gelen mesajlar yalnızca çocuk iframe'den geliyorsa, token eşleşiyorsa ve
 *   tipi "raf:" ile başlıyorsa ebeveyne iletilir.
 */
(function () {
  'use strict';
  var SANDBOX =
    'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';
  var appOrigin = location.origin;
  var child = null;
  var token = null;

  function mount(html, newToken) {
    if (child) child.remove();
    token = newToken;
    child = document.createElement('iframe');
    child.setAttribute('sandbox', SANDBOX);
    child.setAttribute('allow', 'fullscreen; clipboard-write; autoplay');
    child.setAttribute('referrerpolicy', 'no-referrer');
    child.setAttribute('title', 'Belge');
    child.srcdoc = html;
    document.body.appendChild(child);
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object' || typeof d.type !== 'string') return;
    if (e.source === window.parent && e.origin === appOrigin) {
      if (d.type === 'raf:ping') {
        window.parent.postMessage({ type: 'raf:host-ready' }, appOrigin);
      } else if (d.type === 'raf:render' && typeof d.html === 'string' && typeof d.token === 'string') {
        mount(d.html, d.token);
      }
      return;
    }
    if (child && e.source === child.contentWindow) {
      if (d.token !== token || d.type.indexOf('raf:') !== 0) return;
      window.parent.postMessage(d, appOrigin);
    }
  });

  window.parent.postMessage({ type: 'raf:host-ready' }, appOrigin);
})();
