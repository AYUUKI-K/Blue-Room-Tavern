import { readTheme } from './theme.js';
import { getTavern, recordDraftNameReplacement, usePrompt, validPostId } from './chat.js';
import { checkAndUpdateExtension } from './updates.js';
import { createNameDialog } from './names.js';

const site = new URL('https://bluethe.cc.cd/');
const library = new URL('/tavern', site);
const readyTimeout = 12000;

export function createPanel() {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-panel';
  dialog.setAttribute('aria-labelledby', 'blue-room-panel-title');
  dialog.innerHTML = `
    <header class="blue-room-bar">
      <div class="blue-room-heading"><span>小剧场书库</span><h2 id="blue-room-panel-title">Blue Room</h2></div>
      <button type="button" class="blue-room-action blue-room-names-btn">名称替换</button>
      <button type="button" class="blue-room-action blue-room-update">检查更新</button>
      <a class="blue-room-action blue-room-external" target="_blank" rel="noopener noreferrer" aria-label="打开网站">
        <span class="blue-room-external-label">打开网站</span><span aria-hidden="true">↗</span>
      </a>
      <button type="button" class="blue-room-action blue-room-close" aria-label="关闭 Blue Room" autofocus>×</button>
    </header>
    <div class="blue-room-status" role="status"></div>
    <iframe class="blue-room-frame" title="Blue Room 小剧场书库"></iframe>
  `;
  const frame = dialog.querySelector('iframe');
  const status = dialog.querySelector('.blue-room-status');
  const namesButton = dialog.querySelector('.blue-room-names-btn');
  const updateButton = dialog.querySelector('.blue-room-update');
  const closeButton = dialog.querySelector('.blue-room-close');
  const nameDialog = createNameDialog(recordDraftNameReplacement);
  dialog.querySelector('a').href = site.href;
  namesButton.addEventListener('click', () => nameDialog.open());
  closeButton.addEventListener('click', () => dialog.close());
  updateButton.addEventListener('click', async () => {
    if (updateButton.disabled) return;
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
  let pendingRepo;
  let sending = false;
  let timeout;
  let animationFrame;
  let opener;
  let afterClose;
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');
  const themeObserver = new MutationObserver(scheduleTheme);
  document.body.append(dialog);

  function sendTheme() {
    if (!dialog.open || !loaded) return;
    const theme = readTheme(dialog);
    frame.contentWindow?.postMessage({ type: 'blue-room:theme', ...theme }, site.origin);
  }

  function scheduleTheme() {
    cancelAnimationFrame(animationFrame);
    animationFrame = requestAnimationFrame(sendTheme);
  }

  function deliverRepo() {
    if (!liteReady || !pendingRepo) return;
    frame.contentWindow?.postMessage({ type: 'blue-room:repo-draft', ...pendingRepo }, site.origin);
    pendingRepo = null;
  }

  async function receive(event) {
    if (event.origin !== site.origin || event.source !== frame.contentWindow || !event.data) return;
    const request = event.data;
    if (request.type === 'blue-room:ready' || request.type === 'blue-room:lite-ready') {
      ready = true;
      clearTimeout(timeout);
      status.hidden = true;
      sendTheme();
      if (request.type === 'blue-room:lite-ready') {
        liteReady = true;
        event.source.postMessage({ type: 'blue-room:lite-connected' }, site.origin);
        deliverRepo();
      }
      return;
    }
    if (request.type !== 'blue-room:prompt' || !liteReady || !dialog.open || sending ||
      !['send', 'draft'].includes(request.action) || !Number.isSafeInteger(request.id) ||
      !validPostId(request.postId) || typeof request.text !== 'string' ||
      !request.text.trim() || request.text.length > 250000) return;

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
      event.source.postMessage({ type: 'blue-room:prompt-result', id: request.id, error }, site.origin);
    }
  }

  function stopTheme() {
    themeObserver.disconnect();
    darkScheme.removeEventListener('change', scheduleTheme);
    cancelAnimationFrame(animationFrame);
  }

  frame.addEventListener('load', sendTheme);
  window.addEventListener('message', receive);
  dialog.addEventListener('close', () => {
    stopTheme();
    if (afterClose) {
      afterClose();
      afterClose = undefined;
    } else {
      opener?.focus();
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
  });

  return {
    open(repo) {
      if (repo) pendingRepo = repo;
      deliverRepo();
      if (dialog.open) return;
      opener = document.activeElement;
      dialog.showModal();
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      darkScheme.addEventListener('change', scheduleTheme);
      if (loaded) {
        sendTheme();
        if (!ready) {
          clearTimeout(timeout);
          status.textContent = '正在连接 Blue Room…';
          status.hidden = false;
          frame.src = library.href;
          timeout = setTimeout(() => {
            if (!ready) status.textContent = '暂未收到网站响应。可以点右上角「打开网站」。';
          }, readyTimeout);
          return;
        }
        if (liteReady) frame.contentWindow?.postMessage({ type: 'blue-room:panel-open' }, site.origin);
        return;
      }
      loaded = true;
      status.textContent = '正在连接 Blue Room…';
      frame.src = library.href;
      timeout = setTimeout(() => {
        if (!ready) status.textContent = '暂未收到网站响应。可以点右上角「打开网站」。';
      }, readyTimeout);
    },
    dispose() {
      clearTimeout(timeout);
      stopTheme();
      nameDialog.dispose();
      window.removeEventListener('message', receive);
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
