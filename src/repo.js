import { attachRepoButtons } from './repo-button.js';
import { createRepoDialog } from './repo-dialog.js';
import { createFloorToneManager } from './tone.js';

export function attachRepo(openReview) {
  const chat = document.getElementById('chat');
  if (!chat) return () => {};
  let dialog;
  let buttons;
  const toneManager = createFloorToneManager(() => buttons?.syncToneStates());
  buttons = attachRepoButtons(chat, {
    onOpenFloor(index) {
      dialog ??= createRepoDialog(openReview);
      dialog.open(index);
    },
    onToggleTone: toneManager.toggleFloor,
    isFloorToned: toneManager.isFloorToned,
  });

  return () => {
    buttons.dispose();
    toneManager.dispose();
    dialog?.dispose();
  };
}
