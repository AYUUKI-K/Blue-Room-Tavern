import { hasHtmlMarkup, normalizeRepoHtml, parseExcludedTags } from './repo-content.js';

export const STORAGE_KEY = 'blue-room-tavern:repo-mask-v2';
const LEGACY_STORAGE_KEY = 'blue-room-tavern:repo-mask-v1';
export const MASK_MODES = ['keepEdge', 'full', 'fixed'];
export const MASK_STYLES = {
  block: '█',
  star: '*',
  dot: '●',
  heart: '❤',
  flower: '✿',
  paw: '🐾',
  sparkle: '✨',
};

const DEFAULT_CONFIG = {
  enabled: true,
  maskUser: true,
  maskChar: true,
  mode: 'full',
  style: 'block',
  customChar: '█',
  fixedText: '***',
  extraNames: [],
  stripInternalTags: true,
  excludedTags: [],
};

function firstGrapheme(value, fallback = '█') {
  const trimmed = String(value ?? '').trim();
  const chars = Array.from(trimmed);
  return chars.length ? chars[0] : fallback;
}

function dedupeStrings(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/**
 * Strip dangerous tags, event handlers, and javascript: URLs from Repo HTML.
 */
export function sanitizeRepoHtml(html) {
  let clean = normalizeRepoHtml(html);
  clean = clean.replace(/<\s*(script|iframe|object|embed|form|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  clean = clean.replace(/<\s*(script|iframe|object|embed|form|meta|link|base)\b[^>]*\/?>/gi, '');
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/(href|src|action|formaction|xlink:href)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, '$1=$2#$2');
  return clean.trim();
}

/**
 * Normalize and validate persisted or form-supplied Repo mask configuration.
 */
export function sanitizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = MASK_MODES.includes(src.mode) ? src.mode : DEFAULT_CONFIG.mode;
  const styleKeys = [...Object.keys(MASK_STYLES), 'custom'];
  const style = styleKeys.includes(src.style) ? src.style : DEFAULT_CONFIG.style;
  const customChar = firstGrapheme(src.customChar, DEFAULT_CONFIG.customChar);
  const fixedRaw = String(src.fixedText ?? DEFAULT_CONFIG.fixedText).trim();
  const fixedText = fixedRaw ? fixedRaw.slice(0, 16) : DEFAULT_CONFIG.fixedText;
  const extraNames = Array.isArray(src.extraNames) ? dedupeStrings(src.extraNames) : [];

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_CONFIG.enabled,
    maskUser: typeof src.maskUser === 'boolean' ? src.maskUser : DEFAULT_CONFIG.maskUser,
    maskChar: typeof src.maskChar === 'boolean' ? src.maskChar : DEFAULT_CONFIG.maskChar,
    mode,
    style,
    customChar,
    fixedText,
    extraNames,
    stripInternalTags: typeof src.stripInternalTags === 'boolean' ? src.stripInternalTags : DEFAULT_CONFIG.stripInternalTags,
    excludedTags: Array.isArray(src.excludedTags) ? parseExcludedTags(src.excludedTags) : [],
  };
}

/**
 * Load Repo mask configuration from localStorage, falling back to defaults.
 */
export function loadMaskConfig() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) return sanitizeConfig(JSON.parse(raw));
    const legacyRaw = globalThis.localStorage?.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      const migrated = sanitizeConfig({ ...(legacy && typeof legacy === 'object' ? legacy : {}), mode: 'full' });
      saveMaskConfig(migrated);
      return migrated;
    }
    return sanitizeConfig(DEFAULT_CONFIG);
  } catch {
    return sanitizeConfig(DEFAULT_CONFIG);
  }
}

/**
 * Persist Repo mask configuration to localStorage without throwing on restricted storage.
 */
export function saveMaskConfig(config) {
  const normalized = sanitizeConfig(config);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Ignore storage quota or sandbox restrictions. */
  }
  return normalized;
}

/**
 * Split user-entered blocklist words by common delimiters and deduplicate.
 */
export function parseExtraNames(input) {
  return dedupeStrings(String(input ?? '').split(/[\n,，、；;]+/));
}

/**
 * Format a matched name/word according to the selected mask mode and style.
 */
export function formatMaskedWord(word, config) {
  const normalized = sanitizeConfig(config);
  if (normalized.mode === 'fixed') {
    return normalized.fixedText.trim() || '***';
  }
  const ch = normalized.style === 'custom'
    ? normalized.customChar
    : (MASK_STYLES[normalized.style] ?? '█');
  const chars = Array.from(String(word ?? ''));
  if (normalized.mode === 'full') {
    return ch.repeat(Math.max(chars.length, 2));
  }
  if (chars.length <= 1) return ch;
  if (chars.length === 2) return `${chars[0]}${ch}`;
  return `${chars[0]}${ch.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

function maskHtmlTextNodes(html, regex, config) {
  if (typeof DOMParser === 'undefined' || typeof NodeFilter === 'undefined') {
    return html.replace(/(<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>|<[^>]+>)|([^<]+)/gi, (whole, skip, text) =>
      skip ? skip : text.replace(regex, match => formatMaskedWord(match, config)));
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const element of doc.body.querySelectorAll('[alt], [title], [aria-label], [placeholder]')) {
    for (const name of ['alt', 'title', 'aria-label', 'placeholder']) {
      const value = element.getAttribute(name);
      if (value) element.setAttribute(name, value.replace(regex, match => formatMaskedWord(match, config)));
    }
  }
  const walker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || ['STYLE', 'SCRIPT', 'NOSCRIPT'].includes(parent.tagName)) continue;
    textNodes.push(node);
  }
  for (const textNode of textNodes) {
    const value = textNode.nodeValue ?? '';
    if (!value) continue;
    regex.lastIndex = 0;
    if (!regex.test(value)) continue;
    regex.lastIndex = 0;
    textNode.nodeValue = value.replace(regex, match => formatMaskedWord(match, config));
  }
  const headStyles = [...doc.head.querySelectorAll('style')].map(el => el.outerHTML).join('\n');
  return [headStyles, doc.body.innerHTML].filter(Boolean).join('\n');
}

/**
 * Apply name masking for Repo previews while preserving HTML/CSS tags and styles.
 */
export function applyRepoMask(text, { userNames = [], charNames = [], extraPending = [] } = {}, config = DEFAULT_CONFIG) {
  const sourceText = String(text ?? '');
  const isHtml = hasHtmlMarkup(sourceText);
  const baseText = isHtml ? sanitizeRepoHtml(sourceText) : sourceText;

  const normalized = sanitizeConfig(config);
  if (!normalized.enabled) return baseText;

  const targets = [];
  if (normalized.maskUser) targets.push(...userNames);
  if (normalized.maskChar) targets.push(...charNames);
  targets.push(...normalized.extraNames, ...extraPending);

  const unique = dedupeStrings(targets).sort((a, b) => Array.from(b).length - Array.from(a).length || b.length - a.length);
  if (!unique.length) return baseText;

  const pattern = unique.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const regex = new RegExp(pattern, 'giu');

  if (isHtml) {
    return maskHtmlTextNodes(baseText, regex, normalized);
  }
  return baseText.replace(regex, match => formatMaskedWord(match, normalized));
}
