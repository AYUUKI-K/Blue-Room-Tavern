import { createPanel } from './src/panel.js';

let panel;
let menuItem;
let menuObserver;

function attachEntry() {
  const menu = document.getElementById('extensionsMenu') ?? document.getElementById('extensions_settings2');
  if (!menu) return false;
  menuItem = document.createElement('button');
  menuItem.type = 'button';
  menuItem.className = 'list-group-item flex-container flexGap5 blue-room-menu-item';
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-book-open';
  icon.setAttribute('aria-hidden', 'true');
  menuItem.append(icon, document.createTextNode(' Blue Room 小剧场'));
  menuItem.addEventListener('click', () => {
    panel ??= createPanel();
    panel.open();
  });
  menu.append(menuItem);
  return true;
}

export function activate() {
  if (menuItem || menuObserver || !document.body || attachEntry()) return;
  menuObserver = new MutationObserver(() => {
    if (attachEntry()) {
      menuObserver.disconnect();
      menuObserver = undefined;
    }
  });
  menuObserver.observe(document.body, { childList: true, subtree: true });
}

export function deactivate() {
  menuObserver?.disconnect();
  menuObserver = undefined;
  menuItem?.remove();
  menuItem = undefined;
  panel?.dispose();
  panel = undefined;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', activate, { once: true });
} else {
  activate();
}
