(function rafBridge(window, config) {
  'use strict';
  /*
   * Raf depolama köprüsü. Bu dosya derlenmez; metin olarak belgenin <head>'inin en başına gömülür
   * ve sayfanın tüm scriptlerinden önce çalışır. Bağımlılıksız ve kendi kendine yeterli olmalıdır.
   *
   * config = { token, local, form, scrollY, formAutosave, standalone? }
   *
   * standalone: dışa aktarılmış bağımsız .html dosyası. Gerçek localStorage kullanılır; kayıtlı durum
   * yalnızca o anahtarların hiçbiri yoksa (ilk açılışta) tohumlanır. Üst pencereye mesaj gönderilmez.
   */
  var document = window.document;
  var token = config.token;
  var parentWin = window.parent;
  var PREFIX = 'raf:';

  var standalone = !!config.standalone;

  function post(type, payload) {
    if (standalone) return;
    var msg = payload || {};
    msg.type = PREFIX + type;
    msg.token = token;
    try {
      parentWin.postMessage(msg, '*');
    } catch (e) {
      /* üst pencere yoksa sessizce yok say */
    }
  }

  // ---------------------------------------------------------------------------
  // Storage shim
  // ---------------------------------------------------------------------------
  var StorageProto =
    window.Storage && window.Storage.prototype ? window.Storage.prototype : Object.prototype;

  function createStorage(initial, onWrite) {
    var data = Object.create(null);
    var keys = [];
    if (initial && typeof initial === 'object') {
      for (var k in initial) {
        if (Object.prototype.hasOwnProperty.call(initial, k)) {
          data[k] = String(initial[k]);
          keys.push(k);
        }
      }
    }
    function has(k) {
      return Object.prototype.hasOwnProperty.call(data, k);
    }

    // Her örnek kendi prototipine sahip; yöntemler kapanıştaki veriyi kullanır.
    var proto = Object.create(StorageProto);
    var methods = {
      getItem: function (key) {
        if (arguments.length < 1) throw new TypeError("Failed to execute 'getItem' on 'Storage': 1 argument required, but only 0 present.");
        key = String(key);
        return has(key) ? data[key] : null;
      },
      setItem: function (key, value) {
        if (arguments.length < 2) throw new TypeError("Failed to execute 'setItem' on 'Storage': 2 arguments required, but only " + arguments.length + ' present.');
        key = String(key);
        value = String(value);
        if (!has(key)) keys.push(key);
        else if (data[key] === value) return;
        data[key] = value;
        onWrite('set', key, value);
      },
      removeItem: function (key) {
        if (arguments.length < 1) throw new TypeError("Failed to execute 'removeItem' on 'Storage': 1 argument required, but only 0 present.");
        key = String(key);
        if (!has(key)) return;
        delete data[key];
        keys.splice(keys.indexOf(key), 1);
        onWrite('remove', key);
      },
      clear: function () {
        if (!keys.length) return;
        data = Object.create(null);
        keys = [];
        onWrite('clear');
      },
      key: function (index) {
        if (arguments.length < 1) throw new TypeError("Failed to execute 'key' on 'Storage': 1 argument required, but only 0 present.");
        var i = Number(index);
        i = isFinite(i) ? Math.trunc(i) : 0;
        return i >= 0 && i < keys.length ? keys[i] : null;
      },
    };
    for (var m in methods) {
      Object.defineProperty(proto, m, { value: methods[m], writable: true, configurable: true, enumerable: true });
    }
    Object.defineProperty(proto, 'length', {
      get: function () {
        return keys.length;
      },
      configurable: true,
      enumerable: true,
    });
    if (typeof Symbol !== 'undefined' && Symbol.toStringTag) {
      Object.defineProperty(proto, Symbol.toStringTag, { value: 'Storage', configurable: true });
    }

    var target = Object.create(proto);

    function isBuiltin(prop) {
      return typeof prop === 'symbol' || prop in proto;
    }

    var handler = {
      get: function (t, prop) {
        if (isBuiltin(prop)) {
          var v = proto[prop];
          return v;
        }
        return has(prop) ? data[prop] : undefined;
      },
      set: function (t, prop, value) {
        if (typeof prop === 'symbol') return Reflect.set(t, prop, value);
        if (prop === 'length') return true; // salt okunur, sessizce yok say (gerçek Storage gibi)
        methods.setItem(prop, value);
        return true;
      },
      deleteProperty: function (t, prop) {
        if (typeof prop === 'symbol') return Reflect.deleteProperty(t, prop);
        methods.removeItem(prop);
        return true;
      },
      has: function (t, prop) {
        if (typeof prop === 'symbol') return prop in proto;
        return has(prop) || prop in proto;
      },
      ownKeys: function () {
        return keys.slice();
      },
      getOwnPropertyDescriptor: function (t, prop) {
        if (typeof prop === 'string' && has(prop)) {
          return { value: data[prop], writable: true, enumerable: true, configurable: true };
        }
        return undefined;
      },
      defineProperty: function (t, prop, desc) {
        if (typeof prop === 'symbol') return false;
        if (desc && 'value' in desc) {
          methods.setItem(prop, desc.value);
          return true;
        }
        return false;
      },
      getPrototypeOf: function () {
        return proto;
      },
      setPrototypeOf: function () {
        return false;
      },
    };

    var proxy = new Proxy(target, handler);
    return {
      storage: proxy,
      snapshot: function () {
        var out = {};
        for (var i = 0; i < keys.length; i++) out[keys[i]] = data[keys[i]];
        return out;
      },
    };
  }

  var local = createStorage(config.local || {}, function (op, key, value) {
    var msg = { op: op };
    if (key !== undefined) msg.key = key;
    if (value !== undefined) msg.value = value;
    post('storage', msg);
  });
  var session = createStorage({}, function () {});

  function install(name, value) {
    try {
      Object.defineProperty(window, name, { value: value, configurable: true, enumerable: true, writable: false });
      return true;
    } catch (e) {
      try {
        Object.defineProperty(Object.getPrototypeOf(window), name, {
          get: function () {
            return value;
          },
          configurable: true,
        });
        return true;
      } catch (e2) {
        return false;
      }
    }
  }
  if (standalone) {
    try {
      var real = window.localStorage;
      var seed = config.local || {};
      var exists = false;
      for (var sk in seed) {
        if (Object.prototype.hasOwnProperty.call(seed, sk) && real.getItem(sk) !== null) {
          exists = true;
          break;
        }
      }
      if (!exists) for (var sk2 in seed) if (Object.prototype.hasOwnProperty.call(seed, sk2)) real.setItem(sk2, seed[sk2]);
    } catch (e) {
      /* localStorage kullanılamıyorsa sessizce geç */
    }
  } else {
    install('localStorage', local.storage);
    install('sessionStorage', session.storage);
  }

  // ---------------------------------------------------------------------------
  // Desteklenmeyen API'ler: IndexedDB ve cookie (1. sürüm)
  // ---------------------------------------------------------------------------
  var notified = {};
  function unsupported(feature) {
    if (notified[feature]) return;
    notified[feature] = true;
    post('unsupported', { feature: feature });
  }

  try {
    var realIDB = standalone ? null : window.indexedDB;
    if (realIDB) {
      var idbShim = new Proxy(realIDB, {
        get: function (t, prop) {
          if (prop === 'open' || prop === 'deleteDatabase' || prop === 'databases') {
            return function () {
              unsupported('indexedDB');
              var fn = t[prop];
              return fn.apply(t, arguments);
            };
          }
          var v = t[prop];
          return typeof v === 'function' ? v.bind(t) : v;
        },
      });
      install('indexedDB', idbShim);
    }
  } catch (e) {
    /* yok say */
  }

  try {
    if (standalone) throw 0;
    var jar = {};
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: function () {
        unsupported('cookie');
        var out = [];
        for (var c in jar) out.push(c + '=' + jar[c]);
        return out.join('; ');
      },
      set: function (v) {
        unsupported('cookie');
        var first = String(v).split(';')[0];
        var eq = first.indexOf('=');
        if (eq < 0) return;
        var name = first.slice(0, eq).trim();
        var val = first.slice(eq + 1).trim();
        if (/max-age=0|expires=thu, 01 jan 1970/i.test(String(v))) delete jar[name];
        else jar[name] = val;
      },
    });
  } catch (e) {
    /* yok say */
  }

  // ---------------------------------------------------------------------------
  // Form otomatik kaydetme
  // ---------------------------------------------------------------------------
  var SKIP_TYPES = { password: 1, hidden: 1, file: 1, submit: 1, button: 1, reset: 1, image: 1 };

  function isFormField(el) {
    if (!el || el.nodeType !== 1) return false;
    // Sayfa kendi durumunu saklıyorsa bu alanları Raf kaydetmez: <div data-raf-ignore>…</div>
    if (el.closest && el.closest('[data-raf-ignore]')) return false;
    var tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag !== 'INPUT') return false;
    return !SKIP_TYPES[(el.type || 'text').toLowerCase()];
  }

  function domPath(el) {
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      var tag = node.tagName.toLowerCase();
      var idx = 1;
      var sib = node.previousElementSibling;
      while (sib) {
        if (sib.tagName === node.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(tag + ':' + idx);
      node = node.parentElement;
    }
    return 'path:' + parts.join('>');
  }

  function uniqueById(id) {
    try {
      return document.querySelectorAll('[id="' + id.replace(/["\\]/g, '\\$&') + '"]').length === 1;
    } catch (e) {
      return false;
    }
  }

  function sameName(el) {
    var all = document.getElementsByName(el.name);
    var list = [];
    for (var i = 0; i < all.length; i++) if (isFormField(all[i])) list.push(all[i]);
    return list;
  }

  /** Kararlı anahtar: id > name > DOM yolu */
  function fieldKey(el) {
    var type = (el.type || '').toLowerCase();
    if (type === 'radio' && el.name) return 'radio:' + el.name;
    if (el.id && uniqueById(el.id)) return '#' + el.id;
    if (el.name) {
      if (type === 'checkbox') return 'name:' + el.name + '=' + (el.value || 'on');
      var group = sameName(el);
      if (group.length <= 1) return 'name:' + el.name;
      return 'name:' + el.name + '[' + group.indexOf(el) + ']';
    }
    return domPath(el);
  }

  function fieldValue(el) {
    var type = (el.type || '').toLowerCase();
    if (type === 'checkbox') return el.checked ? 'true' : 'false';
    if (type === 'radio') return el.name ? el.value : el.checked ? 'true' : 'false';
    if (el.tagName === 'SELECT' && el.multiple) {
      var vals = [];
      for (var i = 0; i < el.options.length; i++) if (el.options[i].selected) vals.push(el.options[i].value);
      return JSON.stringify(vals);
    }
    return el.value;
  }

  function nativeSet(el, prop, value) {
    var proto = Object.getPrototypeOf(el);
    var desc = null;
    while (proto && !desc) {
      desc = Object.getOwnPropertyDescriptor(proto, prop);
      proto = Object.getPrototypeOf(proto);
    }
    if (desc && desc.set) desc.set.call(el, value);
    else el[prop] = value;
  }

  function fire(el) {
    try {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {
      /* yok say */
    }
  }

  var formData = config.form || {};
  var restored = {};
  var restoring = false;

  function applyValue(el, key, value) {
    var type = (el.type || '').toLowerCase();
    if (type === 'radio' && !el.name) {
      // Adsız radyo düğmesi grup oluşturmaz: tek başına işaretli/işaretsiz durum
      if (value === 'true' && !el.checked) {
        nativeSet(el, 'checked', true);
        fire(el);
      }
      return;
    }
    if (type === 'radio') {
      var radios = document.getElementsByName(el.name);
      for (var i = 0; i < radios.length; i++) {
        if (radios[i].type === 'radio' && radios[i].value === value && !radios[i].checked) {
          nativeSet(radios[i], 'checked', true);
          fire(radios[i]);
        }
      }
      return;
    }
    if (type === 'checkbox') {
      var want = value === 'true';
      if (el.checked !== want) {
        nativeSet(el, 'checked', want);
        fire(el);
      }
      return;
    }
    if (el.tagName === 'SELECT' && el.multiple) {
      var vals;
      try {
        vals = JSON.parse(value);
      } catch (e) {
        vals = [];
      }
      for (var j = 0; j < el.options.length; j++) el.options[j].selected = vals.indexOf(el.options[j].value) >= 0;
      fire(el);
      return;
    }
    if (el.value !== value) {
      nativeSet(el, 'value', value);
      fire(el);
    }
  }

  function restoreForms(root) {
    if (!config.formAutosave) return;
    var fields = (root || document).querySelectorAll('input, textarea, select');
    restoring = true;
    try {
      for (var i = 0; i < fields.length; i++) {
        var el = fields[i];
        if (!isFormField(el)) continue;
        var key = fieldKey(el);
        if (restored[key] || !Object.prototype.hasOwnProperty.call(formData, key)) continue;
        restored[key] = true;
        applyValue(el, key, formData[key]);
      }
    } finally {
      restoring = false;
    }
  }

  function onFieldEvent(e) {
    if (!config.formAutosave || restoring) return;
    var el = e.target;
    if (!isFormField(el)) return;
    var key = fieldKey(el);
    var type = (el.type || '').toLowerCase();
    if (type === 'radio' && !el.checked) return;
    var value = fieldValue(el);
    if (formData[key] === value) return;
    formData[key] = value;
    restored[key] = true;
    post('form', { key: key, value: value });
  }

  if (config.formAutosave) {
    document.addEventListener('input', onFieldEvent, true);
    document.addEventListener('change', onFieldEvent, true);
    var startObserver = function () {
      if (!window.MutationObserver) return;
      var pending = false;
      new MutationObserver(function () {
        if (pending) return;
        pending = true;
        setTimeout(function () {
          pending = false;
          restoreForms();
        }, 50);
      }).observe(document.documentElement, { childList: true, subtree: true });
    };
    document.addEventListener('DOMContentLoaded', function () {
      restoreForms();
      startObserver();
    });
    window.addEventListener('load', function () {
      restoreForms();
    });
  }

  // ---------------------------------------------------------------------------
  // Kaydırma konumu
  // ---------------------------------------------------------------------------
  var lastSentY = -1;
  var scrollTimer = null;
  var userScrolled = false;
  window.addEventListener(
    'scroll',
    function () {
      userScrolled = true;
      if (scrollTimer) return;
      scrollTimer = setTimeout(function () {
        scrollTimer = null;
        var y = Math.round(window.scrollY || window.pageYOffset || 0);
        if (y !== lastSentY) {
          lastSentY = y;
          post('scroll', { y: y });
        }
      }, 200);
    },
    { passive: true },
  );

  var targetY = Number(config.scrollY) || 0;
  if (targetY > 0) {
    var tries = 0;
    var restoreScroll = function () {
      if (userScrolled && tries > 0) return;
      tries++;
      window.scrollTo(0, targetY);
      lastSentY = targetY;
      userScrolled = false;
      if (Math.abs((window.scrollY || 0) - targetY) > 2 && tries < 15) setTimeout(restoreScroll, 100);
    };
    window.addEventListener('load', function () {
      setTimeout(restoreScroll, 0);
    });
  }

  // ---------------------------------------------------------------------------
  // Bağlantılar: dış linkler yeni sekmede, #çapa linkleri sayfa içinde
  // ---------------------------------------------------------------------------
  document.addEventListener('click', function (e) {
    if (standalone || e.defaultPrevented || e.button !== 0) return;
    var node = e.target;
    while (node && node.nodeType !== 1) node = node.parentNode;
    var a = node && node.closest ? node.closest('a[href]') : null;
    if (!a || a.hasAttribute('download')) return;
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) === '#') {
      e.preventDefault();
      var id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch (err) {
        /* olduğu gibi kullan */
      }
      var target = id ? document.getElementById(id) || document.getElementsByName(id)[0] : null;
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else if (!id || id === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (/^(https?:|mailto:|tel:)/i.test(href) || /^(https?:)/i.test(a.href || '')) {
      e.preventDefault();
      window.open(a.href, '_blank', 'noopener,noreferrer');
    }
  });

  // ---------------------------------------------------------------------------
  // Kısayolların uygulamaya iletilmesi (Esc → kütüphane, Ctrl+K → arama)
  // ---------------------------------------------------------------------------
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
  }
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape' && !isEditable(e.target)) {
      post('key', { key: 'Escape' });
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      post('key', { key: 'k' });
    }
  });

  // Kullanıcı etkinliği (çalışma süresi için): en fazla 15 sn'de bir bildirilir
  var lastActivity = 0;
  function activity() {
    var now = Date.now();
    if (now - lastActivity < 15000) return;
    lastActivity = now;
    post('activity');
  }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (t) {
    window.addEventListener(t, activity, { passive: true, capture: true });
  });

  document.addEventListener('DOMContentLoaded', function () {
    post('ready', { title: document.title || '' });
  });

  // Köprü scriptini DOM'dan kaldır (token'ın sayfa içinden okunmasını zorlaştırır)
  try {
    if (document.currentScript && document.currentScript.parentNode) {
      document.currentScript.parentNode.removeChild(document.currentScript);
    }
  } catch (e) {
    /* yok say */
  }

  return { local: local, session: session };
})
