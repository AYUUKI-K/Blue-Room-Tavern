import { getTavern, subscribeTavernEvents } from './chat.js';

const WHITE = [255, 255, 255, 1];
const BLACK = [0, 0, 0, 1];
const CLEAR = [0, 0, 0, 0];
const MEDIA = 'img, video, canvas, object, embed';
const INLINE_BLOCKS = 'div, section, article, aside, main, header, footer, details, blockquote, table, p, ul, ol';
const GRADIENT_TOKENS = /url\("(?:[^"\\]|\\.)*"\)|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|\btransparent\b/gi;
const LIGHT_LIMIT = 0.215;

let colorReader;

function parseColor(value, cache) {
  if (!cache.has(value)) {
    colorReader ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
      .getContext('2d', { willReadFrequently: true });
    colorReader.clearRect(0, 0, 1, 1);
    colorReader.fillStyle = 'transparent';
    colorReader.fillStyle = value;
    colorReader.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colorReader.getImageData(0, 0, 1, 1).data;
    cache.set(value, [r, g, b, a / 255]);
  }
  return cache.get(value);
}

function composite(top, bottom) {
  const alpha = top[3] + bottom[3] * (1 - top[3]);
  if (!alpha) return CLEAR;
  const rgb = top.slice(0, 3).map((channel, i) => (
    channel * top[3] + bottom[i] * bottom[3] * (1 - top[3])
  ) / alpha);
  return [...rgb, alpha];
}

