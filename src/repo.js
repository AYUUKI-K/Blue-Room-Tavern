import { getFloorRepoPostId, getTavern, readFloor, validPostId } from './chat.js';
import { applyRepoMask, hasHtmlMarkup, loadMaskConfig, parseExtraNames, sanitizeConfig, sanitizeRepoHtml, saveMaskConfig } from './mask.js';

const site = 'https://bluethe.cc.cd';
const maxLength = 20000;

function storyId(value) {
  if (validPostId(value)) return value;
  try {
    const url = new URL(value);
    const id = /^\/post\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (url.origin === site && validPostId(id)) return id;
  } catch { /* An incomplete link stays invalid. */ }
  return '';
}

function buildRepoSrcDoc(html) {
  const safe = sanitizeRepoHtml(html);
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    :root { color-scheme: light dark; }
    html, body { margin: 0; padding: 10px; font: 14px/1.6 system-ui, -apple-system, sans-serif; word-break: break-word; }
  </style></head><body>${safe}</body></html>`;
}

export function attachRepo(openReview) {
  const chat = document.getElementById('chat');
  if (!chat) return () => {};
  let frame;
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-repo';
  dialog.setAttribute('aria-labelledby', 'blue-room-repo-title');
  dialog.innerHTML = `
    <form>
      <header><h2 id="blue-room-repo-title">分享这层楼</h2><button type="button" class="blue-room-action" data-close>关闭</button></header>
      <label data-source>
        <span class="blue-room-preview-head">原作链接 <small data-source-hint></small></span>
        <input name="source" type="text" placeholder="https://bluethe.cc.cd/post/…" maxlength="220">
      </label>
      <label class="blue-room-repo-toggle"><input name="enabled" type="checkbox" checked> 启用打码</label>
      <div class="blue-room-mask-options">
        <div class="blue-room-mask-checks">
          <label class="blue-room-repo-toggle"><input name="maskUser" type="checkbox" checked> 打码用户名</label>
          <label class="blue-room-repo-toggle"><input name="maskChar" type="checkbox" checked> 打码角色名</label>
        </div>
        <div class="blue-room-mask-grid">
          <label>打码方式
            <select name="mode">
              <option value="keepEdge">首尾保留</option>
              <option value="full">完整遮罩</option>
              <option value="fixed">固定文本</option>
            </select>
          </label>
          <label>打码样式
            <select name="style">
              <option value="block">█ 黑块</option>
              <option value="star">* 星号</option>
              <option value="dot">● 圆点</option>
              <option value="heart">❤ 爱心</option>
              <option value="flower">✿ 花朵</option>
              <option value="paw">🐾 爪印</option>
              <option value="sparkle">✨ 闪光</option>
              <option value="custom">自定义</option>
            </select>
          </label>
        </div>
        <div class="blue-room-mask-conditional">
          <label data-field="customChar">自定义字符 <input name="customChar" type="text" maxlength="4" placeholder="输入一个字符"></label>
          <label data-field="fixedText">固定打码文本 <input name="fixedText" type="text" maxlength="16" placeholder="***"></label>
        </div>
        <div class="blue-room-mask-extra">
          <label>手动屏蔽词
            <div class="blue-room-mask-add">
              <input name="extraInput" type="text" placeholder="逗号或换行分隔，回车/点击添加" maxlength="500">
              <button type="button" class="blue-room-action" data-add-extra>添加</button>
            </div>
          </label>
          <div class="blue-room-mask-chips" aria-label="已添加的手动屏蔽词"></div>
        </div>
      </div>
      <div class="blue-room-preview-block">
        <div class="blue-room-preview-head">
          <span>分享预览 <small data-count></small></span>
          <div class="blue-room-repo-preview-tabs" hidden>
            <button type="button" class="blue-room-repo-tab" data-preview-mode="render" aria-pressed="true">渲染预览</button>
            <button type="button" class="blue-room-repo-tab" data-preview-mode="source" aria-pressed="false">源码</button>
          </div>
        </div>
        <iframe class="blue-room-repo-iframe" sandbox="" title="CSS Repo 渲染预览" hidden></iframe>
        <textarea name="preview" rows="7" readonly></textarea>
      </div>
      <p role="status"></p>
      <footer><button type="submit" class="blue-room-action">去确认 Repo</button></footer>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector('form');
  const source = form.elements.namedItem('source');
  const sourceHint = form.querySelector('[data-source-hint]');
  const enabled = form.elements.namedItem('enabled');
  const maskUser = form.elements.namedItem('maskUser');
  const maskChar = form.elements.namedItem('maskChar');
  const mode = form.elements.namedItem('mode');
  const style = form.elements.namedItem('style');
  const customChar = form.elements.namedItem('customChar');
  const fixedText = form.elements.namedItem('fixedText');
  const extraInput = form.elements.namedItem('extraInput');
  const preview = form.elements.namedItem('preview');
  const previewFrame = form.querySelector('.blue-room-repo-iframe');
  const previewTabs = form.querySelector('.blue-room-repo-preview-tabs');
  const renderTab = form.querySelector('[data-preview-mode="render"]');
  const sourceTab = form.querySelector('[data-preview-mode="source"]');
  const maskOptions = form.querySelector('.blue-room-mask-options');
  const styleRow = style.closest('label');
  const customCharRow = form.querySelector('[data-field="customChar"]');
  const fixedTextRow = form.querySelector('[data-field="fixedText"]');
  const chipsContainer = form.querySelector('.blue-room-mask-chips');
  const countLabel = form.querySelector('[data-count]');
  const notice = form.querySelector('[role=status]');

  let current = null;
  let config = loadMaskConfig();
  let viewMode = 'render';

  function renderChips() {
    chipsContainer.replaceChildren();
    if (!config.extraNames.length) return;
    for (const word of config.extraNames) {
      const chip = document.createElement('span');
      chip.className = 'blue-room-mask-chip';
      const label = document.createElement('span');
      label.textContent = word;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'blue-room-mask-chip-remove';
      remove.setAttribute('aria-label', `移除 ${word}`);
      remove.dataset.removeWord = word;
      remove.textContent = '×';
      chip.append(label, remove);
      chipsContainer.append(chip);
    }
  }

  function hydrateControls() {
    enabled.checked = config.enabled;
    maskUser.checked = config.maskUser;
    maskChar.checked = config.maskChar;
    mode.value = config.mode;
    style.value = config.style;
    customChar.value = config.customChar;
    fixedText.value = config.fixedText;
    extraInput.value = '';
    renderChips();
  }

  function syncConfigFromForm() {
    config = saveMaskConfig(sanitizeConfig({
      enabled: enabled.checked,
      maskUser: maskUser.checked,
      maskChar: maskChar.checked,
      mode: mode.value,
      style: style.value,
      customChar: customChar.value || '█',
      fixedText: fixedText.value || '***',
      extraNames: config.extraNames,
    }));
  }

  function updateVisibility(isHtml) {
    maskOptions.hidden = !config.enabled;
    const isFixed = config.mode === 'fixed';
    styleRow.hidden = isFixed;
    fixedTextRow.hidden = !isFixed;
    customCharRow.hidden = isFixed || config.style !== 'custom';

    previewTabs.hidden = !isHtml;
    const showRender = isHtml && viewMode === 'render';
    previewFrame.hidden = !showRender;
    preview.hidden = showRender;
    renderTab.setAttribute('aria-pressed', String(showRender));
    sourceTab.setAttribute('aria-pressed', String(!showRender));
  }

  function renderPreview() {
    if (!current) return;
    const extraPending = parseExtraNames(extraInput.value);
    const maskedText = applyRepoMask(current.text, { ...current, extraPending }, config);
    const isHtml = hasHtmlMarkup(maskedText);
    preview.value = maskedText;
    if (isHtml) {
      previewFrame.srcdoc = buildRepoSrcDoc(maskedText);
    } else {
      previewFrame.removeAttribute('srcdoc');
    }
    updateVisibility(isHtml);
    const len = maskedText.length;
    countLabel.textContent = `${len} / ${maxLength}`;
    notice.textContent = len > maxLength ? `这一层超过 ${maxLength} 字，暂时无法分享。` : '';
  }

  function addExtraWords() {
    const words = parseExtraNames(extraInput.value);
    if (!words.length) return;
    config = saveMaskConfig({
      ...config,
      extraNames: [...config.extraNames, ...words],
    });
    extraInput.value = '';
    renderChips();
    renderPreview();
  }

  function open(index) {
    current = readFloor(index);
    if (!current) return;
    config = loadMaskConfig();
    viewMode = 'render';
    source.value = current.postId ? `${site}/post/${current.postId}` : '';
    sourceHint.textContent = current.postId
      ? (current.sourceFromFloor ? '已匹配本轮小剧场（可修改）' : '已匹配最近使用的小剧场（可修改）')
      : '未检测到记录，请粘贴原作链接';
    notice.textContent = '';
    hydrateControls();
    renderPreview();
    dialog.showModal();
  }

  function click(event) {
    const button = event.target.closest?.('.blue-room-repo-floor');
    const message = button?.closest('.mes[mesid]');
    if (message) open(Number(message.getAttribute('mesid')));
  }

  function addButtons() {
    for (const floor of chat.querySelectorAll('.mes[mesid] .mes_buttons')) {
      const message = floor.closest('.mes[mesid]');
      const index = Number(message?.getAttribute('mesid'));
      const existing = floor.querySelector('.blue-room-repo-floor');
      const allowed = Number.isInteger(index) && Boolean(getFloorRepoPostId(index));
      if (!allowed) {
        existing?.remove();
        continue;
      }
      if (existing) continue;
      const button = document.createElement('div');
      button.setAttribute('role', 'button');
      button.tabIndex = 0;
      button.className = 'mes_button blue-room-repo-floor fa-solid fa-paper-plane interactable';
      button.title = '一键 Repo 到 Blue Room';
      button.setAttribute('aria-label', '一键 Repo 到 Blue Room');
      floor.append(button);
    }
  }

  form.addEventListener('input', event => {
    if (event.target === source) return;
    if (event.target === extraInput) {
      renderPreview();
      return;
    }
    syncConfigFromForm();
    renderPreview();
  });

  form.addEventListener('change', event => {
    if (event.target === source || event.target === extraInput) return;
    syncConfigFromForm();
    renderPreview();
  });

  previewTabs.addEventListener('click', event => {
    const btn = event.target.closest?.('[data-preview-mode]');
    if (!btn) return;
    viewMode = btn.dataset.previewMode === 'source' ? 'source' : 'render';
    updateVisibility(hasHtmlMarkup(preview.value));
  });

  form.querySelector('[data-add-extra]').addEventListener('click', addExtraWords);
  extraInput.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addExtraWords();
  });

  chipsContainer.addEventListener('click', event => {
    const btn = event.target.closest?.('[data-remove-word]');
    if (!btn) return;
    const target = btn.dataset.removeWord;
    config = saveMaskConfig({
      ...config,
      extraNames: config.extraNames.filter(word => word !== target),
    });
    renderChips();
    renderPreview();
  });

  form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    current = null;
    source.value = '';
    sourceHint.textContent = '';
    preview.value = '';
    previewFrame.removeAttribute('srcdoc');
    notice.textContent = '';
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!current) return;
    const postId = storyId(source.value.trim());
    if (!postId) {
      notice.textContent = '请填写 Blue Room 的原作链接。';
      source.focus();
      return;
    }
    if (!preview.value.trim() || preview.value.length > maxLength) return;
    const isHtml = hasHtmlMarkup(preview.value);
    const repo = { postId, text: preview.value, masked: config.enabled, isHtml };
    dialog.close();
    openReview(repo);
  });

  chat.addEventListener('click', click);
  chat.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const button = event.target.closest?.('.blue-room-repo-floor');
    const message = button?.closest('.mes[mesid]');
    if (!message) return;
    event.preventDefault();
    open(Number(message.getAttribute('mesid')));
  });

  const observer = new MutationObserver(records => {
    if (!records.some(record => [...record.addedNodes].some(node =>
      node instanceof Element && (node.matches('.mes, .mes_buttons') || node.querySelector('.mes_buttons'))))) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(addButtons);
  });
  observer.observe(chat, { childList: true, subtree: true });

  const context = getTavern();
  const events = context?.eventTypes ?? context?.event_types;
  const sourceBus = context?.eventSource;
  const scheduleButtons = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(addButtons);
  };
  const watchedEvents = ['MESSAGE_SENT', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'CHAT_CHANGED']
    .map(name => events?.[name])
    .filter(Boolean);
  if (sourceBus) {
    for (const eventName of watchedEvents) sourceBus.on(eventName, scheduleButtons);
  }
  addButtons();

  return () => {
    observer.disconnect();
    if (sourceBus) {
      for (const eventName of watchedEvents) sourceBus.removeListener(eventName, scheduleButtons);
    }
    cancelAnimationFrame(frame);
    chat.removeEventListener('click', click);
    chat.querySelectorAll('.blue-room-repo-floor').forEach(button => button.remove());
    dialog.remove();
  };
}
