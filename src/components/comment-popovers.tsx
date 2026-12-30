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
    const comments = useExtension(CommentsExtension);
    if (!comments.threadStore.auth.canAddComment(props.thread)) {
        return <div className="kern-no-comment"><Thread {...props} /></div>;
    }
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
                if (open || confirming || (event?.target instanceof Element && event.target.closest('[role="dialog"], .kern-mention-menu'))) return;
                if (!draft.current) {
                    if (!comments.store.state.pendingComment) comments.selectThread(undefined);
                    return;
                }
                if (draft.current.isEmpty) return discard();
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
                panelClassName="w-full max-w-[340px] overflow-hidden"
            >
                <h2 className="p-3.5 text-[13.5px] font-medium text-[var(--color-ink)]">{title}</h2>
                <div className="ui-dialog-foot">
                    <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setConfirming(false)}>
                        {t("editor.comments.keepWriting")}
                    </button>
                    <button type="button" className="ui-btn ui-btn-danger" onClick={discard}>
                        {t("editor.comments.discard")}
                    </button>
                </div>
            </Dialog>
        </DraftRef.Provider>
    );
}
