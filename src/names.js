const STORAGE_KEY = 'blue-room-tavern:name-map-v1';

function readContext() {
  return globalThis.SillyTavern?.getContext?.();
}

function getCharKey() {
  const ctx = readContext();
  if (!ctx) return 'global';
  if (ctx.groupId != null && ctx.groupId !== '') return `group:${ctx.groupId}`;
  const char = ctx.characters?.[ctx.characterId];
  if (char?.avatar) return `char:${char.avatar}`;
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

function readNameSettings() {
  const all = readAll();
  const chatId = getChatId();
  const charKey = getCharKey();
  const saved = chatId ? all[`${charKey}::chat:${chatId}`] : null;
  const fallback = all[charKey];
  const entry = saved ?? fallback;
  return {
    chatId,
    inherited: Boolean(chatId && saved == null && fallback != null),
    map: {
      charName: typeof entry?.charName === 'string' ? entry.charName : '',
      userName: typeof entry?.userName === 'string' ? entry.userName : '',
      autoApply: typeof entry?.autoApply === 'boolean' ? entry.autoApply : true,
    },
  };
}

export function loadNameMap() {
  return readNameSettings().map;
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

const placeholders = /\{\{\s*(char|user)\s*\}\}|<\s*(char|user)\s*>|\{\{[\s\S]*?\}\}|<!--[^]*?-->|<\/?[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>|(?<![\w-])(char|user)(?![\w-])/gi;

/**
 * Apply configured char/user name replacements to prompt text.
 */
export function applyPromptNames(text, overrides = loadNameMap()) {
  const source = String(text ?? '');
  const names = { char: overrides.charName?.trim(), user: overrides.userName?.trim() };
  const replaced = new Set();
  const result = source.replace(placeholders, (token, macro, bracket, bare) => {
    const key = (macro ?? bracket ?? bare)?.toLowerCase();
    const name = key && names[key];
    if (!name || name === token) return token;
    replaced.add(key);
    return name;
  });
  const summary = [...replaced].map(key => `${key} → ${names[key]}`);
  return { text: result, changed: replaced.size > 0, summary };
}

/**
 * Apply configured placeholder replacement directly to SillyTavern's chat input box.
 */
export function applyToInputBox(overrides = loadNameMap(), onReplace) {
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
  const previous = input.value;
  const result = applyPromptNames(previous, overrides);
  if (!result.changed) {
    globalThis.toastr?.info?.('未在输入框中检测到 char / user 占位符。', '名称替换');
    return false;
  }
  input.value = result.text;
  onReplace?.(input, previous, overrides);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  globalThis.toastr?.success?.(result.summary.join('，'), '名称替换');
  return true;
}

/**
 * Create the per-character Name Replacement modal dialog.
 */
export function createNameDialog(onReplace) {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-shell blue-room-dialog blue-room-names';
  dialog.setAttribute('aria-labelledby', 'blue-room-names-title');
  dialog.innerHTML = `
    <form>
      <header class="blue-room-dialog-header">
        <div class="blue-room-heading">
          <h2 id="blue-room-names-title">名称替换</h2>
          <small data-card-label></small>
        </div>
        <button type="button" class="blue-room-action blue-room-close" data-close aria-label="关闭名称替换">×</button>
      </header>
      <div class="blue-room-dialog-body">
        <p class="blue-room-names-desc">按存档保存。留空时保留原名。</p>
        <div class="blue-room-name-fields">
          <label><span>角色名 <code>{{char}}</code></span>
            <input name="charName" type="text" maxlength="80">
          </label>
          <label><span>用户名 <code>{{user}}</code></span>
            <input name="userName" type="text" maxlength="80">
          </label>
        </div>
        <button type="button" class="blue-room-action blue-room-fill-names" data-fill-current>填入当前酒馆名</button>
        <label class="blue-room-repo-toggle">
          <input name="autoApply" type="checkbox" checked>
          发送 / 填入小剧场时自动替换
        </label>
      </div>
      <footer class="blue-room-dialog-footer">
        <button type="button" class="blue-room-action" data-apply-input>替换输入框</button>
        <button type="submit" class="blue-room-action blue-room-primary">保存</button>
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
    const { map: current, chatId, inherited } = readNameSettings();
    cardLabel.textContent = chatId
      ? `${inherited ? '继承自角色默认 · ' : '当前存档：'}${ctx?.name2 || '全局'} · ${chatId}`
      : `当前角色卡：${ctx?.name2 || '全局默认'}`;
    cardLabel.title = cardLabel.textContent;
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
    if (applyToInputBox(saved, onReplace)) dialog.close();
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
