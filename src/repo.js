import { attachRepoButtons } from './repo-button.js';
import { createRepoDialog } from './repo-dialog.js';

export function attachRepo(openReview) {
  const chat = document.getElementById('chat');
  if (!chat) return () => {};
  const dialog = createRepoDialog(openReview);
  const detachButtons = attachRepoButtons(chat, dialog.open);

  return () => {
    detachButtons();
    dialog.dispose();
  };
}
