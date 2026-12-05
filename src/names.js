const STORAGE_KEY = 'blue-room-tavern:name-map-v1';

function readContext() {
  return globalThis.SillyTavern?.getContext?.();
}

function getCharKey() {
  const ctx = readContext();
  if (!ctx) return 'global';
  const char = ctx.characters?.[ctx.characterId];
  if (char?.avatar) return `char:${char.avatar}`;
  if (ctx.groupId) return `group:${ctx.groupId}`;
  if (ctx.name2) return `name:${ctx.name2}`;
  return 'global';
}

function getChatId() {
  const ctx = readContext();
  const id = ctx?.getCurrentChatId?.() ?? ctx?.chatId;
  return id != null && String(id).trim() ? String(id).trim() : null;
}

function getSaveKey() {
  const charKey = getCharKey();
  const chatId = getChatId();
  return chatId ? `${charKey}::chat:${chatId}` : charKey;
}

function readAll() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(all) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* Ignore restricted storage */
  }
}

export function loadNameMap() {
  const all = readAll();
  const entry = all[getSaveKey()] ?? all[getCharKey()];
  return {
    charName: typeof entry?.charName === 'string' ? entry.charName : '',
    userName: typeof entry?.userName === 'string' ? entry.userName : '',
    autoApply: typeof entry?.autoApply === 'boolean' ? entry.autoApply : true,
  };
}

export function saveNameMap(entry) {
  const normalized = {
    charName: String(entry?.charName ?? '').trim(),
    userName: String(entry?.userName ?? '').trim(),
    autoApply: typeof entry?.autoApply === 'boolean' ? entry.autoApply : true,
  };
  const all = readAll();
  all[getSaveKey()] = normalized;
  writeAll(all);
  return normalized;
}

/**
 * Replace {{keyword}}, <keyword>, and standalone keyword placeholders safely.
 */
export function replacePlaceholder(text, keyword, replacement) {
  const target = String(replacement ?? '').trim();
  const source = String(text ?? '');
  if (!target || !source) return { text: source, changed: false };

  const patterns = [
    new RegExp(`\\{\\{\\s*${keyword}\\s*\\}\\}`, 'gi'),
    new RegExp(`<\\s*${keyword}\\s*>`, 'gi'),
    new RegExp(`(?<![a-zA-Z0-9_-])${keyword}(?![a-zA-Z0-9_-])`, 'gi'),
  ];

  let next = source;
  for (const re of patterns) {
    next = next.replace(re, () => target);
  }
  return { text: next, changed: next !== source };
}

/**
 * Apply configured char/user name replacements to prompt text.
 */
export function applyPromptNames(text, overrides = loadNameMap()) {
  let next = String(text ?? '');
  const summary = [];
  const charRes = replacePlaceholder(next, 'char', overrides.charName);
  next = charRes.text;
  if (charRes.changed) summary.push(`char → ${overrides.charName.trim()}`);

  const userRes = replacePlaceholder(next, 'user', overrides.userName);
  next = userRes.text;
  if (userRes.changed) summary.push(`user → ${overrides.userName.trim()}`);

  return { text: next, changed: summary.length > 0, summary };
}

/**
 * Apply configured placeholder replacement directly to SillyTavern's chat input box.
 */
export function applyToInputBox(overrides = loadNameMap()) {
  const input = document.getElementById('send_textarea');
  if (!(input instanceof HTMLTextAreaElement)) {
    globalThis.toastr?.warning?.('找不到酒馆输入框。', '名称替换');
    return false;
  }
  if (!input.value.trim()) {
    globalThis.toastr?.info?.('输入框当前为空。', '名称替换');
    return false;
  }
  if (!overrides.charName.trim() && !overrides.userName.trim()) {
    globalThis.toastr?.warning?.('请先填写需要替换的角色名或用户名。', '名称替换');
    return false;
  }
  const result = applyPromptNames(input.value, overrides);
  if (!result.changed) {
    globalThis.toastr?.info?.('未在输入框中检测到 char / user 占位符。', '名称替换');
    return false;
  }
  input.value = result.text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  globalThis.toastr?.success?.(result.summary.join('，'), '名称替换');
  return true;
}

/**
 * Create the per-character Name Replacement modal dialog.
 */
export function createNameDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-names';
  dialog.setAttribute('aria-labelledby', 'blue-room-names-title');
  dialog.innerHTML = `
    <form>
      <header>
        <div>
          <h2 id="blue-room-names-title">名称替换</h2>
          <small data-card-label></small>
        </div>
        <button type="button" class="blue-room-action" data-close>关闭</button>
      </header>
      <p class="blue-room-names-desc">将小剧场或输入框中的 <code>{{char}}</code> / <code>&lt;char&gt;</code> / <code>char</code> 与 <code>user</code> 替换为指定名称（按当前角色卡存档单独记忆，留空则不替换）。</p>
      <label>角色名 (char)
        <input name="charName" type="text" maxlength="80">
      </label>
      <label>用户名 (user)
        <input name="userName" type="text" maxlength="80">
      </label>
      <div class="blue-room-names-quick">
        <button type="button" class="blue-room-action" data-fill-current>填入当前酒馆名</button>
      </div>
      <label class="blue-room-repo-toggle">
        <input name="autoApply" type="checkbox" checked>
        发送 / 填入小剧场时自动替换
      </label>
      <footer>
        <button type="button" class="blue-room-action" data-apply-input>替换输入框</button>
        <button type="submit" class="blue-room-action">保存</button>
      </footer>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector('form');
  const cardLabel = form.querySelector('[data-card-label]');
  const charInput = form.elements.namedItem('charName');
  const userInput = form.elements.namedItem('userName');
  const autoApply = form.elements.namedItem('autoApply');

  function readFormEntry() {
    return {
      charName: charInput.value.trim(),
      userName: userInput.value.trim(),
      autoApply: autoApply.checked,
    };
  }

  function open() {
    const ctx = readContext();
    const current = loadNameMap();
    const chatId = getChatId();
    cardLabel.textContent = chatId
      ? `当前存档：${ctx?.name2 || '全局'} · ${chatId}`
      : `当前角色卡：${ctx?.name2 || '全局默认'}`;
    charInput.placeholder = ctx?.name2 ? `当前角色：${ctx.name2}` : '留空不替换 char';
    userInput.placeholder = ctx?.name1 ? `当前用户：${ctx.name1}` : '留空不替换 user';
    charInput.value = current.charName;
    userInput.value = current.userName;
    autoApply.checked = current.autoApply;
    dialog.showModal();
  }

  form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  form.querySelector('[data-fill-current]').addEventListener('click', () => {
    const ctx = readContext();
    if (ctx?.name2) charInput.value = ctx.name2;
    if (ctx?.name1) userInput.value = ctx.name1;
  });
  form.querySelector('[data-apply-input]').addEventListener('click', () => {
    const saved = saveNameMap(readFormEntry());
    if (applyToInputBox(saved)) dialog.close();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    saveNameMap(readFormEntry());
    globalThis.toastr?.success?.('名称替换设置已保存', 'Blue Room');
    dialog.close();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
  });

  return {
    open,
    dispose() {
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
