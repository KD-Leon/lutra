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

test('a failed refresh cannot be mistaken for an empty shelf', async () => {
    const { WebAdapter } = await import('../src/lib/web-adapter.ts');
    const adapter = new WebAdapter();
    adapter.request = async () => new Response(null, { status: 503 });
    await assert.rejects(adapter.getNotesList());
});

test('an HTTP save alone cannot confirm cloud sync while edits are awaiting acknowledgement', async () => {
    const { visibleSaveState } = await import('../src/lib/note-flush.ts');
    assert.equal(visibleSaveState('saved', 'pending', true), 'pending');
    assert.equal(visibleSaveState('saved', 'confirmed', false), 'offline');
    assert.equal(visibleSaveState('error', 'confirmed', true), 'error');
    assert.equal(visibleSaveState('saved', 'confirmed', true), 'saved');
    assert.equal(visibleSaveState('idle', 'interrupted', true), 'interrupted');
});

test('a failed write does not block a subsequent edit', async () => {
    const save = createNoteSaveQueue();
    await assert.rejects(save(async () => { throw new Error('offline'); }), /offline/);
    let saved = false;
    await save(async () => { saved = true; });
    assert.ok(saved);
});
