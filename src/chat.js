import { applyPromptNames, loadNameMap } from './names.js';
import { trackDraftEdit } from './draft.js';

const sourceKey = 'blueRoomPostId';
export const FLOOR_SYNC_EVENT = 'blue-room:floor-sync';
const throughText = text => String(text ?? '').replace(/[\u200b\s]+/g, ' ').trim();
let draft;
let capturedDraft;
let removeDraftListeners;
let directSend = false;
let directGeneration = false;
let cachedSendMessageAsUserPromise;
const parkedDrafts = new Map();

async function resolveSendMessageAsUser(context) {
  if (typeof context?.sendMessageAsUser === 'function') return context.sendMessageAsUser;
  cachedSendMessageAsUserPromise ??= import(new URL('./script.js', document.baseURI).href)
    .then(mod => mod.sendMessageAsUser)
    .catch(err => {
      cachedSendMessageAsUserPromise = undefined;
      throw err;
    });
  return cachedSendMessageAsUserPromise;
}

export const getTavern = () => globalThis.SillyTavern?.getContext?.();
export const validPostId = value => typeof value === 'string' &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);

function hasPendingAttachments() {
  return Boolean(document.getElementById('file_form_input')?.files?.length);
}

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
  const owner = context.groupId == null ? ['character', context.characterId] : ['group', context.groupId];
  return JSON.stringify([...owner, id]);
}

function clearDraft() {
  removeDraftListeners?.();
  removeDraftListeners = undefined;
  draft = null;
}

function stageDraft(input, data) {
  clearDraft();
  draft = { ...data, input, value: input.value };
  let selection;
  function rememberSelection() {
    selection = { value: input.value, start: input.selectionStart, end: input.selectionEnd };
  }
  function onEdit() {
    if (!directGeneration) {
      const updated = trackDraftEdit(draft, input.value, selection);
      if (updated) draft = updated;
      else clearDraft();
    }
    selection = null;
  }
  input.addEventListener('beforeinput', rememberSelection);
  input.addEventListener('input', onEdit);
  removeDraftListeners = () => {
    input.removeEventListener('beforeinput', rememberSelection);
    input.removeEventListener('input', onEdit);
  };
}

