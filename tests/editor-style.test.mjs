import assert from 'node:assert/strict';
import test from 'node:test';
import { readNoteEditorStyle, writeNoteEditorStyle, EDITOR_WALLPAPER_KEY } from '../src/lib/editor-style.ts';

function mockStorage(t) {
    const data = new Map();
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
    } });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else delete globalThis.localStorage;
    });
    return data;
}

test('global wallpaper follows edits and restores individual backgrounds when disabled', t => {
    const data = mockStorage(t);
    data.set(EDITOR_WALLPAPER_KEY, 'hills');
    writeNoteEditorStyle('one', { wallpaper: 'spring' });
    writeNoteEditorStyle('two', { wallpaper: 'mist', font: 'serif' });
    writeNoteEditorStyle('one', { syncWallpaper: true });
    assert.equal(readNoteEditorStyle('two').wallpaper, 'spring');
    writeNoteEditorStyle('two', { wallpaper: 'plain' });
    assert.equal(readNoteEditorStyle('one').wallpaper, 'plain');
    assert.equal(readNoteEditorStyle('new').wallpaper, 'plain');
    assert.equal(readNoteEditorStyle('two').font, 'serif');
    writeNoteEditorStyle('two', { syncWallpaper: false });
    assert.equal(readNoteEditorStyle('one').wallpaper, 'spring');
    assert.equal(readNoteEditorStyle('two').wallpaper, 'mist');
    assert.equal(readNoteEditorStyle('new').wallpaper, 'hills');
});

test('note colors survive wallpaper changes without pinning inherited preferences', (t) => {
    const data = mockStorage(t);
    writeNoteEditorStyle('one', { paperColor: '#faf3ef', textColor: '#423422' });
    data.set(EDITOR_WALLPAPER_KEY, 'hills');
    assert.equal(readNoteEditorStyle('one').wallpaper, 'hills');
    writeNoteEditorStyle('one', { wallpaper: 'spring' });
    assert.equal(readNoteEditorStyle('one').paperColor, '#faf3ef');
    assert.equal(readNoteEditorStyle('one').textColor, '#423422');
    assert.equal(readNoteEditorStyle('two').paperColor, undefined);
    writeNoteEditorStyle('one', { paperColor: undefined });
    assert.equal(readNoteEditorStyle('one').paperColor, undefined);
    assert.equal(readNoteEditorStyle('one').textColor, '#423422');
    assert.equal(readNoteEditorStyle('one').wallpaper, 'spring');
});
