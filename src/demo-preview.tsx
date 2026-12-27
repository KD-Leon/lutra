import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { useMemo, useState, useEffect, useRef } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote, RenderInPortalElement } from "@blocknote/react";
import { CommentsExtension, ThreadStoreAuth, type CommentData } from "@blocknote/core/comments";
import { YjsThreadStore } from "@blocknote/core/yjs";
import { createUserStore } from "@blocknote/core";
import { en as enDictionary } from "@blocknote/core/locales";
import * as Y from "yjs";
import { TextSelection } from "prosemirror-state";
import { ArrowLeft, Star, Share2, MessageSquare, LayoutGrid, History, SquarePen, Library, FileText, Folder, Compass, Lightbulb } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { CommentMarkers } from "@/components/comment-markers";
import { CommentsSidebarPanel } from "@/components/comments-sidebar";
import { setLanguage } from "@/i18n";
import { CommentPopovers } from "@/components/comment-popovers";
import "@blocknote/mantine/style.css";
import "@/styles/globals.css";
import "@/styles/blocknote-overrides.css";

document.documentElement.lang = "en-US";
setLanguage("en");
localStorage.setItem("theme", "light");
const origToLocale = Date.prototype.toLocaleString;
Date.prototype.toLocaleString = function (locales?: any, opts?: any) {
    if (opts && opts.month === "short") return origToLocale.call(this, "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return origToLocale.call(this, locales, opts);
};

const PEOPLE: Record<string, { name: string; color: string; initials: string; avatar: string }> = {
    u_maya: { name: "Maya Lin", color: "#3A7CA5", initials: "ML", avatar: "" },
    u_theo: { name: "Theo Hart", color: "#7B61C9", initials: "TH", avatar: "" },
    u_june: { name: "June Park", color: "#C97B3D", initials: "JP", avatar: "" },
    u_dan: { name: "Daniel Reed", color: "#3E6B52", initials: "DR", avatar: "" },
};
for (const p of Object.values(PEOPLE)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="${p.color}"/><text x="32" y="41" font-family="Arial,sans-serif" font-size="25" font-weight="700" fill="#FFFFFF" text-anchor="middle">${p.initials}</text></svg>`;
    p.avatar = "data:image/svg+xml," + encodeURIComponent(svg);
}

class DemoAuth extends ThreadStoreAuth {
    private current: () => string;
    constructor(current: () => string) { super(); this.current = current; }
    canCreateThread() { return true; }
    canAddComment() { return true; }
    canUpdateComment(c: CommentData) { return c.userId === this.current(); }
    canDeleteComment() { return true; }
    canDeleteThread() { return true; }
    canResolveThread() { return true; }
    canUnresolveThread() { return true; }
    canAddReaction() { return true; }
    canDeleteReaction() { return true; }
}

const DEMO_CSS = `
body { margin: 0; background: #ECEEEF; color: var(--color-ink); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.demo-shell { display: flex; min-height: 100vh; padding: 14px; box-sizing: border-box; }
.demo-window { background: var(--color-card); border: 1px solid var(--color-border-warm); border-radius: 14px; box-shadow: var(--shadow-card); display: flex; flex: 1; overflow: hidden; }
.demo-sidebar { width: 250px; flex: none; padding: 16px 10px; box-sizing: border-box; background: #FAFBFB; border-right: 1px solid var(--color-border-warm); font-size: 13px; }
.demo-sidebar-row { display: flex; align-items: center; gap: 10px; padding: 7px 11px; border-radius: 8px; color: var(--color-ink); line-height: 1.3; }
.demo-sidebar-row.active { background: var(--color-sidebar-active); font-weight: 600; }
.demo-muted { color: var(--color-ink-muted); }
.demo-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.demo-topbar { display: flex; align-items: center; justify-content: space-between; height: 50px; padding: 0 22px; border-bottom: 1px solid color-mix(in srgb, var(--color-border-warm) 50%, transparent); font-size: 13px; background: var(--color-card); flex: none; }
.demo-canvas-wrap { display: flex; align-items: flex-start; justify-content: center; gap: 32px; padding: 22px 32px 36px; box-sizing: border-box; }
.demo-doc-col { flex: 1 1 0; min-width: 0; max-width: 720px; }
.demo-doc-col .ProseMirror { padding: 0 !important; min-height: 0 !important; }
.demo-doc-col .bn-editor { padding-inline: 0 !important; }
.demo-side { width: 352px; flex: none; }

/* Make comment text crisp */
.kern-comments .bn-thread { padding: 6px 16px 12px !important; }
.kern-comments .bn-thread-comments { gap: 6px !important; }
.bn-mantine .bn-thread { --bn-thread-color: var(--color-ink); min-width: 0; max-width: 100%; }
.bn-mantine .bn-editor { font-size: 13.5px; line-height: 1.55; }

/* Match highlight tint to numbered badge tones */
.kern-blocknote .ProseMirror span.bn-thread-mark { background-color: rgba(30,118,168,0.13); }
.kern-blocknote .ProseMirror span.bn-thread-mark[data-tint="1"] { background-color: rgba(30, 118, 168, 0.13) !important; border-bottom: 1.5px solid rgba(30, 118, 168, 0.35); border-radius: 3px; padding: 1px 2px; margin: -1px -1px; }
.kern-blocknote .ProseMirror span.bn-thread-mark[data-tint="2"] { background-color: rgba(123, 97, 201, 0.13) !important; border-bottom: 1.5px solid rgba(123, 97, 201, 0.35); border-radius: 3px; padding: 1px 2px; margin: -1px -1px; }
.kern-blocknote .ProseMirror span.bn-thread-mark[data-tint="3"] { background-color: rgba(20, 140, 124, 0.13) !important; border-bottom: 1.5px solid rgba(20, 140, 124, 0.35); border-radius: 3px; padding: 1px 2px; margin: -1px -1px; }
.kern-blocknote .ProseMirror span.bn-thread-mark[data-tint="4"] { background-color: rgba(201, 123, 35, 0.15) !important; border-bottom: 1.5px solid rgba(201, 123, 35, 0.4); border-radius: 3px; padding: 1px 2px; margin: -1px -1px; }
.bn-thread-mark-selected { text-decoration: none !important; }
.kern-blocknote button.kern-comment-badge { margin-inline: 0.28em; vertical-align: 0.42em; font-size: 10.5px; min-width: 17px; height: 17px; }

.demo-mobile { background: var(--color-card); width: 100%; min-height: 100vh; box-sizing: border-box; }
.demo-mobile .demo-topbar { padding: 0 14px; height: 48px; }
.demo-mobile .demo-canvas-wrap { flex-direction: column; padding: 16px 18px 20px; gap: 16px; }
.demo-mobile .demo-side { width: 100%; }
.demo-mobile .ProseMirror { font-size: 15px !important; line-height: 1.65 !important; }
.demo-mobile .ProseMirror h1 { font-size: 26px !important; }
.demo-mobile .ProseMirror h2 { font-size: 19px !important; }
.demo-mobile .demo-card-aside { border: 1px solid var(--color-border-warm); border-radius: 14px; box-shadow: var(--shadow-card); background: var(--color-card); overflow: hidden; max-height: 365px; }
`;

function DemoApp() {
    const params = new URLSearchParams(location.search);
    const view = params.get("view") || "desktop-sidebar";
    const isMobile = view.startsWith("mobile");
    const [sidebarEl, setSidebarEl] = useState<HTMLElement | null>(null);
    const [ready, setReady] = useState(false);
    const authorRef = useRef("u_dan");
    const ydoc = useMemo(() => new Y.Doc(), []);

    const commentThreadStore = useMemo(() => {
        let activeAuthor = "u_dan";
        (window as any).__setDemoAuthor = (id: string) => { activeAuthor = id; };
        return new Proxy(new YjsThreadStore("u_dan", ydoc.getMap("threads"), new DemoAuth(() => activeAuthor)), {
            get(target, prop, receiver) {
                const val = Reflect.get(target, prop, target);
                if (typeof val === "function") {
                    if (prop === "createThread" || prop === "addComment") {
                        return (opts: any) => {
                            const inst = new YjsThreadStore(activeAuthor, ydoc.getMap("threads"), new DemoAuth(() => activeAuthor));
                            return (inst as any)[prop](opts);
                        };
                    }
                    return val.bind(target);
                }
                return val;
            },
        }) as unknown as YjsThreadStore;
    }, [ydoc]);
    const userStore = useMemo(() => createUserStore(async (ids) => ids.map(id => {
        const p = PEOPLE[id] ?? { name: "Guest", avatar: "" };
        return { id, username: p.name, avatarUrl: p.avatar };
    })), []);

    const editor = useCreateBlockNote({
        dictionary: enDictionary,
        initialContent: [
            { type: "heading", props: { level: 1 }, content: "Before the river wakes" },
            { type: "image", props: { url: "/demo-river.png", caption: "" } },
            { type: "paragraph", content: "At 5:17 the first boat came out of the mist. We heard the oars before we saw it." },
            { type: "paragraph", content: "An otter slipped out of the reeds and followed the boat for a few strokes. It dove straight through the sun's reflection." },
            { type: "heading", props: { level: 2 }, content: "Where to meet on Sunday" },
            { type: "paragraph", content: "Meet me at the blue gate by the old mill. The path along the south bank is still muddy, so we'll take the ridge trail." },
            { type: "paragraph", content: "Bring the binoculars and a flask of coffee. Don't forget the spare AA batteries for the trail camera." },
            { type: "heading", props: { level: 2 }, content: "For the next visit" },
            { type: "checkListItem", props: { checked: true }, content: "Sketch the pines on the north bank" },
            { type: "checkListItem", props: { checked: false }, content: "Record the sound of the oars before sunrise" },
            { type: "checkListItem", props: { checked: false }, content: "Find the narrow path through the reeds" },
        ] as any,
        extensions: [CommentsExtension({ threadStore: commentThreadStore, resolveUsers: userStore }), CommentMarkers()] as any,
    });

    useEffect(() => {
        let done = false;
        (async () => {
            await new Promise(r => setTimeout(r, 150));
            if (done) return;

            const add = async (phrase: string, uid: string, body: string) => {
                (window as any).__setDemoAuthor(uid); authorRef.current = uid;
                const view = (editor as any).prosemirrorView;
                const doc = view.state.doc;
                const found = findRange(doc, phrase);
                view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, found.from, found.to)));
                const comments: any = editor.getExtension(CommentsExtension);
                await comments.createThread({ initialComment: { body: [{ type: "paragraph", content: [{ type: "text", text: body }] }] } });
                await new Promise(r => setTimeout(r, 60));
            };

            const reply = async (uid: string, phrase: string, body: string) => {
                (window as any).__setDemoAuthor(uid); authorRef.current = uid;
                const comments: any = editor.getExtension(CommentsExtension);
                const found = findRange((editor as any).prosemirrorView.state.doc, phrase);
                const positions = comments.store.state.threadPositions;
                for (const [id, p] of positions.entries()) {
                    if (Math.abs(p.from - found.from) < 3 && Math.abs(p.to - found.to) < 3) {
                        await commentThreadStore.addComment({ threadId: id, comment: { body: [{ type: "paragraph", content: [{ type: "text", text: body }] }] } });
                    }
                }
            };

            await add("followed the boat for a few strokes", "u_theo", "Love this image — maybe name the color of the light on the water?");
            await add("the blue gate", "u_maya", "Is this the blue gate by the old mill? Let's meet on the east side where there's shade.");
            await add("spare AA batteries", "u_maya", "I'll pack four fresh batteries. Should I bring the spare memory cards too?");
            await add("Record the sound of the oars", "u_june", "I can bring my recorder and be at the jetty by 5:30.");

            await reply("u_dan", "followed the boat for a few strokes", "How about “warm gold on the water, just before the sun cleared the mist”? Ties into the cover.");
            await reply("u_theo", "the blue gate", "Yes! I'll be by the bike racks in a yellow raincoat.");
            await reply("u_dan", "spare AA batteries", "Cards are in the top pocket — see you at seven!");

            // Fixed clean timestamps (Dec 26, ~06:10 AM)
            const baseTime = new Date(2026, 11, 26, 6, 12, 0).getTime();
            const store: any = commentThreadStore;
            let idx = 0;
            store.threadsYMap.forEach((tMap: any) => {
                const t = baseTime + idx * 60000;
                tMap.set("createdAt", t);
                tMap.set("updatedAt", t);
                const list = tMap.get("comments");
                list?.forEach((c: any, ci: number) => {
                    c.set("createdAt", t + ci * 60000);
                    c.set("updatedAt", t + ci * 60000);
                });
                idx++;
            });

            await new Promise(r => setTimeout(r, 100));
            (editor as any).prosemirrorView.focus();
            // Blur to clear selection highlight
            (editor as any).prosemirrorView.dom.blur();
            const view = (editor as any).prosemirrorView;
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 1)));
            window.getSelection()?.removeAllRanges();

            colorizeMarks();
            setReady(true);
            (window as any).__demoComments = editor.getExtension(CommentsExtension);
        })();
        return () => { done = true; };
    }, [editor]);

    useEffect(() => {
        if (!ready) return;
        const t = setTimeout(() => {
            const comments: any = (window as any).__demoComments;
            if (view === "mobile-thread" || view === "desktop-popover") {
                const phrase = view === "mobile-thread" ? "the blue gate" : "the blue gate";
                const doc = (editor as any).prosemirrorView.state.doc;
                const found = findRange(doc, phrase);
                for (const [id, pos] of comments.store.state.threadPositions.entries()) {
                    if (Math.abs(pos.from - found.from) < 3) {
                        comments.selectThread(id, false);
                        setTimeout(() => {
                            const marks = Array.from(document.querySelectorAll(".bn-thread-mark[data-bn-thread-id]"));
                            const target = marks.find(m => (m.textContent || "").includes(phrase));
                            target?.scrollIntoView({ block: "center", behavior: "instant" });
                            colorizeMarks();
                        }, 250);
                        break;
                    }
                }
            }
            setTimeout(colorizeMarks, 350);
        }, 100);
        return () => clearTimeout(t);
    }, [ready, view, editor]);

    // Keep tint data attributes updated on badge mount
    useEffect(() => {
        if (!ready) return;
        const id = setInterval(colorizeMarks, 400);
        return () => clearInterval(id);
    }, [ready]);

    const showSidebar = view === "desktop-sidebar" || view === "mobile-sidebar";
    const isDesktop = !isMobile;

    const topbar = (
        <div className="demo-topbar">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <ArrowLeft size={16} strokeWidth={1.7} className="demo-muted" />
                {!isMobile && <><span className="demo-muted">Field notes</span><span className="demo-muted">/</span></>}
                <span style={{ fontWeight: 500 }}>Before the river wakes</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 15, color: "var(--color-ink-muted)" }}>
                {!isMobile && <History size={16} strokeWidth={1.7} />}
                <Star size={16} strokeWidth={1.7} fill="#E8A828" color="#E8A828" />
                <MessageSquare size={16} strokeWidth={1.7} style={{ color: "var(--color-ink)" }} />
                <Share2 size={16} strokeWidth={1.7} />
                {isDesktop && <LayoutGrid size={16} strokeWidth={1.7} />}
            </div>
        </div>
    );

    const editorView = (
        <BlockNoteView editor={editor} theme="light" comments={false} className="kern-blocknote">
            <CommentPopovers />
            {showSidebar && sidebarEl && (
                <RenderInPortalElement target={sidebarEl}>
                    <CommentsSidebarPanel />
                </RenderInPortalElement>
            )}
        </BlockNoteView>
    );

    if (isMobile) {
        return (
            <div className="demo-mobile">
                <style>{DEMO_CSS}</style>
                {topbar}
                <div className="demo-canvas-wrap">
                    <div className="demo-doc-col">{editorView}</div>
                    {showSidebar && (
                        <aside ref={setSidebarEl} className="demo-side demo-card-aside" />
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="demo-shell">
            <style>{DEMO_CSS}</style>
            <div className="demo-window">
                <aside className="demo-sidebar">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 10px 16px", fontWeight: 700, fontSize: 14 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}><BrandMark size={26} />My space</span>
                    </div>
                    <div className="demo-sidebar-row demo-muted" style={{ border: "1px solid var(--color-border-warm)", marginBottom: 8, background: "var(--color-card)" }}><SquarePen size={15} />New note</div>
                    <div className="demo-sidebar-row active"><Library size={15} />All notes</div>
                    <div className="demo-sidebar-row demo-muted"><Star size={15} />Favorites</div>
                    <div style={{ margin: "18px 11px 8px", fontSize: 11.5, fontWeight: 600, color: "var(--color-ink-muted)" }}>Folders</div>
                    <div className="demo-sidebar-row"><Folder size={15} className="demo-muted" />Field notes</div>
                    <div className="demo-sidebar-row active" style={{ marginLeft: 16 }}><FileText size={14} />Before the river wakes</div>
                    <div className="demo-sidebar-row demo-muted" style={{ marginLeft: 16 }}><FileText size={14} />The tide tables</div>
                    <div className="demo-sidebar-row demo-muted"><Compass size={15} />Travel journal</div>
                    <div className="demo-sidebar-row demo-muted"><Lightbulb size={15} />Ideas</div>
                </aside>
                <div className="demo-main">
                    {topbar}
                    <div className="demo-canvas-wrap">
                        <div className="demo-doc-col">{editorView}</div>
                        {showSidebar && (
                            <aside ref={setSidebarEl} className="demo-side kern-comments rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] shadow-card overflow-y-auto" style={{ maxHeight: "calc(100vh - 92px)" }} />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function findRange(doc: any, phrase: string) {
    let result: { from: number; to: number } = { from: 1, to: 1 };
    doc.descendants((node: any, pos: number) => {
        if (result.from !== 1 || result.to !== 1) return false;
        if (node.isText && node.text) {
            const idx = node.text.indexOf(phrase);
            if (idx >= 0) {
                result = { from: pos + idx, to: pos + idx + phrase.length };
                return false;
            }
        }
        return true;
    });
    return result;
}

function colorizeMarks() {
    const marks = Array.from(document.querySelectorAll(".ProseMirror .bn-thread-mark[data-bn-thread-id]"));
    const order: string[] = [];
    marks.forEach((m) => {
        const id = m.getAttribute("data-bn-thread-id")!;
        if (!order.includes(id)) order.push(id);
    });
    marks.forEach((m) => {
        const id = m.getAttribute("data-bn-thread-id")!;
        const n = order.indexOf(id) + 1;
        m.setAttribute("data-tint", String(n));
        // Align text color badge style width
        void n;
    });
}

createRoot(document.getElementById("root")!).render(<DemoApp />);
