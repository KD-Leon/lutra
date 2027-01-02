import { BlockNoteSchema, createExtension, createInlineContentSpec, createParagraphBlockSpec, defaultInlineContentSpecs, defaultStyleSpecs } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { isImeComposing } from "@/lib/hotkeys";
import { collaboratorImage } from "@/lib/account-profile";
import { getLanguage, translate } from "@/i18n";

export type MentionPerson = { id: string; name: string; image?: string | null };

let people: MentionPerson[] = [];
let refreshPeople: (() => void) | undefined;
let redraw: (() => void) | undefined;

export function setMentionPeople(list: MentionPerson[], refresh?: () => void) {
    people = list;
    refreshPeople = refresh;
    redraw?.();
}

type Match = { from: number; to: number; query: string };

function findMatch(state: EditorState): Match | null {
    const { selection } = state;
    if (!selection.empty) return null;
    const $from = selection.$from;
    if (!$from.parent.isTextblock) return null;
    const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 40), $from.parentOffset, undefined, "\ufffc");
    const match = /(?:^|[\s\u3000\p{Script=Han}\p{P}])[@＠]([^\s@＠\ufffc]{0,24})$/u.exec(before);
    if (!match) return null;
    const query = match[1]!;
    return { from: selection.from - query.length - 1, to: selection.from, query };
}

function candidates(query: string) {
    const q = query.toLowerCase();
    return people.filter((person) => person.name.toLowerCase().includes(q)).slice(0, 8);
}

function avatar(person: MentionPerson) {
    const el = document.createElement("span");
    el.className = "kern-mention-avatar";
    const url = collaboratorImage(person.image);
    if (url) {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        el.append(img);
    } else el.textContent = Array.from(person.name.trim())[0]?.toUpperCase() ?? "?";
    return el;
}

const key = new PluginKey("kernMentions");

const MentionMenu = createExtension(() => {
    let menu: HTMLDivElement | null = null;
    let items: MentionPerson[] = [];
    let index = 0;
    let active: Match | null = null;
    let dismissed: number | null = null;
    let view: EditorView | null = null;

    const close = () => {
        if (redraw === update) redraw = undefined;
        menu?.remove();
        menu = null;
        active = null;
        items = [];
    };

    const pick = (person: MentionPerson) => {
        if (!view || !active) return;
        const type = view.state.schema.nodes.mention;
        if (!type) return;
        const tr = view.state.tr.replaceWith(active.from, active.to, [type.create({ userId: person.id, name: person.name }), view.state.schema.text(" ")]);
        close();
        view.dispatch(tr);
        view.focus();
    };

    const render = () => {
        if (!view || !active) return;
        if (!menu) {
            menu = document.createElement("div");
            menu.className = "ui-menu kern-mention-menu";
            menu.setAttribute("role", "listbox");
            menu.addEventListener("mousedown", (event) => event.preventDefault());
            document.body.append(menu);
        }
        menu.replaceChildren(...items.map((person, i) => {
            const row = document.createElement("button");
            row.type = "button";
            row.className = "ui-menu-item";
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", String(i === index));
            if (i === index) row.dataset.highlighted = "";
            const name = document.createElement("span");
            name.className = "truncate";
            name.textContent = person.name;
            row.append(avatar(person), name);
            row.onmouseenter = () => { if (index !== i) { index = i; render(); } };
            row.onclick = () => pick(person);
            return row;
        }));
        if (!items.length) {
            const empty = document.createElement("p");
            empty.className = "kern-mention-empty";
            empty.textContent = translate(getLanguage(), "collab.noPeople");
            menu.append(empty);
        }
        const coords = view.coordsAtPos(active.from);
        const height = menu.offsetHeight;
        const below = coords.bottom + 6;
        const top = below + height > window.innerHeight - 8 ? Math.max(8, coords.top - height - 6) : below;
        menu.style.top = `${top}px`;
        menu.style.left = `${Math.max(8, Math.min(coords.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    };

    const update = () => {
        if (!active) return;
        items = candidates(active.query);
        index = Math.min(index, Math.max(0, items.length - 1));
        render();
    };

    const onKey = ({ event }: { event: KeyboardEvent }) => {
        if (!menu || !active || isImeComposing(event) || view?.composing) return false;
        if (event.key === "Escape") {
            dismissed = active.from;
            close();
            event.stopPropagation();
            return true;
        }
        if (!items.length) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            index = (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            render();
            return true;
        }
        pick(items[index]!);
        return true;
    };

    return {
        key: "kernMentions",
        runsBefore: ["commentEditorSubmit", "default"],
        keyboardShortcuts: { Escape: onKey, ArrowDown: onKey, ArrowUp: onKey, Enter: onKey, Tab: onKey },
        prosemirrorPlugins: [new Plugin({
            key,
            props: {
                handleDOMEvents: {
                    blur: () => { close(); return false; },
                },
            },
            view(editorView) {
                view = editorView;
                return {
                    update(next) {
                        view = next;
                        const match = next.editable && next.hasFocus() ? findMatch(next.state) : null;
                        if (!match) { dismissed = null; close(); return; }
                        if (dismissed === match.from) return;
                        if (!active) refreshPeople?.();
                        if (active?.query !== match.query) index = 0;
                        active = match;
                        items = candidates(match.query);
                        if (!items.length && match.query) { close(); return; }
                        index = Math.min(index, Math.max(0, items.length - 1));
                        redraw = update;
                        render();
                    },
                    destroy() { close(); view = null; },
                };
            },
        })],
    };
});

const Mention = createInlineContentSpec(
    { type: "mention", propSchema: { userId: { default: "" }, name: { default: "" } }, content: "none" },
    {
        render: (content) => {
            const dom = document.createElement("span");
            dom.className = "kern-mention";
            dom.dataset.mention = content.props.userId;
            dom.textContent = `@${content.props.name}`;
            return { dom };
        },
    },
    [MentionMenu()],
);

const { textColor: _text, backgroundColor: _background, ...styles } = defaultStyleSpecs;

export const commentSchema = BlockNoteSchema.create({
    blockSpecs: { paragraph: createParagraphBlockSpec() },
    inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention },
    styleSpecs: styles,
});
