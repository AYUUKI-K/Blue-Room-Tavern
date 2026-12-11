import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRepoMask, sanitizeConfig } from '../src/mask.js';
import { filterRepoContent, hasHtmlMarkup, normalizeRepoHtml, parseExcludedTags } from '../src/repo-content.js';

const fence = '\x60'.repeat(3);

test('Repo unwraps HTML fences before masking and keeps ordinary code fenced', () => {
  const card = fence + 'HTML\r\n<div>小蓝</div>\r\n' + fence;
  assert.equal(applyRepoMask(card, { charNames: ['小蓝'] }), '<div>██</div>');
  assert.equal(normalizeRepoHtml(fence + '\n<p>正文</p>\n' + fence), '<p>正文</p>');
  const code = fence + 'js\nconst sample = "<div>example</div>";\n' + fence;
  assert.equal(hasHtmlMarkup(code), false);
  assert.equal(filterRepoContent(code), code);
  const mixed = normalizeRepoHtml(card + '\n' + code);
  assert.match(mixed, /<pre>.*\nconst sample = "&lt;div&gt;example&lt;\/div&gt;";/);
  assert.equal(normalizeRepoHtml(mixed), mixed);
});

test('Repo removes nested default and custom tags while preserving fold headings and literal code', () => {
  const options = { excludedTags: parseExcludedTags('Status, [状态栏]，摘要、SUMMARY status') };
  assert.deepEqual(options.excludedTags, ['status', '状态栏', '摘要', 'summary']);
  const visible = '<details><summary>阅读详情</summary><p>保留正文</p></details>';
  const scriptExample = fence + 'js\nconst example = "<think>literal</think>";\n' + fence;
  const source = '<Think>思考<status>里面还有状态</status></tHINK>' +
    '<status title="1 > 0">隐藏<status>嵌套</status></status>' +
    '[状态栏]数值[/状态栏]<摘要>回顾</摘要><summary>单独的摘要</summary>' +
    '<UpdateVariable>记录</UpdateVariable>' + visible + '\n' + scriptExample;
  assert.equal(filterRepoContent(source, options), visible + '\n' + scriptExample);
  assert.equal(filterRepoContent('<p>前文</p><thought>中断的思考'), '<p>前文</p>');
  assert.equal(filterRepoContent(fence + 'html\n<thinking>内部</thinking>\n' + fence), '');
});

test('Repo filter settings survive normalization and work with masking turned off', () => {
  const options = sanitizeConfig({ enabled: false, stripInternalTags: false, excludedTags: ['[Memory]', 'memory'] });
  assert.deepEqual(options.excludedTags, ['memory']);
  const text = '<think>保留可选内容</think><memory>隐藏总结</memory><p>小蓝</p>';
  const filtered = filterRepoContent(text, options);
  assert.equal(applyRepoMask(filtered, { charNames: ['小蓝'] }, options), '<think>保留可选内容</think><p>小蓝</p>');
  assert.equal(sanitizeConfig({}).stripInternalTags, true);
});

test('an unfinished tag inside removed thinking does not erase the visible reply', () => {
  const text = '<think>考虑使用 <style> 或 <textarea> 标签</think>\n<p>应当保留的正文</p>';
  assert.equal(filterRepoContent(text).trim(), '<p>应当保留的正文</p>');
});

test('Repo masks names split across inline tags without matching across paragraphs or breaks', () => {
  const source = '<p>A<strong>v</strong>a 和 <em>小</em><span>蓝</span></p>' +
    '<p>A</p><p>va</p><div>A<br>va</div><style>.Ava { display: block }</style>';
  const masked = applyRepoMask(source, { userNames: ['Ava'], charNames: ['小蓝'] });
  assert.equal(masked, '<p>███<strong></strong> 和 <em>██</em><span></span></p>' +
    '<p>A</p><p>va</p><div>A<br>va</div><style>.Ava { display: block }</style>');
});
