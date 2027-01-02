export type AccessLevel = "view" | "comment" | "edit";

export type Note = {
    kind?: "artifact" | "note";
    artifact_format?: string | null;
    id: string;
    permission?: "owner" | AccessLevel;
    owner?: ResolvedUser | null;
    shared?: boolean;
    owner_name?: string;
    title: string;
    content: string;
    /** Short snippet of body text for list rows; populated by the list endpoint. */
    preview?: string;
    folder_id?: string | null;
    sync_mode?: "cloud" | "local";
    published?: boolean | number;
    published_at?: number | null;
    published_title?: string | null;
    favorite?: boolean | number;
    favorite_at?: number | null;
    purge_at?: number | null;
    color?: string | null;
    deleted_at?: number | null;
    yjs_initialized_at?: number | null;
    created_at: number;
    updated_at: number;
};

export type Share = {
    id: string;
    shared_with_id?: string | null;
    shared_with_email?: string | null;
    shared_with_name?: string | null;
    shared_with_image?: string | null;
    permission: AccessLevel | "collab";
    token?: string;
    created_at: number;
    expires_at?: number | null;
    opens?: number;
    joined_via_link?: number;
};

export type FolderRef = { id: string; name: string; color: string; icon?: string };

export type OutgoingShare = {
    id: string;
    shared_at: number;
    recipients: number;
    link_access: Share["permission"] | null;
    folder_id?: string | null;
    folder?: FolderRef;
};

export type SharedNote = {
    id: string;
    title: string;
    preview?: string;
    owner_id: string;
    owner_name: string;
    owner_image?: string | null;
    permission: AccessLevel;
    shared_at: number;
    updated_at: number;
    unread?: boolean;
    folder?: FolderRef | null;
};

export type SharedFolder = FolderRef & {
    description?: string;
    owner_id: string;
    owner_name: string;
    owner_image?: string | null;
    permission: AccessLevel;
    shared_at: number;
    unread?: boolean;
    count: number;
};

export type AppNotification = {
    id: string;
    kind: "share" | "mention" | "reply" | "access_request" | "access_granted";
    owner_id: string;
    note_id: string;
    folder_id: string | null;
    actor_id: string;
    actor_name: string | null;
    actor_image: string | null;
    thread_id: string | null;
    excerpt: string;
    permission: AccessLevel | null;
    created_at: number;
    read_at: number | null;
    title: string;
    own: boolean;
};

export type AccessRequest = Pick<AppNotification, "id" | "actor_id" | "actor_name" | "actor_image" | "permission" | "created_at">;

export type NoteVisit = { since: number | null; changed: string[]; removed: number };

export type NotePerson = ResolvedUser & { permission: "owner" | AccessLevel };

export type ShareOptions = { email?: string; userId?: string; permission?: string; expiresIn?: number | null };

export type Profile = {
    userId: string;
    username?: string | null;
    pageTitle: string;
    pageDescription: string;
    font: "sans" | "serif" | "mono";
    colorMode: "light" | "dark";
};

export type NoteVersion = {
    id: string;
    note_id: string;
    title: string;
    is_checkpoint: number;
    content?: string;
    created_by: string;
    kind?: "session" | "backup" | "restore" | "merge" | "manual";
    summary?: string | null;
    created_at: number;
    authors?: ResolvedUser[];
};

export type SaveResult = {
    ok: true;
    note?: Note | null;
};

export type SessionHandle = {
    sessionId: string;
};

export type Folder = {
    is_space?: number;
    parent_id?: string | null;
    space_id?: string | null;
    id: string;
    name: string;
    color: string;
    description?: string;
    icon?: string;
    sort_order: number;
    created_at: number;
    updated_at: number;
};

export type MediaItem = {
    id: string;
    type: "image" | "video" | "pdf";
    filename: string;
    r2_key: string;
    mime_type: string;
    size: number;
    width?: number | null;
    height?: number | null;
    published?: boolean | number;
    caption?: string | null;
    created_at: number;
    updated_at: number;
};

export type User = {
    id: string;
    name?: string;
    email?: string;
    image?: string | null;
    isAnonymous?: boolean;
};

export type ResolvedUser = {
    id: string;
    name?: string | null;
    image?: string | null;
};

export interface KernAdapter {
    // Auth
    getSession(): Promise<User | null>;
    signIn(): Promise<User | null>;
    signOut(): Promise<void>;
    resolveUsers(ids: string[]): Promise<ResolvedUser[]>;

    // Notes
    getNotes(): Promise<Note[]>;
    getNotesList(): Promise<Note[]>;
    backlinks?(title: string): Promise<string[]>;
    getNotesWithContent(): Promise<Note[]>;
    getCachedNotesList?(): Promise<Note[]>;
    /**
     * Full-text search over the user's notes (title + body). Server-side: the
     * notes list deliberately omits `content`, so nothing client-side can search
     * bodies. Optional — adapters without a server fall back to a local scan.
     */
    searchNotes?(query: string, limit?: number, scope?: "shared"): Promise<Note[]>;
    getNote(id: string, shareToken?: string): Promise<Note | null>;
    getNoteMeta(id: string, shareToken?: string): Promise<Partial<Note> | null>;
    saveNote(id: string, title: string, content: string, folderId?: string | null, kind?: Note["kind"]): Promise<SaveResult>;
    flushNote(noteId: string, reason: string): Promise<SaveResult>;
    deleteNote(id: string): Promise<void>;
    getTrash(): Promise<Note[]>;
    restoreNote(id: string): Promise<Note | null>;
    permanentlyDeleteNote(id: string): Promise<void>;

