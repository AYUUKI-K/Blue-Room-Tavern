import { readTheme } from './theme.js';
import { getTavern, recordDraftNameReplacement, usePrompt, validPostId } from './chat.js';
import { checkAndUpdateExtension } from './updates.js';
import { createNameDialog } from './names.js';

const site = new URL('https://bluethe.cc.cd/');
const library = new URL('/tavern', site);
const readyTimeout = 12000;

export function createPanel() {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-shell blue-room-panel';
  dialog.setAttribute('aria-labelledby', 'blue-room-panel-title');
  dialog.innerHTML = `
    <header class="blue-room-bar">
      <div class="blue-room-heading"><h2 id="blue-room-panel-title">Blue Room</h2><span>小剧场书库</span></div>
      <details class="blue-room-tools">
        <summary class="blue-room-action"><i class="fa-solid fa-sliders" aria-hidden="true"></i> 工具</summary>
        <div class="blue-room-tool-menu">
          <button type="button" class="blue-room-action blue-room-names-btn"><i class="fa-solid fa-pen" aria-hidden="true"></i> 名称替换</button>
          <button type="button" class="blue-room-action blue-room-update"><i class="fa-solid fa-rotate" aria-hidden="true"></i> 检查更新</button>
          <a class="blue-room-action" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i> 打开网站</a>
        </div>
      </details>
      <button type="button" class="blue-room-action blue-room-close" aria-label="关闭 Blue Room" autofocus>×</button>
    </header>
    <div class="blue-room-status" role="status"></div>
    <iframe class="blue-room-frame" title="Blue Room 小剧场书库"></iframe>
  `;
  const frame = dialog.querySelector('iframe');
  const tools = dialog.querySelector('.blue-room-tools');
  const status = dialog.querySelector('.blue-room-status');
  const namesButton = dialog.querySelector('.blue-room-names-btn');
  const updateButton = dialog.querySelector('.blue-room-update');
  const closeButton = dialog.querySelector('.blue-room-close');
  let nameDialog;
  dialog.querySelector('a').href = site.href;
  namesButton.addEventListener('click', () => {
    tools.open = false;
    tools.querySelector('summary').focus();
    nameDialog ??= createNameDialog(recordDraftNameReplacement);
    nameDialog.open();
  });
  closeButton.addEventListener('click', () => dialog.close());
  updateButton.addEventListener('click', async () => {
    if (updateButton.disabled) return;
    tools.open = false;
    tools.querySelector('summary').focus();
    updateButton.disabled = true;
    updateButton.setAttribute('aria-busy', 'true');
    const result = await checkAndUpdateExtension({
      moduleUrl: import.meta.url,
      getContext: getTavern,
      onStatus(message) {
        status.textContent = message;
        status.hidden = false;
      },
    });
    if (!result.updated) {
      updateButton.disabled = false;
      updateButton.removeAttribute('aria-busy');
      setTimeout(() => {
        if (ready && status.textContent === result.message) status.hidden = true;
      }, 3000);
    }
  });
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads');
  frame.setAttribute('allow', `clipboard-write ${site.origin}`);

  let loaded = false;
  let ready = false;
  let liteReady = false;
  let supportsRepoAck = false;
  let deliveryId = 0;
  let pendingRepo;
  let sending = false;
  let timeout;
  let animationFrame;
  let lastTheme;
  let opener;
  let afterClose;
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');
  const themeObserver = new MutationObserver(scheduleTheme);
  document.body.append(dialog);

  function sendTheme() {
    if (!dialog.open || !loaded) return;
    const theme = readTheme(dialog);
    if (theme === lastTheme) return;
    lastTheme = theme;
    frame.contentWindow?.postMessage({ type: 'blue-room:theme', ...theme }, site.origin);
  }

  function scheduleTheme() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame(() => {
      animationFrame = undefined;
      sendTheme();
    });
  }

  function deliverRepo() {
    if (!liteReady || !pendingRepo) return;
    frame.contentWindow?.postMessage({ type: 'blue-room:repo-draft', ...pendingRepo.draft, deliveryId: pendingRepo.id }, site.origin);
    if (!supportsRepoAck) pendingRepo = null;
  }

  function waitForLibrary() {
    clearTimeout(timeout);
    ready = false;
    liteReady = false;
    status.textContent = '正在连接 Blue Room…';
    status.hidden = false;
    timeout = setTimeout(() => {
      if (!liteReady) status.textContent = '暂未收到书库响应。可以重新打开小窗或点「打开网站」。';
    }, readyTimeout);
  }

  async function receive(event) {
    if (event.origin !== site.origin || event.source !== frame.contentWindow || !event.data) return;
    const request = event.data;
    if (request.type === 'blue-room:ready' || request.type === 'blue-room:lite-ready') {
      lastTheme = undefined;
      sendTheme();
      if (request.type === 'blue-room:lite-ready') {
        ready = true;
        liteReady = true;
        supportsRepoAck = request.repoAck === true;
        clearTimeout(timeout);
        status.hidden = true;
        event.source.postMessage({ type: 'blue-room:lite-connected' }, site.origin);
        deliverRepo();
      }
      return;
    }
    if (request.type === 'blue-room:repo-received') {
      if (pendingRepo?.id === request.deliveryId) pendingRepo = null;
      return;
    }
    if (request.type !== 'blue-room:prompt' || !Number.isSafeInteger(request.id)) return;
    function reply(error) {
      event.source.postMessage({ type: 'blue-room:prompt-result', id: request.id, error }, site.origin);
    }
    if (!liteReady || !dialog.open) return reply('请先重新打开酒馆书库。');
    if (sending) return reply('酒馆正在发送小剧场，请稍等。');
    if (!['send', 'draft'].includes(request.action) || !validPostId(request.postId) ||
        typeof request.text !== 'string' || !request.text.trim()) return reply('小剧场内容无效。');
    if (request.text.length > 250000) return reply('提示词太长，超过酒馆单次处理上限。');

    sending = true;
    let error;
    try {
      afterClose = await usePrompt(request.action, request.postId, request.text);
      if (dialog.open) dialog.close();
      else {
        afterClose?.();
        afterClose = undefined;
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : '酒馆没有完成操作。';
    } finally {
      sending = false;
      reply(error);
    }
  }

  function stopTheme() {
    themeObserver.disconnect();
    darkScheme.removeEventListener('change', scheduleTheme);
    cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
  }

  frame.addEventListener('load', () => {
    lastTheme = undefined;
    sendTheme();
    if (supportsRepoAck) waitForLibrary();
    frame.contentWindow?.postMessage({ type: 'blue-room:ping' }, site.origin);
  });
  window.addEventListener('message', receive);
  dialog.addEventListener('close', () => {
    tools.open = false;
    stopTheme();
    if (afterClose) {
      afterClose();
      afterClose = undefined;
    } else {
      opener?.focus();
    }
  });
  dialog.addEventListener('click', event => {
    if (!tools.contains(event.target)) tools.open = false;
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
  });
  dialog.addEventListener('cancel', event => {
    if (!tools.open) return;
    event.preventDefault();
    tools.open = false;
    tools.querySelector('summary').focus();
  });

  return {
    open(repo) {
      if (repo) pendingRepo = { id: ++deliveryId, draft: repo };
      if (dialog.open) {
        deliverRepo();
        return;
      }
      opener = document.activeElement;
      dialog.showModal();
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      darkScheme.addEventListener('change', scheduleTheme);
      if (loaded) {
        sendTheme();
        if (!ready) {
          waitForLibrary();
          frame.src = library.href;
          return;
        }
        deliverRepo();
        if (liteReady) frame.contentWindow?.postMessage({ type: 'blue-room:panel-open' }, site.origin);
        return;
      }
      loaded = true;
      waitForLibrary();
      frame.src = library.href;
    },
    dispose() {
      clearTimeout(timeout);
      stopTheme();
      nameDialog?.dispose();
      window.removeEventListener('message', receive);
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
