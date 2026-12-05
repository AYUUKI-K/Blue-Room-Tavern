const sourceKey = 'blueRoomPostId';
const lastPostKey = 'blue-room-tavern:last-post-v1';
const throughText = text => String(text ?? '').replace(/[\u200b\s]+/g, ' ').trim();
let draft;
let capturedDraft;

export const getTavern = () => globalThis.SillyTavern?.getContext?.();
export const validPostId = value => typeof value === 'string' &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

export function saveLastPostId(postId) {
  if (!validPostId(postId)) return;
  try { globalThis.localStorage?.setItem(lastPostKey, postId); } catch { /* ignore storage restrictions */ }
}

export function loadLastPostId() {
  try {
    const value = globalThis.localStorage?.getItem(lastPostKey);
    return validPostId(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function chatKey(context) {
  const id = context?.getCurrentChatId?.() ?? context?.chatId;
  if (!id) return null;
  return JSON.stringify([context.characterId, context.groupId, id]);
}

export function listenForDrafts() {
  const context = getTavern();
  const events = context?.eventTypes ?? context?.event_types;
  const source = context?.eventSource;
  if (!events || !source) return () => {};

  function beforeSend(type, _options, dryRun) {
    const staged = draft;
    capturedDraft = null;
    if (!staged || dryRun || type !== 'normal' || staged.chat !== chatKey(getTavern())) return;
    const input = document.getElementById('send_textarea');
    if (throughText(input?.value).includes(staged.text)) capturedDraft = staged;
  }

  function messageSent(index) {
    const current = getTavern();
    const message = current?.chat?.[index];
    if (!draft || !message?.is_user || draft.chat !== chatKey(current)) return;
    if (capturedDraft !== draft && !throughText(message.mes).includes(draft.text)) return;
    message.extra ??= {};
    message.extra[sourceKey] = draft.postId;
    draft = null;
    capturedDraft = null;
    void current.saveChat?.();
  }

  source.on(events.GENERATION_AFTER_COMMANDS, beforeSend);
  source.on(events.MESSAGE_SENT, messageSent);
  return () => {
    draft = null;
    capturedDraft = null;
    source.removeListener(events.GENERATION_AFTER_COMMANDS, beforeSend);
    source.removeListener(events.MESSAGE_SENT, messageSent);
  };
}

export async function usePrompt(action, postId, text) {
  const context = getTavern();
  const chat = chatKey(context);
  if (!chat) throw new Error('请先在酒馆打开一个聊天。');
  const input = document.getElementById('send_textarea');
  if (!(input instanceof HTMLTextAreaElement)) throw new Error('找不到酒馆输入框。');
  if (action === 'draft') {
    const prefix = input.value.trim() ? `${input.value.trimEnd()}\n\n` : '';
    // A public prompt beginning with / is chat text, not a SillyTavern command.
    const safeText = !prefix && text.trimStart().startsWith('/') ? `\u200b${text}` : text;
    input.value = prefix + safeText;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    draft = { chat, postId, text: throughText(text) };
    saveLastPostId(postId);
    return () => input.focus();
  }

  const send = document.getElementById('send_but');
  if (send?.hidden || (send && getComputedStyle(send).display === 'none')) {
    throw new Error('酒馆正在生成，请稍等。');
  }
  if (typeof context.executeSlashCommandsWithOptions !== 'function') {
    throw new Error('当前酒馆版本不支持直接发送，可以先放入输入框。');
  }

  const sendMessage = context.sendMessageAsUser ??
    (await import(new URL('./script.js', document.baseURI).href)).sendMessageAsUser;
  if (typeof sendMessage !== 'function') throw new Error('当前酒馆版本不支持直接发送，可以先放入输入框。');
  if (chat !== chatKey(getTavern())) throw new Error('聊天已切换，请重试。');
  const start = context.chat.length;
  const message = await sendMessage(text, '') ?? context.chat.slice(start).find(item => item.is_user);
  if (!message || chat !== chatKey(getTavern())) throw new Error('酒馆没有确认发送，请查看当前聊天。');
  message.extra ??= {};
  message.extra[sourceKey] = postId;
  saveLastPostId(postId);

  return () => {
    if (chat !== chatKey(getTavern())) return;
    void (async () => {
      try { await context.saveChat?.(); } catch { /* Generation can still use the sent message. */ }
      if (chat !== chatKey(getTavern())) return;
      const existingDraft = input.value;
      try { await context.executeSlashCommandsWithOptions('/trigger await=true'); }
      catch { globalThis.toastr?.warning('小剧场已发送，可以在酒馆手动触发生成。'); }
      finally {
        if (existingDraft && chat === chatKey(getTavern()) && input.value !== existingDraft) {
          input.value = [existingDraft, input.value].filter(Boolean).join('\n\n');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    })();
  };
}

export function getFloorRepoPostId(index) {
  const context = getTavern();
  const chat = context?.chat;
  const message = chat?.[index];
  if (!message?.mes?.trim() || message.is_system || message.is_user) return null;
  const direct = message.extra?.[sourceKey];
  if (validPostId(direct)) return direct;
  for (let i = index - 1; i >= 0; i--) {
    const prev = chat[i];
    if (!prev) continue;
    const id = prev.extra?.[sourceKey];
    if (validPostId(id)) return id;
    if (prev.is_user) return null;
  }
  return null;
}

export function readFloor(index) {
  const context = getTavern();
  const message = context?.chat?.[index];
  if (!message?.mes?.trim() || message.is_system) return null;
  const floorPostId = getFloorRepoPostId(index);
  const postId = floorPostId ?? loadLastPostId();
  return {
    text: message.mes,
    postId,
    sourceFromFloor: Boolean(floorPostId),
    userNames: [context.name1, message.is_user ? message.name : null].filter(Boolean),
    charNames: [context.name2, !message.is_user ? message.name : null].filter(Boolean),
  };
}