function luminance([r, g, b]) {
  const linear = [r, g, b].map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function mix(from, to, amount) {
  return from.map((value, i) => value + (to[i] - value) * amount);
}

function cssColor([r, g, b, alpha]) {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha})`;
}

function readableColor(color, background) {
  const base = luminance(background) + 0.05;
  const ratio = candidate => {
    const ink = luminance(composite(candidate, background)) + 0.05;
    return Math.max(ink, base) / Math.min(ink, base);
  };
  if (ratio(color) >= 4.5) return color;
  const endpoint = ratio(WHITE) >= ratio(BLACK) ? WHITE : BLACK;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 8; i++) {
    const middle = (low + high) / 2;
    if (ratio(mix(color, endpoint, middle)) < 4.55) low = middle;
    else high = middle;
  }
  return mix(color, endpoint, high);
}

function getPaint(style, cache) {
  const background = parseColor(style.backgroundColor, cache);
  if (!style.backgroundImage.includes('gradient(') || style.backgroundClip?.includes('text')) return background;
  const stops = style.backgroundImage.match(GRADIENT_TOKENS)?.filter(stop => !stop.startsWith('url('));
  if (!stops?.length) return background;
  const colors = stops.map(stop => composite(parseColor(stop, cache), background));
  return CLEAR.map((_, i) => colors.reduce((sum, color) => sum + color[i], 0) / colors.length);
}

function getBox(element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height, area: width * height };
}

function getBackdrop(element, cache) {
  let color = CLEAR;
  for (let parent = element.parentElement; parent && color[3] < 1; parent = parent.parentElement) {
    color = composite(color, getPaint(getComputedStyle(parent), cache));
  }
  return composite(color, WHITE);
}

function getFrameDocument(frame) {
  try {
    const doc = frame.contentDocument;
    const awaitsSource = frame.hasAttribute('srcdoc') || !['', 'about:blank'].includes(frame.getAttribute('src') ?? '');
    return doc?.body && (!awaitsSource || doc.URL !== 'about:blank') ? doc : null;
  } catch {
    return null;
  }
}

function readTargetTone(element, doc, box, cache) {
  const backdrop = getBackdrop(element, cache);
  const root = doc?.body ?? element;
  const view = root.ownerDocument.defaultView;
  const framePaint = doc ? getPaint(getComputedStyle(element), cache) : CLEAR;
  const pagePaint = doc ? composite(getPaint(view.getComputedStyle(doc.documentElement), cache), framePaint) : CLEAR;
  const rootPaint = getPaint(view.getComputedStyle(root), cache);
  const base = composite(rootPaint, composite(pagePaint, backdrop));
  const area = doc
    ? { left: 0, top: 0, width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight }
    : box;
  const regions = [];

  for (const child of root.querySelectorAll('*')) {
    if (child.namespaceURI !== 'http://www.w3.org/1999/xhtml' || child.matches(MEDIA)) continue;
    const style = view.getComputedStyle(child);
    if (style.visibility !== 'visible' || Number(style.opacity) === 0) continue;
    const paint = getPaint(style, cache);
    if (!paint[3]) continue;
    const rect = child.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    regions.push({ rect, paint });
  }

  let lightPoints = 0;
  const grid = 5;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const x = area.left + area.width * (col + 0.5) / grid;
      const y = area.top + area.height * (row + 0.5) / grid;
      let color = base;
      for (const { rect, paint } of regions) {
        if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) {
          color = composite(paint, color);
        }
      }
      if (luminance(color) >= LIGHT_LIMIT) lightPoints++;
    }
  }

  return { element, doc, lightShare: lightPoints / (grid * grid), weight: box.area };
}

function inspectMessage(message) {
  const cache = new Map();
  const results = [];
  let unreadableFrames = 0;

  for (const frame of message.querySelectorAll('iframe')) {
    const box = getBox(frame);
    if (!box.area || getComputedStyle(frame).visibility !== 'visible') continue;
    const doc = getFrameDocument(frame);
    if (doc) results.push(readTargetTone(frame, doc, box, cache));
    else unreadableFrames++;
  }

  const containers = new Set();
  for (const element of message.querySelectorAll(INLINE_BLOCKS)) {
    if (element.closest('pre, code') || element.querySelector('iframe')) continue;
    let ancestor = element.parentElement;
    while (ancestor !== message && !containers.has(ancestor)) ancestor = ancestor.parentElement;
    if (containers.has(ancestor)) continue;
    const style = getComputedStyle(element);
    const painted = getPaint(style, cache)[3] > 0 || style.backgroundImage !== 'none';
    if (!(painted || element.style.color) || style.visibility !== 'visible' || Number(style.opacity) === 0) continue;
    const box = getBox(element);
    if (box.width < 24 || box.height < 12) continue;
    containers.add(element);
    results.push(readTargetTone(element, null, box, cache));
  }

  return { results, unreadableFrames };
}

function setTemporaryStyle(element, property, value, undo) {
  const previous = element.style.getPropertyValue(property);
  const priority = element.style.getPropertyPriority(property);
  const hadStyle = element.hasAttribute('style');
  element.style.setProperty(property, value, 'important');
  const applied = element.style.getPropertyValue(property);
  undo.push(() => {
    if (element.style.getPropertyValue(property) !== applied || element.style.getPropertyPriority(property) !== 'important') return;
    if (previous) element.style.setProperty(property, previous, priority);
    else element.style.removeProperty(property);
    if (!hadStyle && !element.style.length) element.removeAttribute('style');
  });
}

function readThemePalette() {
  const chat = document.getElementById('chat') ?? document.body;
  const chatStyle = getComputedStyle(chat);
  const composer = document.getElementById('send_form');
  const composerStyle = composer && getComputedStyle(composer);
  const cache = new Map();
  const variable = name => parseColor(chatStyle.getPropertyValue(`--SmartTheme${name}Color`).trim(), cache);
  const ui = composite(
    composerStyle ? getPaint(composerStyle, cache) : CLEAR,
    composite(variable('BlurTint'), [30, 32, 38, 1]),
  );
  const surface = composite(getPaint(chatStyle, cache), ui);
  const ink = parseColor(chatStyle.color, cache);
  const quote = variable('Quote');
  const accent = quote[3] ? composite(quote, ui) : composite(ink, ui);
  const outline = composerStyle && parseFloat(composerStyle.borderTopWidth) > 0
    ? parseColor(composerStyle.borderTopColor, cache)
    : variable('Border');
  const border = composite(outline, ui);
  return {
    ui,
    ink,
    accent,
    border,
    dark: luminance(surface) < 0.16 ? mix(surface, BLACK, 0.18) : mix([14, 16, 20, 1], surface, 0.18),
    light: luminance(surface) > 0.55 ? mix(surface, WHITE, 0.17) : mix([250, 249, 247, 1], surface, 0.10),
  };
}

function paintTarget({ element, doc, lightShare }, theme, wasLight, undo) {
  const cache = new Map();
  const root = doc?.documentElement ?? element;
  const view = root.ownerDocument.defaultView;
  const flip = (lightShare >= 0.5) === wasLight;
  const base = theme[wasLight ? 'dark' : 'light'];
  const colors = new Map();
  const patches = [];
  const add = (node, property, value) => patches.push([node, property, value]);

  function shade(color) {
    const value = luminance(color);
    const light = (value >= LIGHT_LIMIT) !== flip;
    const level = flip ? 1 - Math.sqrt(value) : Math.sqrt(value);
    const surface = light
      ? mix(theme.light, theme.dark, (1 - level) * 0.16)
      : mix(theme.dark, theme.light, level * 0.16);
    return [...surface.slice(0, 3), color[3]];
  }

  if (doc) add(element, 'background-color', cssColor(base));
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
      || node.closest(`head, script, style, template, ${MEDIA}, iframe`)) continue;
    const style = view.getComputedStyle(node);
    const parent = colors.get(node.parentElement);
    const original = style.color;
    const text = parseColor(original, cache);
    const originalBackground = parseColor(style.backgroundColor, cache);
    const fill = !doc && node === root && !originalBackground[3] ? base : shade(originalBackground);
    const backgroundColor = cssColor(fill);
    let backgroundImage = style.backgroundImage;
    if (backgroundImage.includes('gradient(') && !style.backgroundClip.includes('text')) {
      backgroundImage = backgroundImage.replace(GRADIENT_TOKENS, token => (
        token.startsWith('url(') ? token : cssColor(shade(parseColor(token, cache)))
      ));
      if (backgroundImage !== style.backgroundImage) add(node, 'background-image', backgroundImage);
    }
    if (fill[3]) add(node, 'background-color', backgroundColor);
    const paint = getPaint({ backgroundColor, backgroundImage, backgroundClip: style.backgroundClip }, cache);
    const background = composite(paint, parent?.background ?? base);
    const colorful = Math.max(...text.slice(0, 3)) - Math.min(...text.slice(0, 3)) > 28;
    const accented = node.matches('a, mark, q') || (parent?.accented && original === parent.original)
      || (colorful && original !== parent?.original);
    const color = text[3] ? cssColor(readableColor(accented ? theme.accent : theme.ink, background)) : null;
    if (color && (color !== parent?.color || original !== parent?.original)) add(node, 'color', color);

    for (const side of ['top', 'right', 'bottom', 'left']) {
      if (Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) <= 0) continue;
      const border = parseColor(style.getPropertyValue(`border-${side}-color`), cache);
      if (!border[3]) continue;
      const ink = readableColor(theme.accent, background);
      const blend = mix(background, ink, 0.36);
      add(node, `border-${side}-color`, cssColor([...blend.slice(0, 3), border[3]]));
    }
    colors.set(node, { background, original, accented, color });
  }
  for (const [node, property, value] of patches) setTemporaryStyle(node, property, value, undo);
}

function getStandaloneToneWidget() {
  return document.getElementById('theater-tone');
}

function notify(type, message) {
  globalThis.toastr?.[type]?.(message, '小剧场换色');
}

/**
 * Manage per-floor light/dark tone switching with coexistence support for standalone Theater-Tone.
 */
export function createFloorToneManager(onStateChange = () => {}) {
  const toned = new Map();
  let themeFrame = 0;
  let themeSignature = '';
  let theme;

  function restoreFloor(index, silent = false) {
    const entry = toned.get(index);
    if (!entry) return false;
    for (const undo of entry.undo.reverse()) undo();
    for (const paintUndo of entry.paint.reverse()) paintUndo();
    toned.delete(index);
    onStateChange();
    if (!silent) notify('info', '已恢复该楼层原色');
    return true;
  }

  function restoreAll() {
    if (!toned.size) return;
    for (const index of [...toned.keys()]) restoreFloor(index, true);
  }

  function refreshTheme() {
    if (!toned.size) return;
    const next = readThemePalette();
    const signature = JSON.stringify(next);
    if (signature === themeSignature) return;
    theme = next;
    themeSignature = signature;
    for (const [index, entry] of toned.entries()) {
      const chat = document.getElementById('chat');
      const content = chat?.querySelector(`:scope > .mes[mesid="${index}"] .mes_text`);
      if (!content || entry.targets.some(({ element, doc }) => !content.contains(element) || (doc && getFrameDocument(element) !== doc))) {
        restoreFloor(index, true);
        continue;
      }
      for (const paintUndo of entry.paint.reverse()) paintUndo();
      entry.paint.length = 0;
      for (const target of entry.targets) paintTarget(target, theme, entry.wasLight, entry.paint);
    }
  }

  function scheduleTheme() {
    if (!toned.size || themeFrame) return;
    themeFrame = requestAnimationFrame(() => {
      themeFrame = 0;
      refreshTheme();
    });
  }

  function onStandaloneCaptureClick(event) {
    const trigger = event.target?.closest?.('#theater-tone > .theater-tone-button, #theater-tone-settings [data-action="tone"]');
    if (!trigger) return;
    const lastIndex = (getTavern()?.chat?.length ?? 0) - 1;
    if (lastIndex >= 0 && toned.has(lastIndex)) {
      restoreFloor(lastIndex, true);
    }
  }

  function toggleFloor(index) {
    if (toned.has(index)) {
      restoreFloor(index, false);
      return;
    }
    const standalone = getActiveStandaloneTone(index);
    if (standalone) {
      standalone.querySelector('.theater-tone-button')?.click();
      return;
    }

    const chat = document.getElementById('chat');
    const content = chat?.querySelector(`:scope > .mes[mesid="${index}"] .mes_text`);
    if (!content) return;

    const { results, unreadableFrames } = inspectMessage(content);
    if (!results.length) {
      if (content.querySelector('details:not([open])')) notify('info', '请先展开该楼层的小剧场，再点一次换色');
      else notify('info', unreadableFrames ? '该楼层的前端尚未加载或无法读取' : '该楼层没有可改色的 HTML');
      return;
    }

    const light = results.reduce((sum, target) => sum + target.lightShare * target.weight, 0);
    const total = results.reduce((sum, target) => sum + target.weight, 0);
    const wasLight = light >= total / 2;

    theme = readThemePalette();
    themeSignature = JSON.stringify(theme);

    const entry = {
      targets: results,
      wasLight,
      paint: [],
      undo: [],
    };

    for (const target of results) {
      paintTarget(target, theme, wasLight, entry.paint);
      if (target.doc) {
        const onLoad = () => {
          if (getFrameDocument(target.element) !== target.doc) restoreFloor(index, true);
        };
        target.element.addEventListener('load', onLoad);
        entry.undo.push(() => target.element.removeEventListener('load', onLoad));
      }
    }

    toned.set(index, entry);
    onStateChange();
    notify('success', `已切换为${wasLight ? '暗' : '亮'}色系${unreadableFrames ? '（部分前端无法读取）' : ''}`);
  }

  function getActiveStandaloneTone(index) {
    const lastIndex = (getTavern()?.chat?.length ?? 0) - 1;
    if (index < 0 || index !== lastIndex) return null;
    const widget = getStandaloneToneWidget();
    return widget?.hasAttribute('data-tone') ? widget : null;
  }

  function isFloorToned(index) {
    return toned.has(index) || Boolean(getActiveStandaloneTone(index));
  }

  const themeObserver = new MutationObserver(scheduleTheme);
  const attrOptions = { attributes: true, attributeFilter: ['class', 'style'] };
  themeObserver.observe(document.documentElement, attrOptions);
  themeObserver.observe(document.body, attrOptions);
  let standaloneWidget;
  const toneAttributeObserver = new MutationObserver(onStateChange);
  function syncStandaloneWidget() {
    const widget = getStandaloneToneWidget();
    if (widget === standaloneWidget) return;
    toneAttributeObserver.disconnect();
    standaloneWidget = widget;
    if (widget) toneAttributeObserver.observe(widget, { attributes: true, attributeFilter: ['data-tone'] });
    onStateChange();
  }
  syncStandaloneWidget();
  const standaloneObserver = new MutationObserver(syncStandaloneWidget);
  standaloneObserver.observe(document.body, { subtree: true, childList: true });
  document.addEventListener('click', onStandaloneCaptureClick, true);

  const unsubscribeEvents = subscribeTavernEvents({
    CHAT_CHANGED: restoreAll,
    MESSAGE_DELETED: restoreAll,
    MESSAGE_EDITED: id => restoreFloor(Number(id), true),
    MESSAGE_UPDATED: id => restoreFloor(Number(id), true),
    MESSAGE_SWIPED: id => restoreFloor(Number(id), true),
  });

  return {
    toggleFloor,
    isFloorToned,
    dispose() {
      restoreAll();
      cancelAnimationFrame(themeFrame);
      themeObserver.disconnect();
      standaloneObserver.disconnect();
      toneAttributeObserver.disconnect();
      document.removeEventListener('click', onStandaloneCaptureClick, true);
      unsubscribeEvents();
    },
  };
}
