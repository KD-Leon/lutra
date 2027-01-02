import assert from 'node:assert/strict';
import test from 'node:test';
import { isMultilineMarkdownList, spreadsheetRows, pastedCodeLanguage } from '../src/lib/note-paste.ts';

test('code paste reads explicit language metadata and ignores malformed input', () => {
    assert.equal(pastedCodeLanguage('{"mode":"typescript"}'), 'typescript');
    assert.equal(pastedCodeLanguage('{"mode":4}'), undefined);
    assert.equal(pastedCodeLanguage('invalid'), undefined);
    assert.equal(pastedCodeLanguage('null'), undefined);
});

test('spreadsheet paste preserves blank cells and rejects ambiguous text', () => {
    assert.deepEqual(spreadsheetRows('姓名\t进度\r\n小王\t\r\n'), [['姓名', '进度'], ['小王', '']]);
    for (const raw of ['a\tb', 'a\tb\nc', '\tcode\n\tline', 'a\tb\n"x\ty"\tz']) assert.equal(spreadsheetRows(raw), undefined);
});

const multilineList = `1. 「读一遍我最近 100 次提交记录或历史修改，找出我反复点头和反复否决的事。提炼成 5 条长期
决策原则写进 /design-principles，每条必须附上对应的真实修改记录作证。」
2. 「给这个项目定 1 个证明它跑通的总数字，再给每个子模块各定 1 个衡量指标写进 /project-goals。
先告诉我怎么自动测量，再把今天这组基线数字立刻测出来。」
3. 我想在不增加资源或牺牲核心效能、稳定性或可维护性的情况下，将【】优化100倍。`;

test('multi-line Markdown lists take priority over line-per-div clipboard HTML', () => {
    const divHtml = multilineList.split('\n').map(line => `<div>${line}</div>`).join('');
    assert.equal(isMultilineMarkdownList(multilineList, divHtml), true);
    assert.equal(isMultilineMarkdownList('- 第一项\n  续行\n- 第二项', '<div>- 第一项</div><div>续行</div><div>- 第二项</div>'), true);
});

test('real list HTML, plain text only, and prose are left to the default paste handler', () => {
    const listHtml = `<ol><li><p>${multilineList.split('\n')[0]}</p></li></ol>`;
    assert.equal(isMultilineMarkdownList(multilineList, listHtml), false);
    assert.equal(isMultilineMarkdownList(multilineList, ''), false);
    assert.equal(isMultilineMarkdownList('普通的一段文字\n第二行', '<div>普通的一段文字</div><div>第二行</div>'), false);
    assert.equal(isMultilineMarkdownList('1. 只有一项', '<div>1. 只有一项</div>'), false);
});