    // Folders
    getFolders(options?: { strict?: boolean }): Promise<Folder[]>;
    getCachedFolders?(): Promise<Folder[]>;
    saveFolder(folder: Partial<Folder> & { id: string; name: string }): Promise<void>;
    reorderFolders(ids: string[]): Promise<void>;
    deleteFolder(id: string): Promise<void>;
    moveNoteToFolder(noteId: string, folderId: string | null): Promise<void>;
    setNoteSyncMode(noteId: string, mode: "cloud" | "local"): Promise<void>;
    setNoteFavorite?(noteId: string, favorite: boolean): Promise<void>;

    // Sharing
    /** `noteId` may be `folder:<id>` to share a whole folder. */
    createShare(noteId: string, opts: ShareOptions): Promise<{ id: string; shareToken: string }>;
    listShares(noteId: string): Promise<Share[]>;
    changeLinkPermission(id: string, permission: Share["permission"]): Promise<void>;
    changeLinkExpiry(id: string, expiresIn: number | null): Promise<void>;
    recentCollaborators(): Promise<ResolvedUser[]>;
    getSharedFolders(): Promise<SharedFolder[]>;
    leaveSharedFolder(ownerId: string, folderId: string): Promise<void>;
    seeSharedFolder(ownerId: string, folderId: string): Promise<void>;
    getNotifications(): Promise<AppNotification[]>;
    markNotificationsRead(id?: string): Promise<void>;
    accessRequestStatus(target: { token?: string; noteId?: string }): Promise<{ available: boolean; pending: boolean }>;
    requestAccess(target: { token?: string; noteId?: string }, permission: AccessLevel): Promise<{ pending?: boolean; granted?: boolean }>;
    accessRequestsFor(noteId: string): Promise<AccessRequest[]>;
    answerAccessRequest(id: string, approve: boolean, permission?: AccessLevel): Promise<void>;
    visitNote(noteId: string, shareToken?: string): Promise<NoteVisit>;
    notePeople(noteId: string, shareToken?: string): Promise<NotePerson[]>;
    deleteShare(id: string): Promise<void>;
    getSharedWithMe(): Promise<SharedNote[]>;
    leaveSharedNote?(noteId: string): Promise<void>;
    getSharedByMe?(): Promise<OutgoingShare[]>;

    // History
    getNoteHistory(noteId: string, shareToken?: string): Promise<NoteVersion[]>;
    getVersion(noteId: string, versionId: string): Promise<NoteVersion | null>;
    restoreVersion(noteId: string, versionId: string): Promise<Note | null>;
    beginEditSession(noteId: string): Promise<SessionHandle>;
    finalizeEditSession(noteId: string, sessionId: string, reason: string): Promise<{ versionId?: string }>;

    // Media
    getMedia(): Promise<MediaItem[]>;
    getStorageUsage(): Promise<{ used: number; quota: number }>;
    getStorageCleanup(): Promise<{ unused: number; history: number; versions: number }>;
    freeStorage(includeHistory: boolean): Promise<{ freed: number; used: number; quota: number }>;
    uploadMedia(file: File, dimensions?: { width: number; height: number }, noteId?: string, shareToken?: string): Promise<MediaItem>;
    deleteMedia(id: string): Promise<void>;
    publishMedia(id: string, published: boolean): Promise<void>;
    updateMediaCaption(id: string, caption: string): Promise<void>;
    getMediaUrl(id: string): string;

    // Account
    deleteAccount(): Promise<void>;

    // Publishing
    publishNote(noteId: string, published: boolean): Promise<void>;

    // Profile
    getProfile(): Promise<Profile>;
    updateProfile(data: Partial<Profile>): Promise<void>;
    getPublicPageUrl(username: string, noteId?: string): string;

    /**
     * Subscribe to server-pushed note/media changes for the signed-in user so
     * lists stay live across devices without a manual refresh. Opens a single
     * lightweight WebSocket that receives the DO's `broadcastJson` control
     * messages (it does NOT run the CRDT/collab protocol). Returns an
     * unsubscribe function. Optional — surfaces without a realtime channel
     * simply omit it and fall back to revalidate-on-navigation.
     */
    subscribeToNoteEvents?(handler: (evt: NoteEvent) => void): () => void;
}

export type NoteEvent =
    | { type: "note-updated"; note: Note }
    | { type: "note-deleted"; id: string }
    | { type: "media-added"; media: MediaItem }
    | { type: "media-deleted"; id: string }
    | { type: "folders-changed" }
    | { type: "shares-changed" }
    | { type: "notification"; id: string }
    | { type: "notifications-changed" }
    | { type: "reconnected" };
