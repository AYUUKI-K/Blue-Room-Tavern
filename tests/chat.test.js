import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { getFloorRepoPostId, listenForDrafts, readFloor, usePrompt } from '../src/chat.js';
import { applyPromptNames, loadNameMap, saveNameMap } from '../src/names.js';

test('replacements apply once and preserve other macros and tag attributes', () => {
  const source = '<div data-kind="user">{{char}} 遇到 <user>，原始宏 {{getvar::char}}</div>';
  assert.equal(applyPromptNames(source, { charName: 'user', userName: '小蓝' }).text,
    '<div data-kind="user">user 遇到 小蓝，原始宏 {{getvar::char}}</div>');
});

test('draft attribution follows the actual prompt and Repo includes the prompt aliases', async t => {
  const source = new EventEmitter();
  const context = {
    chatId: 'first', characterId: 0, characters: [{ avatar: 'alice.png' }],
    name1: 'User profile', name2: 'Character card', chat: [], eventSource: source,
    eventTypes: { MESSAGE_SENT: 'sent', GENERATION_AFTER_COMMANDS: 'before' },
  };
  class Textarea extends EventTarget { value = ''; }
  const input = new Textarea();
  const storage = new Map();
  t.mock.method(globalThis, 'setTimeout', callback => { callback(); return 0; });
  const previous = {};
  for (const [key, value] of Object.entries({
    SillyTavern: { getContext: () => context },
    document: { getElementById: () => input },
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
  saveNameMap({ userName: 'Alias', charName: '小蓝' });
  context.chatId = 'second';
  assert.equal(loadNameMap().userName, '');
  context.chatId = 'first';
  assert.equal(loadNameMap().userName, 'Alias');
  context.groupId = 'ensemble';
  assert.equal(loadNameMap().userName, '');
  delete context.groupId;

  const id = 'e00b0553-1371-4d71-a5d5-3be33e58e173';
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
