import test from 'node:test';
import assert from 'node:assert/strict';
import { importMarkdownFiles } from '../src/lib/markdown-import.ts';

test('directory import resolves relative images and groups notes by parent folder', async () => {
    const file = (path, text) => Object.assign(new File([text], path.split('/').pop()), { webkitRelativePath: path });
    const notes = [];
    const result = await importMarkdownFiles({
        saveNote: async (_, title, content, folder) => notes.push({ title, content, folder }),
        uploadMedia: async () => ({ id: 'photo' }),
    }, [file('Root/Team/Report.md', '![Photo](../photo.png)'), file('Root/photo.png', 'image'), file('Root/ignore.txt', '')], name => name);
    assert.equal(result.failed, 0);
    assert.equal(notes[0].folder, 'Team');
    assert.ok(notes[0].content.includes('/api/media/photo/file'));
});
