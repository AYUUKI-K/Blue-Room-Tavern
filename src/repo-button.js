import { FLOOR_SYNC_EVENT, getFloorRepoPostId, getTavern, subscribeTavernEvents } from './chat.js';

/**
 * Mount compact Repo and Theater-Tone shortcut buttons on eligible mini-theater floor messages.
 */
export function attachRepoButtons(chat, { onOpenFloor, onToggleTone, isFloorToned }) {
  if (!chat) return { syncToneStates() {}, dispose() {} };
  let frame = 0;
  let delayedTimer = 0;

  function syncToneStates() {
    for (const toneButton of chat.querySelectorAll('.blue-room-tone-floor')) {
      const index = Number(toneButton.closest('.mes[mesid]')?.getAttribute('mesid'));
      const active = Number.isInteger(index) && Boolean(isFloorToned?.(index));
      const pressed = String(active);
      if (toneButton.getAttribute('aria-pressed') !== pressed) {
        toneButton.setAttribute('aria-pressed', pressed);
        toneButton.title = active ? '恢复本楼层小剧场原色' : '切换本楼层小剧场亮暗色';
      }
    }
  }

  function addButtons() {
    const messages = getTavern()?.chat ?? [];
    for (const floor of chat.querySelectorAll('.mes[mesid] .mes_buttons')) {
      const message = floor.closest('.mes[mesid]');
      const index = Number(message?.getAttribute('mesid'));
      const existingRepo = floor.querySelector('.blue-room-repo-floor');
      const existingTone = floor.querySelector('.blue-room-tone-floor');
      const allowed = Number.isInteger(index) && Boolean(getFloorRepoPostId(index, messages));
      if (!allowed) {
        existingRepo?.remove();
        existingTone?.remove();
        continue;
      }
      if (!existingTone && onToggleTone) {
        const toneBtn = document.createElement('div');
        toneBtn.setAttribute('role', 'button');
        toneBtn.tabIndex = 0;
        toneBtn.className = 'mes_button blue-room-tone-floor fa-solid fa-circle-half-stroke interactable';
        toneBtn.setAttribute('aria-label', '切换本楼层小剧场亮暗色');
        floor.append(toneBtn);
      }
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
    syncToneStates();
  }

  function scheduleButtons() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(addButtons);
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
    if (!records.some(record => [...record.addedNodes].some(node =>
      node instanceof Element && (node.matches('.mes, .mes_buttons') || node.querySelector('.mes_buttons'))))) return;
    scheduleButtons();
  });
  observer.observe(chat, { childList: true, subtree: true });

  const unsubscribeEvents = subscribeTavernEvents({
    MESSAGE_SENT: scheduleButtons,
    MESSAGE_RECEIVED: scheduleDelayed,
    CHARACTER_MESSAGE_RENDERED: scheduleButtons,
    GENERATION_ENDED: scheduleButtons,
    MESSAGE_UPDATED: scheduleButtons,
    MESSAGE_EDITED: scheduleButtons,
    MESSAGE_SWIPED: scheduleButtons,
    CHAT_CHANGED: scheduleDelayed,
    APP_READY: scheduleDelayed,
  });

  window.addEventListener(FLOOR_SYNC_EVENT, scheduleButtons);
  chat.addEventListener('click', click);
  chat.addEventListener('keydown', keydown);
  addButtons();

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
