import { readTheme } from './theme.js';

const site = new URL('https://bluethe.cc.cd/');
const readyTimeout = 12000;

export function createPanel() {
  const dialog = document.createElement('dialog');
  dialog.className = 'blue-room-panel';
  dialog.setAttribute('aria-labelledby', 'blue-room-panel-title');
  dialog.innerHTML = `
    <header class="blue-room-bar">
      <div class="blue-room-heading"><span>小剧场书库</span><h2 id="blue-room-panel-title">Blue Room</h2></div>
      <a class="blue-room-action blue-room-external" target="_blank" rel="noopener noreferrer">打开网站 ↗</a>
      <button type="button" class="blue-room-action blue-room-close" aria-label="关闭 Blue Room" autofocus>×</button>
    </header>
    <div class="blue-room-status" role="status"></div>
    <iframe class="blue-room-frame" title="Blue Room 小剧场书库"></iframe>
  `;
  const frame = dialog.querySelector('iframe');
  const status = dialog.querySelector('.blue-room-status');
  dialog.querySelector('a').href = site.href;
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads');
  frame.setAttribute('allow', `clipboard-write ${site.origin}`);

  let loaded = false;
  let ready = false;
  let timeout;
  let animationFrame;
  let opener;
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

  function receive(event) {
    if (event.origin !== site.origin || event.source !== frame.contentWindow || event.data?.type !== 'blue-room:ready') return;
    ready = true;
    clearTimeout(timeout);
    status.hidden = true;
    sendTheme();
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
    opener?.focus();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
  });

  return {
    open() {
      if (dialog.open) return;
      opener = document.activeElement;
      dialog.showModal();
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
      darkScheme.addEventListener('change', scheduleTheme);
      if (loaded) {
        sendTheme();
        return;
      }
      loaded = true;
      status.textContent = '正在连接 Blue Room…';
      frame.src = site.href;
      timeout = setTimeout(() => {
        if (!ready) status.textContent = '暂未收到网站响应。可以点右上角「打开网站」。';
      }, readyTimeout);
    },
    dispose() {
      clearTimeout(timeout);
      stopTheme();
      window.removeEventListener('message', receive);
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
