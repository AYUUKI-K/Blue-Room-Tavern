import { readFloor, validPostId } from './chat.js';
import { applyRepoMask, loadMaskConfig, parseExtraNames, sanitizeConfig, saveMaskConfig } from './mask.js';

const site = 'https://bluethe.cc.cd';
const maxLength = 8000;

function storyId(value) {
  if (validPostId(value)) return value;
  try {
    const url = new URL(value);
    const id = /^\/post\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (url.origin === site && validPostId(id)) return id;
  } catch { /* An incomplete link stays invalid. */ }
  return '';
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
      <label data-source>原作链接 <input name="source" type="text" placeholder="https://bluethe.cc.cd/post/…" maxlength="220"></label>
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
      <label>
        <span class="blue-room-preview-head">分享预览 <small data-count></small></span>
        <textarea name="preview" rows="7" readonly></textarea>
      </label>
      <p role="status"></p>
      <footer><button type="submit" class="blue-room-action">去确认 Repo</button></footer>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector('form');
  const source = form.elements.namedItem('source');
  const enabled = form.elements.namedItem('enabled');
  const maskUser = form.elements.namedItem('maskUser');
  const maskChar = form.elements.namedItem('maskChar');
  const mode = form.elements.namedItem('mode');
  const style = form.elements.namedItem('style');
  const customChar = form.elements.namedItem('customChar');
  const fixedText = form.elements.namedItem('fixedText');
  const extraInput = form.elements.namedItem('extraInput');
  const preview = form.elements.namedItem('preview');
  const maskOptions = form.querySelector('.blue-room-mask-options');
  const styleRow = style.closest('label');
  const customCharRow = form.querySelector('[data-field="customChar"]');
  const fixedTextRow = form.querySelector('[data-field="fixedText"]');
  const chipsContainer = form.querySelector('.blue-room-mask-chips');
  const countLabel = form.querySelector('[data-count]');
  const notice = form.querySelector('[role=status]');

  let current = null;
  let config = loadMaskConfig();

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

  function updateVisibility() {
    maskOptions.hidden = !config.enabled;
    const isFixed = config.mode === 'fixed';
    styleRow.hidden = isFixed;
    fixedTextRow.hidden = !isFixed;
    customCharRow.hidden = isFixed || config.style !== 'custom';
  }

  function renderPreview() {
    updateVisibility();
    if (!current) return;
    preview.value = applyRepoMask(current.text, current, config);
    const len = preview.value.length;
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
    source.value = current.postId ? `${site}/post/${current.postId}` : '';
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
      if (floor.querySelector('.blue-room-repo-floor')) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'blue-room-repo-floor';
      button.title = '把本楼层作为 Repo 发给原作者';
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-paper-plane';
      icon.setAttribute('aria-hidden', 'true');
      button.append(icon, document.createTextNode(' Repo'));
      floor.append(button);
    }
  }

  form.addEventListener('input', event => {
    if (event.target === source || event.target === extraInput) return;
    syncConfigFromForm();
    renderPreview();
  });

  form.addEventListener('change', event => {
    if (event.target === source || event.target === extraInput) return;
    syncConfigFromForm();
    renderPreview();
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
    preview.value = '';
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
    const repo = { postId, text: preview.value, masked: config.enabled };
    dialog.close();
    openReview(repo);
  });

  chat.addEventListener('click', click);
  const observer = new MutationObserver(records => {
    if (!records.some(record => [...record.addedNodes].some(node =>
      node instanceof Element && (node.matches('.mes, .mes_buttons') || node.querySelector('.mes_buttons'))))) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(addButtons);
  });
  observer.observe(chat, { childList: true, subtree: true });
  addButtons();

  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    chat.removeEventListener('click', click);
    chat.querySelectorAll('.blue-room-repo-floor').forEach(button => button.remove());
    dialog.remove();
  };
}
