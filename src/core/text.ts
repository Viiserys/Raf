const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'svg', 'HEAD']);

/** Belgenin görünen metnini çıkarır (arama indeksi için). */
export function extractText(doc: Document, max = 100_000): string {
  const body = doc.body;
  if (!body) return '';
  const parts: string[] = [];
  let len = 0;
  const walk = (node: Node) => {
    if (len > max) return;
    if (node.nodeType === 3) {
      const t = node.nodeValue;
      if (t && t.trim()) {
        parts.push(t);
        len += t.length;
      }
      return;
    }
    if (node.nodeType !== 1 || SKIP.has((node as Element).tagName)) return;
    for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
  };
  walk(body);
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function extractTextFromHtml(html: string): string {
  return extractText(new DOMParser().parseFromString(html, 'text/html'));
}
