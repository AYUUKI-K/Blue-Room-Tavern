import { applyPromptNames, loadNameMap } from './names.js';

const sourceKey = 'blueRoomPostId';
export const FLOOR_SYNC_EVENT = 'blue-room:floor-sync';
const throughText = text => String(text ?? '').replace(/[\u200b\s]+/g, ' ').trim();
let draft;
let capturedDraft;
let directSend = false;

export const getTavern = () => globalThis.SillyTavern?.getContext?.();
export const validPostId = value => typeof value === 'string' &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

export function notifyFloorSync() {
  globalThis.window?.dispatchEvent?.(new Event(FLOOR_SYNC_EVENT));
}

export function subscribeTavernEvents(handlers) {
  let active = true;
  let timer = 0;
  let attachedSource = null;
  const bound = [];

  function bind() {
    if (!active) return false;
    const context = getTavern();
    const events = context?.eventTypes ?? context?.event_types;
    const source = context?.eventSource;
    if (!events || !source?.on) return false;
    if (attachedSource === source) return true;
    attachedSource = source;
    for (const [name, fn] of Object.entries(handlers)) {
      const eventName = events[name];
      if (!eventName || typeof fn !== 'function') continue;
      source.on(eventName, fn);
      bound.push([source, eventName, fn]);
    }
    return true;
  }

  if (!bind()) {
    let attempts = 0;
    const retry = () => {
      if (!active || bind() || attempts++ >= 40) return;
      timer = setTimeout(retry, 250);
    };
    timer = setTimeout(retry, 250);
  }

  return () => {
    active = false;
    clearTimeout(timer);
    for (const [source, eventName, fn] of bound) {
      (source.removeListener ?? source.off)?.call(source, eventName, fn);
    }
    bound.length = 0;
  };
}

function chatKey(context) {
  const id = context?.getCurrentChatId?.() ?? context?.chatId;
  if (!id) return null;
  return JSON.stringify([context.characterId, context.groupId, id]);
}

export function listenForDrafts() {
  function beforeSend(type, _options, dryRun) {
    const staged = draft;
    capturedDraft = null;
    if (!staged || dryRun || (type && type !== 'normal') || staged.chat !== chatKey(getTavern())) return;
    const input = document.getElementById('send_textarea');
    if (throughText(input?.value).includes(staged.text)) capturedDraft = staged;
  }

  function messageSent(index) {
    const current = getTavern();
    const message = current?.chat?.[index];
    if (directSend || !draft || !message?.is_user || draft.chat !== chatKey(current)) return;
    if (capturedDraft !== draft && !throughText(message.mes).includes(draft.text)) return;
    const sourceChat = draft.chat;
    message.extra ??= {};
    message.extra[sourceKey] = draft.postId;
    if (draft.names) message.extra.blueRoomNames = draft.names;
    draft = null;
    capturedDraft = null;
    notifyFloorSync();
    // Some hosts emit MESSAGE_SENT while the current chat save is still locked.
    setTimeout(async () => {
      if (chatKey(getTavern()) !== sourceChat) return;
      try { await current.saveChat?.(); }
      catch { globalThis.toastr?.warning?.('小剧场来源暂未保存，请稍后重试保存聊天。'); }
    }, 0);
  }

  const unsubscribe = subscribeTavernEvents({
    GENERATION_AFTER_COMMANDS: beforeSend,
    GENERATION_ENDED: () => { capturedDraft = null; },
    GENERATION_STOPPED: () => { capturedDraft = null; },
    CHAT_CHANGED: () => { capturedDraft = null; },
    MESSAGE_SENT: messageSent,
  });

  return () => {
    draft = null;
    capturedDraft = null;
    unsubscribe();
  };
}

export async function usePrompt(action, postId, rawText) {
  const context = getTavern();
  const chat = chatKey(context);
  if (!chat) throw new Error('请先在酒馆打开一个聊天。');
  const input = document.getElementById('send_textarea');
  if (!(input instanceof HTMLTextAreaElement)) throw new Error('找不到酒馆输入框。');

  const nameMap = loadNameMap();
  const text = nameMap.autoApply && (nameMap.charName || nameMap.userName)
    ? applyPromptNames(rawText, nameMap).text
    : rawText;

  if (action === 'draft') {
    const prefix = input.value.trim() ? `${input.value.trimEnd()}\n\n` : '';
    // A public prompt beginning with / is chat text, not a SillyTavern command.
    const safeText = !prefix && text.trimStart().startsWith('/') ? `\u200b${text}` : text;
    input.value = prefix + safeText;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    draft = { chat, postId, text: throughText(text), names: text !== rawText ? nameMap : undefined };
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
  directSend = true;
  let message;
  try { message = await sendMessage(text, '') ?? context.chat.slice(start).find(item => item.is_user); }
  finally { directSend = false; }
  if (!message || chat !== chatKey(getTavern())) throw new Error('酒馆没有确认发送，请查看当前聊天。');
  message.extra ??= {};
  message.extra[sourceKey] = postId;
  if (text !== rawText) message.extra.blueRoomNames = nameMap;
  notifyFloorSync();

  return () => {
    if (chat !== chatKey(getTavern())) return;
    void (async () => {
      try { await context.saveChat?.(); } catch { /* Generation can still use the sent message. */ }
      if (chat !== chatKey(getTavern())) return;
      const existingDraft = input.value;
      try {
        await context.executeSlashCommandsWithOptions('/trigger await=true');
        notifyFloorSync();
      } catch {
        globalThis.toastr?.warning('小剧场已发送，可以在酒馆手动触发生成。');
      } finally {
        if (existingDraft && chat === chatKey(getTavern()) && input.value !== existingDraft) {
          input.value = [existingDraft, input.value].filter(Boolean).join('\n\n');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    })();
  };
}

function getFloorSource(chat, index) {
  const message = chat?.[index];
  if (!message || message.is_system || message.is_user) return null;
  if (validPostId(message.extra?.[sourceKey])) return message.extra;
  for (let i = index - 1; i >= 0; i--) {
    const prev = chat[i];
    if (!prev) continue;
    const id = prev.extra?.[sourceKey];
    if (validPostId(id)) return prev.extra;
    if (prev.is_user) return null;
  }
  return null;
}

export function getFloorRepoPostId(index) {
  return getFloorSource(getTavern()?.chat, index)?.[sourceKey] ?? null;
}

export function readFloor(index) {
  const context = getTavern();
  const message = context?.chat?.[index];
  const source = getFloorSource(context?.chat, index);
  if (!source || !message?.mes?.trim()) return null;
  const aliases = source.blueRoomNames ?? loadNameMap();
  return {
    text: message.mes,
    postId: source[sourceKey],
    userNames: [context.name1, aliases?.userName].filter(Boolean),
    charNames: [context.name2, message.name, aliases?.charName].filter(Boolean),
  };
}
