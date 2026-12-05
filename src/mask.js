export const STORAGE_KEY = 'blue-room-tavern:repo-mask-v1';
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
  mode: 'keepEdge',
  style: 'block',
  customChar: '█',
  fixedText: '***',
  extraNames: [],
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
  };
}

/**
 * Load Repo mask configuration from localStorage, falling back to defaults.
 */
export function loadMaskConfig() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return sanitizeConfig(DEFAULT_CONFIG);
    return sanitizeConfig(JSON.parse(raw));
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

/**
 * Apply plain-text name masking for Repo previews using longest-first regex matching.
 */
export function applyRepoMask(text, { userNames = [], charNames = [] } = {}, config = DEFAULT_CONFIG) {
  const normalized = sanitizeConfig(config);
  if (!normalized.enabled) return text;

  const targets = [];
  if (normalized.maskUser) targets.push(...userNames);
  if (normalized.maskChar) targets.push(...charNames);
  targets.push(...normalized.extraNames);

  const unique = dedupeStrings(targets).sort((a, b) => Array.from(b).length - Array.from(a).length || b.length - a.length);
  if (!unique.length) return text;

  const pattern = unique.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return String(text ?? '').replace(new RegExp(pattern, 'giu'), match => formatMaskedWord(match, normalized));
}
