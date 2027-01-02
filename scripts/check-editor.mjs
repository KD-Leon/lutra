import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const origin = new URL(process.argv[2]);
assert.equal(origin.protocol, 'http:');
assert.ok(['localhost', '127.0.0.1'].includes(origin.hostname) && origin.port, 'Use an isolated local Lutra instance');
const { chromium, expect } = createRequire(import.meta.url)('playwright/test');
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const context = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce' });
    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const compose = text => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    const confirm = text => cdp.send('Input.insertText', { text });
    const title = page.locator('textarea[data-note-title]');
    const body = page.locator('.bn-editor[contenteditable=true]').first();
    const drafts = [];
    page.on('request', request => {
        if (request.method() === 'POST' && request.url().endsWith('/api/notes')) drafts.push(request.postData());
    });
    await page.goto(origin.origin);
    await page.locator('header').getByRole('button', { name: '新建文档' }).first().click();
    await title.click();
    await compose('biaoti');
    for (const key of ['Escape', 'Enter', ' ']) {
        assert.ok(await title.evaluate((node, key) => node.dispatchEvent(new KeyboardEvent('keydown', {
            key, keyCode: 229, isComposing: true, bubbles: true, cancelable: true,
        })), key));
    }
    await confirm('标题');
    await title.press('Enter');
    const saved = page.waitForResponse(r => r.url().endsWith('/api/notes') && r.request().postData()?.includes('中文正文'));
    await compose('zhongwen');
    await confirm('中文正文');
    assert.ok((await saved).ok());
    assert.ok(drafts.every(data => !/biaoti|zhongwen/.test(data)));
    await page.reload();
    await body.getByText('中文正文').waitFor();
    assert.equal(await title.inputValue(), '标题');

    const peer = await context.newPage();
    await peer.goto(page.url());
    await peer.getByText('中文正文', { exact: true }).first().waitFor();
    await page.bringToFront();
    await title.click();
    await title.press('End');
    await compose('ceshi');
    const peerSaved = peer.waitForResponse(r => r.url().endsWith('/api/notes') && r.request().postData()?.includes('远端标题'));
    await peer.locator('textarea[data-note-title]').fill('远端标题');
    assert.ok((await peerSaved).ok());
    assert.equal(await title.inputValue(), '标题ceshi');
    await confirm('测试');
    for (const tab of [page, peer]) {
        await expect(tab.locator('textarea[data-note-title]')).toHaveValue('远端标题测试');
    }
    await peer.close();
    await title.press('Enter');
    await page.keyboard.press('End');
    await compose('shuru');
    await confirm('输入');
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await expect(body).toContainText('中文正文输入');
    await page.keyboard.press(mod + '+z');
    await expect(body).not.toContainText('输入');
    await expect(body).toContainText('中文正文');
    await page.keyboard.press(mod + '+Shift+z');
    await expect(body).toContainText('中文正文输入');
    console.log('Editor composition, reload, concurrent title merge and undo/redo passed');
    await page.goto(origin.origin);
    await page.locator('header').getByRole('button', { name: '新建文档' }).first().click();
    await title.press('Enter');
    await body.evaluate(el => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nfirst();\nsecond();\n```');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await body.locator('td').last().click();
    await page.keyboard.press('Tab');
    await expect(body.locator('tr')).toHaveCount(3);
    await page.keyboard.insertText('新增');
    await expect(body.locator('tr').last().locator('td').first()).toHaveText('新增');
    const code = body.locator('pre code');
    await code.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    assert.match(await page.evaluate(() => window.getSelection().toString()), /first\(\);\ns/);
    await page.keyboard.press('Tab');
    assert.equal(await code.textContent(), '  first();\n  second();');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await code.textContent(), 'first();\nsecond();');
    console.log('Table append and multiline code indentation passed');
} finally {
    await browser.close();
}
