import { FLOOR_SYNC_EVENT, getFloorRepoPostId, getTavern, subscribeTavernEvents } from './chat.js';

/**
 * Mount compact Repo and Theater-Tone shortcut buttons on eligible mini-theater floor messages.
 */
export function attachRepoButtons(chat, { onOpenFloor, onToggleTone, isFloorToned }) {
  if (!chat) return { syncToneStates() {}, dispose() {} };
  let frame = 0;
  let delayedTimer = 0;
  let fullSync = false;
  const dirty = new Set();

  function syncToneButton(button, index) {
    if (!button) return;
    const active = Boolean(isFloorToned?.(index));
    if (button.getAttribute('aria-pressed') === String(active)) return;
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? '恢复本楼层小剧场原色' : '切换本楼层小剧场亮暗色';
  }

  function syncToneStates() {
    for (const button of chat.querySelectorAll('.blue-room-tone-floor')) {
      syncToneButton(button, Number(button.closest('.mes[mesid]')?.getAttribute('mesid')));
    }
  }

  function addButtons() {
    frame = 0;
    const messages = getTavern()?.chat ?? [];
    const floors = fullSync ? chat.querySelectorAll('.mes[mesid]') : dirty;
    for (const message of floors) {
      if (!chat.contains(message)) continue;
      const floor = message.querySelector('.mes_buttons');
      if (!floor) continue;
      const index = Number(message.getAttribute('mesid'));
      const existingRepo = floor.querySelector('.blue-room-repo-floor');
      let toneBtn = floor.querySelector('.blue-room-tone-floor');
      const allowed = Number.isInteger(index) && Boolean(getFloorRepoPostId(index, messages));
      if (!allowed) {
        existingRepo?.remove();
        toneBtn?.remove();
        continue;
      }
      if (!toneBtn && onToggleTone) {
        toneBtn = document.createElement('div');
        toneBtn.setAttribute('role', 'button');
        toneBtn.tabIndex = 0;
        toneBtn.className = 'mes_button blue-room-tone-floor fa-solid fa-circle-half-stroke interactable';
        toneBtn.setAttribute('aria-label', '切换本楼层小剧场亮暗色');
        floor.append(toneBtn);
      }
      syncToneButton(toneBtn, index);
      if (!existingRepo) {
        const repoBtn = document.createElement('div');
        repoBtn.setAttribute('role', 'button');
        repoBtn.tabIndex = 0;
        repoBtn.className = 'mes_button blue-room-repo-floor fa-solid fa-paper-plane interactable';
        repoBtn.title = '一键 Repo 到 Blue Room';
        repoBtn.setAttribute('aria-label', '一键 Repo 到 Blue Room');
        floor.append(repoBtn);
      }
    }
    fullSync = false;
    dirty.clear();
  }

  function queueSync() {
    if (!frame) frame = requestAnimationFrame(addButtons);
  }

  function scheduleButtons() {
    fullSync = true;
    queueSync();
  }

  function scheduleFloor(id) {
    if ((typeof id !== 'number' && typeof id !== 'string') || !/^\d+$/.test(String(id))) {
      scheduleButtons();
      return;
    }
    const floor = chat.querySelector(`.mes[mesid="${Number(id)}"]`);
    if (!floor) return;
    dirty.add(floor);
    queueSync();
  }

  function scheduleDelayed() {
    scheduleButtons();
    clearTimeout(delayedTimer);
    delayedTimer = setTimeout(scheduleButtons, 500);
  }

  function triggerElement(target) {
    const toneBtn = target?.closest?.('.blue-room-tone-floor');
    if (toneBtn) {
      const index = Number(toneBtn.closest('.mes[mesid]')?.getAttribute('mesid'));
      if (Number.isInteger(index)) onToggleTone?.(index);
      return true;
    }
    const repoBtn = target?.closest?.('.blue-room-repo-floor');
    if (repoBtn) {
      const index = Number(repoBtn.closest('.mes[mesid]')?.getAttribute('mesid'));
      if (Number.isInteger(index)) onOpenFloor(index);
      return true;
    }
    return false;
  }

  function click(event) {
    triggerElement(event.target);
  }

  function keydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target?.closest?.('.blue-room-tone-floor, .blue-room-repo-floor')) {
      event.preventDefault();
      triggerElement(event.target);
    }
  }

  const observer = new MutationObserver(records => {
    if (fullSync) return;
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target.matches('.mes[mesid]')) dirty.add(record.target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches('.mes[mesid]')) dirty.add(node);
        else if (node.matches('.mes_buttons')) {
          const floor = node.closest('.mes[mesid]');
          if (floor) dirty.add(floor);
        } else if (!record.target.closest?.('.mes[mesid]')) {
          for (const floor of node.querySelectorAll('.mes[mesid]')) dirty.add(floor);
        }
      }
    }
    if (dirty.size) queueSync();
  });
  observer.observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ['mesid'] });

  const unsubscribeEvents = subscribeTavernEvents({
    MESSAGE_SENT: scheduleFloor,
    MESSAGE_RECEIVED: scheduleFloor,
    CHARACTER_MESSAGE_RENDERED: scheduleFloor,
    GENERATION_ENDED: scheduleFloor,
    MESSAGE_UPDATED: scheduleFloor,
    MESSAGE_EDITED: scheduleFloor,
    MESSAGE_SWIPED: scheduleFloor,
    MESSAGE_DELETED: scheduleButtons,
    CHAT_CHANGED: scheduleDelayed,
    APP_READY: scheduleDelayed,
  });

  window.addEventListener(FLOOR_SYNC_EVENT, scheduleButtons);
  chat.addEventListener('click', click);
  chat.addEventListener('keydown', keydown);
  scheduleButtons();

  return {
    syncToneStates,
    dispose() {
      observer.disconnect();
      unsubscribeEvents();
      window.removeEventListener(FLOOR_SYNC_EVENT, scheduleButtons);
      cancelAnimationFrame(frame);
      clearTimeout(delayedTimer);
      chat.removeEventListener('click', click);
      chat.removeEventListener('keydown', keydown);
      chat.querySelectorAll('.blue-room-repo-floor, .blue-room-tone-floor').forEach(button => button.remove());
    },
  };
}
