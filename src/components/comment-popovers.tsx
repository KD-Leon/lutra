import { createContext, useContext, useLayoutEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { CommentsExtension } from "@blocknote/core/comments";
import { useBlockNoteEditor, useExtension } from "@blocknote/react";
import { FloatingComposer, FloatingComposerController, FloatingThreadController, Thread } from "@blocknote/react/comments";
import { useT } from "@/i18n";
import { Dialog } from "./dialog";

type DraftEditor = ComponentProps<typeof FloatingComposer>["newCommentEditor"];
const DraftRef = createContext<RefObject<DraftEditor | null> | null>(null);

// BlockNote owns the draft editors and exposes them only to the floating cards.
function useActiveDraft(editor?: DraftEditor) {
    const draft = useContext(DraftRef);
    useLayoutEffect(() => {
        if (!draft || !editor) return;
        draft.current = editor;
        return () => { draft.current = null; };
    }, [draft, editor]);
}

function ComposerCard(props: ComponentProps<typeof FloatingComposer>) {
    useActiveDraft(props.newCommentEditor);
    return <FloatingComposer {...props} />;
}

function ThreadCard(props: ComponentProps<typeof Thread>) {
    useActiveDraft(props.newCommentEditor);
    return <Thread {...props} />;
}

export function CommentPopovers() {
    const t = useT();
    const editor = useBlockNoteEditor();
    const comments = useExtension(CommentsExtension);
    const draft = useRef<DraftEditor>(null);
    const [confirming, setConfirming] = useState(false);

    function discard() {
        setConfirming(false);
        if (comments.store.state.pendingComment) comments.stopPendingComment();
        else comments.selectThread(undefined);
        editor.focus();
    }

    const floatingUIOptions = {
        elementProps: { style: { zIndex: 40 } },
        // Without a focus manager, BlockNote treats the document as part of the reply card.
        focusManagerProps: { disabled: false, initialFocus: -1, modal: false, closeOnFocusOut: false },
        useDismissProps: { enabled: !confirming },
        useFloatingOptions: {
            onOpenChange(open: boolean, event?: Event) {
                if (open || confirming || (event?.target instanceof Element && event.target.closest('[role="dialog"]'))) return;
                if (draft.current?.isEmpty) return discard();
                event?.preventDefault();
                setConfirming(true);
            },
        },
    };

    const title = t("editor.comments.discardTitle");
    return (
        <DraftRef.Provider value={draft}>
            <FloatingComposerController floatingComposer={ComposerCard} floatingUIOptions={floatingUIOptions} />
            <FloatingThreadController floatingThread={ThreadCard} floatingUIOptions={floatingUIOptions} />
            <Dialog
                open={confirming}
                onClose={() => setConfirming(false)}
                onCloseAutoFocus={() => draft.current?.focus()}
                title={title}
                panelClassName="w-full max-w-sm p-5 space-y-5"
            >
                <h2 className="text-base font-medium text-[var(--color-ink)]">{title}</h2>
                <div className="flex justify-end gap-2">
                    <button type="button" className="rounded-lg bg-[var(--color-sidebar-active)] px-3 py-2 text-sm font-medium text-[var(--color-ink)] hover:opacity-80" onClick={() => setConfirming(false)}>
                        {t("editor.comments.keepWriting")}
                    </button>
                    <button type="button" className="rounded-lg px-3 py-2 text-sm font-medium text-[var(--color-danger)] hover:bg-[var(--color-sidebar-active)]" onClick={discard}>
                        {t("editor.comments.discard")}
                    </button>
                </div>
            </Dialog>
        </DraftRef.Provider>
    );
}
