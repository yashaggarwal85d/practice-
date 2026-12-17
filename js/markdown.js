// Tiny, safe markdown renderer. Escapes HTML first, then applies a
// conservative subset: headings, bold/italic, inline code, fenced code,
// lists, blockquotes, tables, links, images and `___` blanks.

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const KW = {
  sql: 'select|from|where|join|left|right|inner|outer|full|on|group|by|order|having|limit|offset|insert|into|values|update|set|delete|create|table|index|as|and|or|not|null|is|in|exists|distinct|count|sum|avg|min|max|case|when|then|else|end|union|all|with|over|partition|row_number|rank|dense_rank|asc|desc|primary|key|foreign|references|between|like',
  rust: 'fn|let|mut|pub|struct|enum|impl|trait|use|mod|match|if|else|for|while|loop|in|return|self|Self|crate|super|where|as|ref|move|async|await|const|static|type|dyn|Box|Vec|Option|Some|None|Result|Ok|Err|String|usize|i32|i64|u32|u64|f64|bool|true|false|break|continue|unsafe',
  default: 'function|const|let|var|return|if|else|for|while|class|def|import|from|export|new|this|self|true|false|null|None|True|False|public|private|static|void|int|long|string|struct|fn|let|mut|in|of|async|await|try|catch|except|raise|throw|lambda|yield|break|continue|elif|and|or|not',
};

function highlight(code, lang) {
  const words = KW[(lang || '').toLowerCase()] || KW.default;
  const re = new RegExp(
    `(--[^\\n]*|//[^\\n]*|#[^\\n]*)|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*')|\\b(${words})\\b|\\b(\\d+(?:\\.\\d+)?)\\b`,
    lang && lang.toLowerCase() === 'sql' ? 'gi' : 'g'
  );
  // Work on raw text, escape each piece.
  let out = '';
  let last = 0;
  code.replace(re, (m, c, s, k, n, idx) => {
    out += esc(code.slice(last, idx));
    if (c) out += `<span class="tok-c">${esc(c)}</span>`;
    else if (s) out += `<span class="tok-s">${esc(s)}</span>`;
    else if (k) out += `<span class="tok-k">${esc(k)}</span>`;
    else if (n) out += `<span class="tok-n">${esc(n)}</span>`;
    last = idx + m.length;
    return m;
  });
  out += esc(code.slice(last));
  return out;
}

function inline(s) {
  // s is already escaped
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s
    .replace(/!\[([^\]]*)\]\((https?:[^)\s]+|[\w./-]+)\)/g, '<img alt="$1" src="$2" loading="lazy">')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,;:!?])/g, '$1<em>$2</em>')
    .replace(/_{3,}/g, '<span class="blank"></span>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}

export function md(src) {
  if (src == null) return '';
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  let para = [];
  const flush = () => {
    if (para.length) { out.push(`<p>${inline(esc(para.join('\n'))).replace(/\n/g, '<br>')}</p>`); para = []; }
  };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+-]*)/);
    if (fence) {
      flush();
      const lang = fence[1];
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${highlight(buf.join('\n'), lang)}</code></pre>`);
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { flush(); out.push(`<h${h[1].length + 1}>${inline(esc(h[2]))}</h${h[1].length + 1}>`); i++; continue; }
    if (/^\s*>/.test(line)) {
      flush();
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(buf.join('\n'))}</blockquote>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(esc(c.trim())));
      const head = row(line);
      i += 2;
      const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const li = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
        if (!m) {
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
          break;
        }
        items.push(m[2]);
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(esc(t))}</li>`).join('')}</${tag}>`);
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return out.join('');
}
