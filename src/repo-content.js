const HTML_MARKUP = /<(?:style|div|span|section|article|aside|table|p|h[1-6]|header|footer|main|details|summary|blockquote|ul|ol|li|hr|br|img|svg|strong|em|b|i|a|pre|code)(?=[\s/>])[^>]*>/i;
const FENCE = /^ {0,3}((\x60|~)\2{2,})([^\r\n]*)\r?\n([\s\S]*?)^ {0,3}\1\2*[ \t]*(?=\r?$)/gm;
const TAG = /<!--[\s\S]*?-->|<(\/?)([\p{L}_][\p{L}\p{N}_:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>|\[(\/?)([\p{L}_][\p{L}\p{N}_:-]*)\]/gu;
const INTERNAL_TAGS = ['think', 'thinking', 'thought', 'updatevariable'];

function canContainHtml(info, body) {
  return info.trim() ? /^html?(?:\s|$)/i.test(info.trim()) : body.trimStart().startsWith('<');
}

export function hasHtmlMarkup(text) {
  const candidate = String(text ?? '').replace(FENCE, (_, _fence, _mark, info, body) =>
    canContainHtml(info, body) ? body : '');
  return HTML_MARKUP.test(candidate);
}

export function normalizeRepoHtml(text) {
  const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\x60': '&#96;', '~': '&#126;' };
  return String(text ?? '').replace(FENCE, (whole, _fence, _mark, info, body) => {
    if (canContainHtml(info, body) && HTML_MARKUP.test(body)) return body.trimEnd();
    return '<pre>' + whole.replace(/[&<>\x60~]/g, char => escaped[char]) + '</pre>';
  });
}

export function parseExcludedTags(input) {
  const entries = Array.isArray(input) ? input : String(input ?? '').split(/[\s,，、；;]+/u);
  const names = new Set();
  for (const entry of entries) {
    const label = String(entry ?? '').trim().toLowerCase();
    const match = /^(?:<([\p{L}_][\p{L}\p{N}_:-]*)>|\[([\p{L}_][\p{L}\p{N}_:-]*)\]|([\p{L}_][\p{L}\p{N}_:-]*))$/u.exec(label);
    if (match) names.add(match[1] ?? match[2] ?? match[3]);
  }
  return [...names];
}

export function filterRepoContent(value, { stripInternalTags = true, excludedTags = [] } = {}) {
  const text = String(value ?? '');
  const internal = new Set(stripInternalTags ? INTERNAL_TAGS : []);
  const tags = new Set([...internal, ...excludedTags]);
  if (!tags.size) return text;

  const literalFences = [...text.matchAll(FENCE)]
    .filter(match => !canContainHtml(match[3], match[4]));
  const open = new Map();
  const removed = [];
  let fenceIndex = 0;
  let detailsDepth = 0;
  let rawTag = '';
  let openExcluded = 0;
  for (const match of text.matchAll(TAG)) {
    const [token, angleClose, angleName, bracketClose, bracketName] = match;
    const name = (angleName ?? bracketName)?.toLowerCase();
    if (!name) continue;
    const start = match.index;
    const end = start + token.length;
    while (literalFences[fenceIndex] &&
      literalFences[fenceIndex].index + literalFences[fenceIndex][0].length <= start) fenceIndex++;
    if (literalFences[fenceIndex]?.index <= start) continue;

    const closing = Boolean(angleClose ?? bracketClose);
    const selfClosing = angleName && /\/>$/.test(token);
    if (rawTag) {
      if (angleName && name === rawTag && closing) rawTag = '';
      continue;
    }
    if (angleName && !closing && !selfClosing && !openExcluded && !tags.has(name) &&
        ['style', 'script', 'textarea'].includes(name)) rawTag = name;
    if (angleName && name === 'details' && !selfClosing) {
      detailsDepth = Math.max(0, detailsDepth + (closing ? -1 : 1));
    }
    if (!tags.has(name) || (angleName && name === 'summary' && detailsDepth)) continue;

    const key = (angleName ? '<' : '[') + name;
    const starts = open.get(key) ?? [];
    if (closing) {
      const from = starts.pop();
      if (from !== undefined) {
        openExcluded--;
        removed.push([from, end]);
      }
      else if (internal.has(name)) removed.push([start, end]);
    } else if (selfClosing) {
      removed.push([start, end]);
    } else {
      openExcluded++;
      starts.push(start);
      open.set(key, starts);
    }
  }
  // Interrupted responses can end inside a built-in internal block.
  for (const [key, starts] of open) {
    if (starts.length && internal.has(key.slice(1))) removed.push([starts[0], text.length]);
  }

  let cursor = 0;
  let result = '';
  for (const [start, end] of removed.sort((a, b) => a[0] - b[0])) {
    if (start > cursor) result += text.slice(cursor, start);
    cursor = Math.max(cursor, end);
  }
  if (!removed.length) return text;
  return (result + text.slice(cursor)).replace(FENCE, (whole, _fence, _mark, info, body) =>
    (!info.trim() || /^html?(?:\s|$)/i.test(info.trim())) && !body.trim() ? '' : whole);
}
