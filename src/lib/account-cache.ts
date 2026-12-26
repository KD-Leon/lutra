export function documentCacheName(userId: string, noteId: string) {
    return `kern-doc:${encodeURIComponent(userId)}:${encodeURIComponent(noteId)}`;
}
