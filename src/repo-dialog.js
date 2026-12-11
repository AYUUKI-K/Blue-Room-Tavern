import { readFloor, validPostId } from './chat.js';
import { applyRepoMask, loadMaskConfig, parseExtraNames, saveMaskConfig } from './mask.js';
import { filterRepoContent, hasHtmlMarkup, parseExcludedTags } from './repo-content.js';

const site = 'https://bluethe.cc.cd';
const maxLength = 35000;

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
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
  <style>
    :root { color-scheme: light dark; }
    body { margin: 0; padding: 10px; font: 14px/1.6 system-ui, -apple-system, sans-serif; overflow-wrap: anywhere; }
    img, svg { max-width: 100%; }
  </style></head><body>${html}</body></html>`;
}

/**
 * Create the Repo configuration & masked-preview modal dialog.
 */
export function createRepoDialog(openReview) {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-shell blue-room-dialog blue-room-repo';
  dialog.setAttribute('aria-labelledby', 'blue-room-repo-title');
  dialog.innerHTML = `
    <form>
      <header class="blue-room-dialog-header">
        <div class="blue-room-heading"><h2 id="blue-room-repo-title">分享这层楼</h2></div>
        <button type="button" class="blue-room-action blue-room-close" data-close aria-label="关闭分享窗口">×</button>
      </header>
      <div class="blue-room-dialog-body blue-room-repo-body">
        <section class="blue-room-preview-block" aria-label="分享预览">
          <div class="blue-room-preview-head">
            <span>分享预览 <small data-count></small></span>
            <div class="blue-room-repo-preview-tabs" aria-label="预览方式" hidden>
              <button type="button" class="blue-room-repo-tab" data-preview-mode="render" aria-pressed="true">效果</button>
              <button type="button" class="blue-room-repo-tab" data-preview-mode="source" aria-pressed="false">源码</button>
            </div>
          </div>
          <div class="blue-room-render-preview" hidden></div>
          <textarea name="preview" rows="7" aria-label="可编辑的 Repo 源码"></textarea>
        </section>
        <aside class="blue-room-repo-settings" aria-label="分享设置">
          <label>
            <span class="blue-room-preview-head">原作链接 <small data-source-hint></small></span>
            <input name="source" type="text" placeholder="https://bluethe.cc.cd/post/…" maxlength="220" spellcheck="false">
          </label>
          <details class="blue-room-repo-rules">
            <summary><span>打码与排除</span><small data-mask-state></small></summary>
            <div class="blue-room-rule-body">
              <label class="blue-room-repo-toggle"><input name="enabled" type="checkbox" checked> 启用打码</label>
              <div class="blue-room-mask-options" data-mask-options>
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
                <label data-field="customChar">自定义字符 <input name="customChar" type="text" maxlength="4"></label>
                <label data-field="fixedText">固定打码文本 <input name="fixedText" type="text" maxlength="16" placeholder="***"></label>
                <div class="blue-room-mask-extra">
                  <label for="blue-room-repo-extra">手动屏蔽词</label>
                  <div class="blue-room-mask-add">
                    <input id="blue-room-repo-extra" name="extraInput" type="text" placeholder="用逗号分隔" maxlength="500">
                    <button type="button" class="blue-room-action" data-add-extra>添加</button>
                  </div>
                  <div class="blue-room-mask-chips" aria-label="已添加的手动屏蔽词"></div>
                </div>
              </div>
              <div class="blue-room-mask-options blue-room-exclusions">
                <label class="blue-room-repo-toggle"><input name="stripInternalTags" type="checkbox" checked> 自动清理思考和变量标签</label>
                <div class="blue-room-mask-extra">
                  <label for="blue-room-repo-tags">排除标签</label>
                  <div class="blue-room-mask-add">
                    <input id="blue-room-repo-tags" name="tagInput" type="text" placeholder="例如 status, 摘要" maxlength="500">
                    <button type="button" class="blue-room-action" data-add-tag>添加</button>
                  </div>
                  <div class="blue-room-mask-chips" data-excluded-tags aria-label="已添加的排除标签"></div>
                </div>
              </div>
            </div>
          </details>
        </aside>
      </div>
      <footer class="blue-room-dialog-footer">
        <p role="status"></p>
        <button type="button" class="blue-room-action" data-reset-preview>重置编辑</button>
        <button type="submit" class="blue-room-action blue-room-primary">去确认 Repo</button>
      </footer>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector('form');
  form.querySelector('details').open = matchMedia('(min-width: 641px)').matches;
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
  const stripInternal = form.elements.namedItem('stripInternalTags');
  const tagInput = form.elements.namedItem('tagInput');
  const preview = form.elements.namedItem('preview');
  const renderPreview = form.querySelector('.blue-room-render-preview');
  const previewTabs = form.querySelector('.blue-room-repo-preview-tabs');
  const renderTab = form.querySelector('[data-preview-mode="render"]');
  const sourceTab = form.querySelector('[data-preview-mode="source"]');
  const maskOptions = form.querySelector('[data-mask-options]');
  const maskState = form.querySelector('[data-mask-state]');
  const styleRow = style.closest('label');
  const customCharRow = form.querySelector('[data-field="customChar"]');
  const fixedTextRow = form.querySelector('[data-field="fixedText"]');
  const chipsContainer = form.querySelector('.blue-room-mask-chips');
  const excludedContainer = form.querySelector('[data-excluded-tags]');
  const countLabel = form.querySelector('[data-count]');
  const notice = form.querySelector('[role=status]');
  const reset = form.querySelector('[data-reset-preview]');
  const submit = form.querySelector('button[type=submit]');

  let current = null;
  let config;
  let viewMode = 'render';
  let renderedText = '';
  let generated;
  let generatedFrom;
  let refreshTimer;

  function renderChips(container, words) {
    container.replaceChildren();
    for (const word of words) {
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
      container.append(chip);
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
    stripInternal.checked = config.stripInternalTags;
    extraInput.value = '';
    tagInput.value = '';
    renderChips(chipsContainer, config.extraNames);
    renderChips(excludedContainer, config.excludedTags);
  }

  function syncConfigFromForm() {
    config = saveMaskConfig({
      ...config,
      enabled: enabled.checked,
      maskUser: maskUser.checked,
      maskChar: maskChar.checked,
      mode: mode.value,
      style: style.value,
      customChar: customChar.value || '█',
      fixedText: fixedText.value || '***',
      stripInternalTags: stripInternal.checked,
    });
  }

  function syncRuleControls() {
    maskState.textContent = config.enabled ? '打码已开启' : '打码已关闭';
    maskOptions.hidden = !config.enabled;
    const isFixed = config.mode === 'fixed';
    styleRow.hidden = isFixed;
    fixedTextRow.hidden = !isFixed;
    customCharRow.hidden = isFixed || config.style !== 'custom';
  }

  function refreshPreview() {
    clearTimeout(refreshTimer);
    const edited = preview.value !== generated.text;
    const prepared = edited ? prepare(preview.value) : generated;
    const { text, isHtml } = prepared;

    previewTabs.hidden = !isHtml;
    const showRender = isHtml && viewMode === 'render';
    renderPreview.hidden = !showRender;
    if (showRender && renderedText !== text) {
      renderedText = text;
      // A fresh sandboxed document also clears the prior card's scroll and document state.
      const frame = document.createElement('iframe');
      frame.className = 'blue-room-repo-iframe';
      frame.title = 'Repo 效果预览';
      frame.setAttribute('sandbox', '');
      frame.srcdoc = buildRepoSrcDoc(text);
      renderPreview.replaceChildren(frame);
    }
    preview.hidden = showRender;
    renderTab.setAttribute('aria-pressed', String(showRender));
    sourceTab.setAttribute('aria-pressed', String(!showRender));
    reset.disabled = !edited;
    const length = text.length;
    countLabel.textContent = `${length} / ${maxLength}`;
    submit.disabled = !length || length > maxLength;
    notice.textContent = length > maxLength ? `内容超过 ${maxLength} 字，可以在源码中裁剪。`
      : !length ? '没有可分享的内容。'
      : edited ? '确认页会显示按当前规则再次处理后的内容。' : '';
    return { text, isHtml };
  }

  function prepare(value) {
    const extraPending = parseExtraNames(extraInput.value);
    const text = applyRepoMask(filterRepoContent(value, config), { ...current, extraPending }, config).trim();
    return { text, isHtml: hasHtmlMarkup(text) };
  }

  function regeneratePreview(reset = false) {
    if (!current) return;
    const useOriginal = reset || preview.value === generated?.text;
    const key = JSON.stringify([config, extraInput.value]);
    if (key !== generatedFrom) {
      generated = prepare(current.text);
      generatedFrom = key;
    }
    if (useOriginal) preview.value = generated.text;
    syncRuleControls();
    return refreshPreview();
  }

  function scheduleRefresh(task) {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(task, 160);
  }

  function bindChipEditor(input, container, add, parse, key) {
    function update(words) {
      syncConfigFromForm();
      config = saveMaskConfig({ ...config, [key]: words });
      renderChips(container, config[key]);
      regeneratePreview();
    }
    function addWords() {
      const words = parse(input.value);
      if (!words.length) return;
      input.value = '';
      update([...config[key], ...words]);
    }
    add.addEventListener('click', addWords);
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      addWords();
    });
    container.addEventListener('click', event => {
      const button = event.target.closest?.('[data-remove-word]');
      if (button) update(config[key].filter(word => word !== button.dataset.removeWord));
    });
  }

  function open(index) {
    current = readFloor(index);
    if (!current) return;
    config = loadMaskConfig();
    generatedFrom = undefined;
    viewMode = 'render';
    source.value = current.postId ? `${site}/post/${current.postId}` : '';
    sourceHint.textContent = '已匹配本轮小剧场';
    notice.textContent = '';
    hydrateControls();
    dialog.showModal();
    regeneratePreview(true);
  }

  form.addEventListener('input', event => {
    if (event.target === source || event.target === tagInput) return;
    if (event.target === preview) {
      viewMode = 'source';
      reset.disabled = false;
      // Clearing a prior over-limit state lets a just-edited value be validated synchronously on submit.
      submit.disabled = false;
      scheduleRefresh(refreshPreview);
      return;
    }
    if (event.target === extraInput) {
      scheduleRefresh(() => regeneratePreview());
      return;
    }
    if (event.target === customChar || event.target === fixedText) {
      scheduleRefresh(updateRules);
      return;
    }
    updateRules();
  });

  function updateRules(reset = false) {
    syncConfigFromForm();
    return regeneratePreview(reset);
  }

  previewTabs.addEventListener('click', event => {
    const btn = event.target.closest?.('[data-preview-mode]');
    if (!btn) return;
    viewMode = btn.dataset.previewMode === 'source' ? 'source' : 'render';
    updateRules();
  });

  bindChipEditor(extraInput, chipsContainer, form.querySelector('[data-add-extra]'), parseExtraNames, 'extraNames');
  bindChipEditor(tagInput, excludedContainer, form.querySelector('[data-add-tag]'), parseExcludedTags, 'excludedTags');
  reset.addEventListener('click', () => {
    updateRules(true);
  });

  form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    clearTimeout(refreshTimer);
    current = null;
    source.value = '';
    sourceHint.textContent = '';
    preview.value = '';
    renderPreview.replaceChildren();
    renderedText = '';
    generated = undefined;
    generatedFrom = undefined;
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
    const { text, isHtml } = updateRules();
    if (submit.disabled) return;
    const repo = { postId, text, masked: config.enabled, isHtml };
    dialog.close();
    openReview(repo);
  });

  return {
    open,
    dispose() {
      clearTimeout(refreshTimer);
      dialog.remove();
    },
  };
}
