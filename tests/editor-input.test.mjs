import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { KernProvider } from '../src/lib/yjs-provider.ts';
import { isImeComposing } from '../src/lib/hotkeys.ts';

test('native and React shortcuts leave composition and Safari confirmation keys alone', () => {
    assert.equal(isImeComposing({ isComposing: true, keyCode: 27 }), true);
    assert.equal(isImeComposing({ nativeEvent: { isComposing: false, keyCode: 229 } }), true);
    assert.equal(isImeComposing({ isComposing: false, keyCode: 27 }), false);
});

test('offline composition queues one final edit and preserves earlier and later edits', t => {
    const doc = new Y.Doc();
    const peer = new Y.Doc();
    const provider = new KernProvider('draft', doc, { connect: false });
    t.after(() => { provider.destroy(); doc.destroy(); peer.destroy(); });
    const body = doc.getText('body');
    body.insert(0, '前');
    provider.beginComposition();
    body.insert(1, 'pinyin');
    assert.equal(provider.pendingUpdates.length, 1);
    body.delete(1, 6);
    body.insert(1, '拼音');
    provider.endComposition();
    body.insert(3, '后');
    const seen = [];
    peer.getText('body').observe(() => seen.push(peer.getText('body').toString()));
    for (const update of provider.pendingUpdates) Y.applyUpdate(peer, update);
    assert.deepEqual(seen, ['前', '前拼音', '前拼音后']);
});