function restoreDraft(chat = chatKey(getTavern())) {
  const parked = parkedDrafts.get(chat);
  const input = document.getElementById('send_textarea');
  if (!parked || !(input instanceof HTMLTextAreaElement) || parked.waiting) return;
  parkedDrafts.delete(chat);
  const current = input.value;
  if (!current.startsWith(parked.text)) input.value = [parked.text, current].filter(Boolean).join('\n\n');
  if (parked.staged && !draft) stageDraft(input, parked.staged);
  if (current !== input.value) input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function recordDraftNameReplacement(input, previous, overrides) {
  if (draft?.input !== input || draft.chat !== chatKey(getTavern())) return;
  const staged = trackDraftEdit(draft, previous);
  if (!staged) {
    clearDraft();
    return;
  }
  const prefix = applyPromptNames(previous.slice(0, staged.start), overrides).text;
  const prompt = applyPromptNames(previous.slice(staged.start, staged.end), overrides);
  const suffix = applyPromptNames(previous.slice(staged.end), overrides).text;
  if (input.value !== prefix + prompt.text + suffix) return;
  draft = {
    ...staged, value: input.value, start: prefix.length, end: prefix.length + prompt.text.length,
    names: prompt.changed ? overrides : staged.names,
  };
}

export function listenForDrafts() {
  function beforeSend(type, options, dryRun) {
    const current = getTavern();
    if (!draft || directGeneration || dryRun || options?.automatic_trigger ||
        (type && type !== 'normal') || draft.chat !== chatKey(current)) return;
    capturedDraft = null;
    const input = document.getElementById('send_textarea');
    if (input !== draft.input) return;
    const updated = trackDraftEdit(draft, input.value);
    if (!updated) {
      clearDraft();
      return;
    }
    draft = updated;
    capturedDraft = { index: current.chat.length, source: draft };
  }

  function messageSent(index) {
    const current = getTavern();
    const message = current?.chat?.[index];
    if (directSend || directGeneration || !message?.is_user) return;
    const captured = capturedDraft?.index === Number(index) ? capturedDraft.source : null;
    const staged = captured ?? draft;
    if (!staged || staged.chat !== chatKey(current)) return;
    const prompt = throughText(staged.value.slice(staged.start, staged.end));
    if (!captured && (!prompt || !throughText(message.mes).includes(prompt))) return;
    const sourceChat = staged.chat;
    message.extra ??= {};
    message.extra[sourceKey] = staged.postId;
    if (staged.names) message.extra.blueRoomNames = staged.names;
    if (draft === staged) clearDraft();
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
    CHAT_CHANGED: () => { clearDraft(); capturedDraft = null; restoreDraft(); },
    MESSAGE_SENT: messageSent,
  });

  return () => {
    clearDraft();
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
  if (action === 'send' && (directSend || directGeneration)) throw new Error('酒馆正在发送小剧场，请稍等。');

  const nameMap = loadNameMap();
  const text = nameMap.autoApply && (nameMap.charName || nameMap.userName)
    ? applyPromptNames(rawText, nameMap).text
    : rawText;

  if (action === 'draft') {
    const prefix = input.value.trim() ? `${input.value.trimEnd()}\n\n` : '';
    // A public prompt beginning with / is chat text, not a SillyTavern command.
    const safeText = !prefix && text.trimStart().startsWith('/') ? `\u200b${text}` : text;
    input.value = prefix + safeText;
    stageDraft(input, { chat, postId, start: prefix.length, end: input.value.length, names: text !== rawText ? nameMap : undefined });
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return () => input.focus();
  }

  const send = document.getElementById('send_but');
  if (send?.hidden || (send && getComputedStyle(send).display === 'none')) {
    throw new Error('酒馆正在生成，请稍等。');
  }
  if (typeof context.executeSlashCommandsWithOptions !== 'function') {
    throw new Error('当前酒馆版本不支持直接发送，可以先放入输入框。');
  }

  const sendMessage = await resolveSendMessageAsUser(context);
  if (typeof sendMessage !== 'function') throw new Error('当前酒馆版本不支持直接发送，可以先放入输入框。');
  if (chat !== chatKey(getTavern())) throw new Error('聊天已切换，请重试。');
  if (directSend || directGeneration) throw new Error('酒馆正在发送小剧场，请稍等。');
  if (hasPendingAttachments()) throw new Error('输入框里还有待发送附件，请先处理附件，或选择「填入输入框」。');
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
    if (chat !== chatKey(getTavern()) || directGeneration) return;
    void (async () => {
      directGeneration = true;
      let parked;
      try {
        try { await context.saveChat?.(); } catch {
          globalThis.toastr?.warning?.('小剧场已写入聊天，来源记录暂未保存。');
        }
        if (chat !== chatKey(getTavern())) return;
        if (hasPendingAttachments()) {
          globalThis.toastr?.warning?.('小剧场已写入聊天，附件仍在输入框。请处理附件后手动生成。');
          return;
        }
        if (input.value) {
          parked = { text: input.value, staged: draft?.chat === chat ? draft : null, waiting: true };
          parkedDrafts.set(chat, parked);
        }
        await context.executeSlashCommandsWithOptions('/trigger await=true');
        notifyFloorSync();
      } catch {
        globalThis.toastr?.warning?.('小剧场已发送，可以在酒馆手动触发生成。');
      } finally {
        directGeneration = false;
        if (parked) {
          parked.waiting = false;
          if (chat === chatKey(getTavern())) restoreDraft(chat);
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

export function getFloorRepoPostId(index, chat = getTavern()?.chat) {
  return getFloorSource(chat, index)?.[sourceKey] ?? null;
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
