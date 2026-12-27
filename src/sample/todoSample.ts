/** Boş kütüphanede "nasıl çalışır" turu için örnek etkileşimli sayfa (localStorage kullanır). */
export const SAMPLE_TODO_HTML = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Örnek: Çalışma Listem</title>
<style>
  :root { --c: #7c4a1e; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; background: #fbf8f2; color: #2b2118; margin: 0; padding: 32px 16px; }
  main { max-width: 560px; margin: 0 auto; }
  h1 { font-family: Georgia, serif; font-weight: 600; margin: 0 0 4px; }
  p.lead { color: #6b5a4a; margin: 0 0 20px; }
  form { display: flex; gap: 8px; margin-bottom: 16px; }
  input[type=text] { flex: 1; padding: 10px 12px; border: 1px solid #d8ccb8; border-radius: 10px; font-size: 15px; background: #fff; }
  button { padding: 10px 14px; border: 0; border-radius: 10px; background: var(--c); color: #fff; font-weight: 600; cursor: pointer; }
  ul { list-style: none; padding: 0; margin: 0; }
  li { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: #fff; border: 1px solid #ece3d4; border-radius: 10px; margin-bottom: 8px; }
  li.done span { text-decoration: line-through; color: #a1907d; }
  li span { flex: 1; }
  li button { background: transparent; color: #a1907d; padding: 4px 8px; }
  .stats { color: #6b5a4a; font-size: 13px; margin-top: 12px; }
  .hint { margin-top: 28px; padding: 12px 14px; border-radius: 10px; background: #f1e7d6; font-size: 14px; line-height: 1.5; }
</style>
</head>
<body>
<main>
  <h1>📚 Çalışma Listem</h1>
  <p class="lead">Bu küçük sayfa verisini <code>localStorage</code>'da tutar. Raf bunu bu sayfaya özel olarak kaydeder.</p>
  <form id="f">
    <input type="text" id="yeni" placeholder="Ör. Türev konusunu tekrar et" autocomplete="off">
    <button type="submit">Ekle</button>
  </form>
  <ul id="liste"></ul>
  <div class="stats" id="stats"></div>
  <div class="hint">💡 Birkaç madde ekleyin, bazılarını işaretleyin. Sonra kitaplığa dönüp bu sayfayı yeniden açın — ya da uygulamayı tamamen kapatın. Her şey kaldığı yerde duracak.</div>
</main>
<script>
  var KEY = 'calisma-listesi';
  var items = JSON.parse(localStorage.getItem(KEY) || '[]');
  var list = document.getElementById('liste');
  function save() { localStorage.setItem(KEY, JSON.stringify(items)); }
  function render() {
    list.innerHTML = '';
    items.forEach(function (it, i) {
      var li = document.createElement('li');
      if (it.done) li.className = 'done';
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = it.done;
      cb.onchange = function () { it.done = cb.checked; save(); render(); };
      var span = document.createElement('span'); span.textContent = it.text;
      var del = document.createElement('button'); del.textContent = '✕'; del.title = 'Sil';
      del.onclick = function () { items.splice(i, 1); save(); render(); };
      li.append(cb, span, del); list.appendChild(li);
    });
    var done = items.filter(function (x) { return x.done; }).length;
    document.getElementById('stats').textContent = items.length ? done + ' / ' + items.length + ' tamamlandı' : 'Henüz madde yok.';
  }
  document.getElementById('f').onsubmit = function (e) {
    e.preventDefault();
    var input = document.getElementById('yeni');
    var t = input.value.trim(); if (!t) return;
    items.push({ text: t, done: false }); input.value = ''; save(); render();
  };
  render();
</script>
</body>
</html>`;
