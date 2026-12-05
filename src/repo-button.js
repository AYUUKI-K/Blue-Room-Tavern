import { getFloorRepoPostId, getTavern } from './chat.js';

/**
 * Mount compact Repo shortcut buttons only on eligible mini-theater floor messages.
 */
export function attachRepoButtons(chat, onOpenFloor) {
  if (!chat) return () => {};
  let frame;

  function addButtons() {
    for (const floor of chat.querySelectorAll('.mes[mesid] .mes_buttons')) {
      const message = floor.closest('.mes[mesid]');
      const index = Number(message?.getAttribute('mesid'));
      const existing = floor.querySelector('.blue-room-repo-floor');
      const allowed = Number.isInteger(index) && Boolean(getFloorRepoPostId(index));
      if (!allowed) {
        existing?.remove();
        continue;
      }
      if (existing) continue;
      const button = document.createElement('div');
      button.setAttribute('role', 'button');
      button.tabIndex = 0;
      button.className = 'mes_button blue-room-repo-floor fa-solid fa-paper-plane interactable';
      button.title = '一键 Repo 到 Blue Room';
      button.setAttribute('aria-label', '一键 Repo 到 Blue Room');
      floor.append(button);
    }
  }

  function scheduleButtons() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(addButtons);
  }

  function click(event) {
    const button = event.target.closest?.('.blue-room-repo-floor');
    const message = button?.closest('.mes[mesid]');
    if (message) onOpenFloor(Number(message.getAttribute('mesid')));
  }

  function keydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const button = event.target.closest?.('.blue-room-repo-floor');
    const message = button?.closest('.mes[mesid]');
    if (!message) return;
    event.preventDefault();
    onOpenFloor(Number(message.getAttribute('mesid')));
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

  return () => {
    observer.disconnect();
    if (sourceBus) {
      for (const eventName of watchedEvents) sourceBus.removeListener(eventName, scheduleButtons);
    }
    cancelAnimationFrame(frame);
    chat.removeEventListener('click', click);
    chat.removeEventListener('keydown', keydown);
    chat.querySelectorAll('.blue-room-repo-floor').forEach(button => button.remove());
  };
}
