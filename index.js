import { createPanel } from './src/panel.js';
import { listenForDrafts } from './src/chat.js';
import { attachRepo } from './src/repo.js';

let panel;
let menuItem;
let menuObserver;
let stopRepo;
let stopDrafts;

function openPanel(repo) {
  panel ??= createPanel();
  panel.open(repo);
}

function attachEntry() {
  const menu = document.getElementById('extensionsMenu') ?? document.getElementById('extensions_settings2');
  if (!menu) return false;
  menuItem = document.createElement('div');
  menuItem.setAttribute('role', 'button');
  menuItem.tabIndex = 0;
  menuItem.className = 'list-group-item flex-container flexGap5 interactable blue-room-menu-item';
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-book-open';
  icon.setAttribute('aria-hidden', 'true');
  menuItem.append(icon, document.createTextNode(' Blue Room 小剧场'));
  menuItem.addEventListener('click', () => openPanel());
  menuItem.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPanel();
    }
  });
  menu.append(menuItem);
  return true;
}

function attachRepoWhenReady() {
  if (stopRepo || !document.getElementById('chat')) return Boolean(stopRepo);
  stopRepo = attachRepo(openPanel);
  return true;
}

export function activate() {
  if (menuObserver || !document.body) return;
  stopDrafts ??= listenForDrafts();
  const hasMenu = Boolean(menuItem) || attachEntry();
  const hasRepo = attachRepoWhenReady();
  if (hasMenu && hasRepo) return;
  menuObserver = new MutationObserver(() => {
    const menuDone = Boolean(menuItem) || attachEntry();
    const repoDone = attachRepoWhenReady();
    if (menuDone && repoDone) {
      menuObserver.disconnect();
      menuObserver = undefined;
    }
  });
  menuObserver.observe(document.body, { childList: true, subtree: true });
}

export function deactivate() {
  stopRepo?.();
  stopDrafts?.();
  stopRepo = undefined;
  stopDrafts = undefined;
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
