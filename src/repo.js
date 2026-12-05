import { attachRepoButtons } from './repo-button.js';
import { createRepoDialog } from './repo-dialog.js';
import { createFloorToneManager } from './tone.js';

export function attachRepo(openReview) {
  const chat = document.getElementById('chat');
  if (!chat) return () => {};
  const dialog = createRepoDialog(openReview);
  let buttons;
  const toneManager = createFloorToneManager(() => buttons?.syncToneStates());
  buttons = attachRepoButtons(chat, {
    onOpenFloor: dialog.open,
    onToggleTone: toneManager.toggleFloor,
    isFloorToned: toneManager.isFloorToned,
  });

  return () => {
    buttons.dispose();
    toneManager.dispose();
    dialog.dispose();
  };
}
