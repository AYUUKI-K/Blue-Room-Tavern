import { getFloorRepoPostId, getTavern } from './chat.js';

/**
 * Mount compact Repo and Theater-Tone shortcut buttons on eligible mini-theater floor messages.
 */
export function attachRepoButtons(chat, { onOpenFloor, onToggleTone, isFloorToned }) {
  if (!chat) return { syncToneStates() {}, dispose() {} };
  let frame;

  function syncToneStates() {
    for (const toneButton of chat.querySelectorAll('.blue-room-tone-floor')) {
      const index = Number(toneButton.closest('.mes[mesid]')?.getAttribute('mesid'));
      const active = Number.isInteger(index) && Boolean(isFloorToned?.(index));
      toneButton.setAttribute('aria-pressed', String(active));
      toneButton.title = active ? '恢复本楼层小剧场原色' : '切换本楼层小剧场亮暗色';
    }
  }

  function addButtons() {
    for (const floor of chat.querySelectorAll('.mes[mesid] .mes_buttons')) {
      const message = floor.closest('.mes[mesid]');
      const index = Number(message?.getAttribute('mesid'));
      const existingRepo = floor.querySelector('.blue-room-repo-floor');
      const existingTone = floor.querySelector('.blue-room-tone-floor');
      const allowed = Number.isInteger(index) && Boolean(getFloorRepoPostId(index));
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

  const context = getTavern();
  const events = context?.eventTypes ?? context?.event_types;
  const sourceBus = context?.eventSource;
  const watchedEvents = ['MESSAGE_SENT', 'CHARACTER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'CHAT_CHANGED']
    .map(name => events?.[name])
    .filter(Boolean);
  if (sourceBus) {
    for (const eventName of watchedEvents) sourceBus.on(eventName, scheduleButtons);
  }

  chat.addEventListener('click', click);
  chat.addEventListener('keydown', keydown);
  addButtons();

  return {
    syncToneStates,
    dispose() {
      observer.disconnect();
      if (sourceBus) {
        for (const eventName of watchedEvents) sourceBus.removeListener(eventName, scheduleButtons);
      }
      cancelAnimationFrame(frame);
      chat.removeEventListener('click', click);
      chat.removeEventListener('keydown', keydown);
      chat.querySelectorAll('.blue-room-repo-floor, .blue-room-tone-floor').forEach(button => button.remove());
    },
  };
}
