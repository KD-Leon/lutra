import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteSaveQueue } from '../src/lib/note-flush.ts';

test('saving again while a write is pending persists only the latest subsequent edit', async () => {
    const save = createNoteSaveQueue();
    const first = Promise.withResolvers();
    const writes = [];
    const write = async title => {
        if (title === 'A') await first.promise;
        writes.push(title);
    };
    const pending = ['A', 'B', 'C'].map(title => save(() => write(title)));
    first.resolve();
    await Promise.all(pending);
    assert.deepEqual(writes, ['A', 'C']);
});

test('a failed write does not block a subsequent edit', async () => {
    const save = createNoteSaveQueue();
    await assert.rejects(save(async () => { throw new Error('offline'); }), /offline/);
    let saved = false;
    await save(async () => { saved = true; });
    assert.ok(saved);
});
