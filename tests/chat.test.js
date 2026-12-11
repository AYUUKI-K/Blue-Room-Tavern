import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { getFloorRepoPostId, listenForDrafts, readFloor, recordDraftNameReplacement, usePrompt } from '../src/chat.js';
import { trackDraftEdit } from '../src/draft.js';
import { applyPromptNames, applyToInputBox, loadNameMap, saveNameMap } from '../src/names.js';

test('replacements apply once and preserve other macros and tag attributes', () => {
  const source = '<div data-kind="user">{{char}} 遇到 <user>，原始宏 {{getvar::char}}</div>';
  assert.equal(applyPromptNames(source, { charName: 'user', userName: '小蓝' }).text,
    '<div data-kind="user">user 遇到 小蓝，原始宏 {{getvar::char}}</div>');
});

function mockChat(t) {
  const source = new EventEmitter();
  const context = {
    chatId: 'first', characterId: 0, characters: [{ avatar: 'alice.png' }],
    name1: 'User profile', name2: 'Character card', chat: [], eventSource: source,
    eventTypes: { MESSAGE_SENT: 'sent', GENERATION_AFTER_COMMANDS: 'before', CHAT_CHANGED: 'changed' },
  };
  class Textarea extends EventTarget { value = ''; }
  const input = new Textarea();
  const attachments = { files: [] };
  const elements = { send_textarea: input, file_form_input: attachments };
  const storage = new Map();
  t.mock.method(globalThis, 'setTimeout', callback => { callback(); return 0; });
  const previous = {};
  for (const [key, value] of Object.entries({
    SillyTavern: { getContext: () => context },
    document: { getElementById: id => elements[id] ?? null },
    HTMLTextAreaElement: Textarea,
    localStorage: { getItem: key => storage.get(key), setItem: (key, data) => storage.set(key, data) },
  })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  t.after(() => {
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const stop = listenForDrafts();
  t.after(stop);
  return { source, context, input, attachments };
}

const id = 'e00b0553-1371-4d71-a5d5-3be33e58e173';

test('direct send leaves a pending attachment with its draft, while inserting text still works', async t => {
  const { context, input, attachments } = mockChat(t);
  input.value = '已有草稿';
  attachments.files.push('draft.png');
  context.sendMessageAsUser = t.mock.fn();
  context.executeSlashCommandsWithOptions = t.mock.fn();

  await assert.rejects(usePrompt('send', id, '小剧场'), /待发送附件/);
  assert.equal(context.sendMessageAsUser.mock.callCount(), 0);
  assert.equal(context.executeSlashCommandsWithOptions.mock.callCount(), 0);
  assert.equal(input.value, '已有草稿');
  assert.deepEqual(attachments.files, ['draft.png']);

  await usePrompt('draft', id, '小剧场');
  assert.equal(input.value, '已有草稿\n\n小剧场');
  assert.deepEqual(attachments.files, ['draft.png']);
});

test('an attachment added after direct send pauses automatic generation', async t => {
  const { context, input, attachments } = mockChat(t);
  input.value = '已有草稿';
  context.sendMessageAsUser = async text => ({ is_user: true, mes: text });
  context.saveChat = async () => { attachments.files.push('draft.png'); };
  context.executeSlashCommandsWithOptions = t.mock.fn();

  const send = await usePrompt('send', id, '小剧场');
  send();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.executeSlashCommandsWithOptions.mock.callCount(), 0);
  assert.equal(input.value, '已有草稿');
  assert.deepEqual(attachments.files, ['draft.png']);
});

test('direct send saves the source in the original chat and restores its parked draft when returning', async t => {
  const { source, context, input } = mockChat(t);
  input.value = '第一个存档的草稿';
  const saved = [];
  let finishGeneration;
  context.sendMessageAsUser = async text => {
    const message = { is_user: true, mes: text };
    context.chat.push(message);
    return message;
  };
  context.saveChat = async () => {
    saved.push([context.chatId, context.chat[0].extra?.blueRoomPostId]);
  };
  context.executeSlashCommandsWithOptions = () => {
    input.value = '';
    input.dispatchEvent(new Event('input'));
    return new Promise(resolve => { finishGeneration = resolve; });
  };

  const send = await usePrompt('send', id, '发送剧场');
  send();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saved, [['first', id]]);
  context.chatId = 'second';
  input.value = '第二个存档的草稿';
  source.emit('changed');
  finishGeneration();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(input.value, '第二个存档的草稿');
  assert.equal(saved.length, 1);
  context.chatId = 'first';
  input.value = '';
  source.emit('changed');
  assert.equal(input.value, '第一个存档的草稿');
});

test('draft attribution follows the actual prompt and Repo includes the prompt aliases', async t => {
  const { source, context, input } = mockChat(t);
  saveNameMap({ userName: 'Alias', charName: '小蓝' });
  context.chatId = 'second';
  assert.equal(loadNameMap().userName, '');
  context.chatId = 'first';
  assert.equal(loadNameMap().userName, 'Alias');
  context.groupId = 'ensemble';
  assert.equal(loadNameMap().userName, '');
  delete context.groupId;

  await usePrompt('draft', id, '请描述 {{char}} 和 {{user}} 的见面。');
  context.chat.push({ is_user: true, mes: '另一句未使用剧场的聊天。' }, { mes: '无关回应。' });
  source.emit('sent', 0);
  assert.equal(getFloorRepoPostId(1), null);
  assert.equal(readFloor(1), null);

  source.emit('before', 'normal', {}, false);
  context.chat.push({ is_user: true, mes: input.value }, { mes: '小蓝走向 Alias。' });
  source.emit('sent', 2);
  assert.equal(getFloorRepoPostId(3), id);
  assert.ok(readFloor(3).userNames.includes('Alias'));
  assert.ok(readFloor(3).charNames.includes('小蓝'));
});

test('local edits keep the draft source through composer clearing and macro rendering', async t => {
  const { source, context, input } = mockChat(t);
  input.value = '已有草稿';
  await usePrompt('draft', id, '这次请描写 {{char}} 和我在车站相遇。');
  input.selectionStart = input.value.indexOf('车站');
  input.selectionEnd = input.selectionStart + 2;
  input.dispatchEvent(new Event('beforeinput'));
  input.value = input.value.replace('车站', '图书馆');
  input.dispatchEvent(new Event('input'));
  source.emit('before', 'normal', {}, false);
  const renderedPrompt = input.value.replace('{{char}}', '角色');
  input.value = '';
  input.dispatchEvent(new Event('input'));
  context.chat.push({ is_user: true, mes: renderedPrompt }, { mes: '图书馆相遇了。' });
  source.emit('sent', 0);
  assert.equal(getFloorRepoPostId(1), id);
});

test('manual name replacement keeps the source even if every placeholder changes', async t => {
  const { source, context, input } = mockChat(t);
  saveNameMap({ charName: '小蓝', userName: 'Ava', autoApply: false });
  await usePrompt('draft', id, '{{char}} <user>');
  assert.ok(applyToInputBox(loadNameMap(), recordDraftNameReplacement));
  assert.equal(input.value, '小蓝 Ava');
  context.chat.push({ is_user: true, mes: input.value }, { mes: 'Ava 和小蓝。' });
  source.emit('sent', 0);
  assert.ok(readFloor(1).userNames.includes('Ava'));
  assert.ok(readFloor(1).charNames.includes('小蓝'));
});

test('a full selection replacement removes provenance even with matching punctuation', async t => {
  const { source, context, input } = mockChat(t);
  await usePrompt('draft', id, '去站台读一本书。');
  input.selectionStart = 0;
  input.selectionEnd = input.value.length;
  input.dispatchEvent(new Event('beforeinput'));
  input.value = '明天下雨。';
  input.dispatchEvent(new Event('input'));
  source.emit('before', 'normal', {}, false);
  context.chat.push({ is_user: true, mes: input.value }, { mes: '记得带伞。' });
  source.emit('sent', 0);
  assert.equal(getFloorRepoPostId(1), null);
});

test('edits above or after the prompt do not move the range onto surrounding text', () => {
  const original = { value: '前言\n剧场提示\n后记', start: 3, end: 7 };
  const editBefore = trackDraftEdit(original, '新加的前言\n剧场提示\n后记');
  assert.equal(editBefore.value.slice(editBefore.start, editBefore.end), '剧场提示');
  const editAfter = trackDraftEdit(editBefore, '新加的前言\n剧场提示\n新的后记');
  assert.equal(editAfter.value.slice(editAfter.start, editAfter.end), '剧场提示');
  assert.equal(trackDraftEdit(editAfter, ''), null);
});
