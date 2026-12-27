// How the assistant proposes changes to a note. It is shown the note as numbered
// blocks and answers with a <note_edits> section; nothing is written to the note
// until the user accepts the proposal.

export type NoteBlock = { id: string; markdown: string };

export type NoteChange =
	| { kind: "replace"; blockId: string; before: string; after: string }
	| { kind: "delete"; blockId: string; before: string }
	/** `blockId` is the block it goes after, or null for the top of the note. */
	| { kind: "insert"; blockId: string | null; after: string };

export type NoteProposal =
	| { status: "writing" }
	| { status: "ready"; changes: NoteChange[] }
	| { status: "unusable" };

const OPEN = "<note_edits>";
const CLOSE = "</note_edits>";

export const NOTE_EDIT_INSTRUCTIONS = [
	"The note is given as numbered blocks. When the user asks you to write, change, or remove something in the note, propose it with one section in exactly this form, after a one-sentence summary:",
	OPEN,
	'<replace block="2">',
	"New Markdown for block 2",
	"</replace>",
	'<insert after="3">',
	"Markdown to add after block 3",
	"</insert>",
	'<delete block="4"/>',
	CLOSE,
	'Use after="0" to add at the top. Change only the blocks that need it, and give each changed block in full. Each block may be changed once.',
	"A list item is a block of its own. Keep a block's Markdown markers, such as # or -, unless changing them is the point.",
	"The user reviews the proposal and decides whether to apply it, so do not say the note has already been changed.",
	"The user does not see the block numbers, so do not mention them outside this section.",
	"If the user only asks a question, answer it without this section.",
].join("\n");

export function numberBlocks(blocks: readonly NoteBlock[]): { block: number; markdown: string }[] {
	return blocks.map(({ markdown }, index) => ({ block: index + 1, markdown }));
}

/** Drops the end of a streamed answer when it could be the start of the edits section. */
function withoutPartialTag(text: string): string {
	for (let length = Math.min(OPEN.length - 1, text.length); length > 0; length -= 1) {
		if (OPEN.startsWith(text.slice(-length))) return text.slice(0, -length);
	}
	return text;
}

function readChanges(section: string, blocks: readonly NoteBlock[]): NoteChange[] | null {
	const changes: NoteChange[] = [];
	const changed = new Set<string>();
	const pattern =
		/<replace block="(\d+)">\n?([\s\S]*?)\n?<\/replace>|<insert after="(\d+)">\n?([\s\S]*?)\n?<\/insert>|<delete block="(\d+)"\s*(?:\/>|><\/delete>)/g;

	for (const [, replaced, replacement, anchor, inserted, deleted] of section.matchAll(pattern)) {
		if (anchor !== undefined) {
			const block = blocks[Number(anchor) - 1];
			if (!block && anchor !== "0") return null;
			if (inserted!.trim()) changes.push({ kind: "insert", blockId: block?.id ?? null, after: inserted!.trim() });
			continue;
		}
		const block = blocks[Number(replaced ?? deleted) - 1];
		if (!block || changed.has(block.id)) return null;
		changed.add(block.id);
		if (deleted !== undefined || !replacement!.trim()) {
			changes.push({ kind: "delete", blockId: block.id, before: block.markdown });
		} else if (replacement!.trim() !== block.markdown) {
			changes.push({ kind: "replace", blockId: block.id, before: block.markdown, after: replacement!.trim() });
		}
	}
	return changes.length > 0 && section.replace(pattern, "").trim() === "" ? changes : null;
}

/** Separates what the assistant says from what it proposes to change. */
export function readAnswer(
	answer: string,
	blocks: readonly NoteBlock[] | null,
	finished: boolean,
): { text: string; proposal: NoteProposal | null } {
	const start = blocks ? answer.indexOf(OPEN) : -1;
	if (!blocks || start === -1) {
		return { text: blocks && !finished ? withoutPartialTag(answer) : answer, proposal: null };
	}
	const end = answer.indexOf(CLOSE, start);
	const text = (answer.slice(0, start) + (end === -1 ? "" : answer.slice(end + CLOSE.length))).trim();
	if (!finished) return { text, proposal: { status: "writing" } };
	const changes = end === -1 ? null : readChanges(answer.slice(start + OPEN.length, end), blocks);
	return { text, proposal: changes ? { status: "ready", changes } : { status: "unusable" } };
}

export type DiffPart = { kind: "same" | "removed" | "added"; text: string };

const MAX_DIFF_CELLS = 1_000_000;

/** Compares two passages word by word, or character by character for Chinese and Japanese. */
export function diffText(before: string, after: string): DiffPart[] {
	const split = (text: string) => text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}_]+|\s+|./gsu) ?? [];
	const a = split(before);
	const b = split(after);
	const parts: DiffPart[] = [];
	const push = (kind: DiffPart["kind"], text: string) => {
		const last = parts.at(-1);
		if (last?.kind === kind) last.text += text;
		else parts.push({ kind, text });
	};
	if (a.length * b.length > MAX_DIFF_CELLS) {
		return [{ kind: "removed", text: before }, { kind: "added", text: after }];
	}

	const width = b.length + 1;
	const common = new Uint32Array((a.length + 1) * width);
	for (let i = a.length - 1; i >= 0; i -= 1) {
		for (let j = b.length - 1; j >= 0; j -= 1) {
			common[i * width + j] =
				a[i] === b[j]
					? common[(i + 1) * width + j + 1]! + 1
					: Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
		}
	}
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			push("same", a[i]!);
			i += 1;
			j += 1;
		} else if (j >= b.length || (i < a.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) {
			push("removed", a[i]!);
			i += 1;
		} else {
			push("added", b[j]!);
			j += 1;
		}
	}
	return parts;
}

/** Whether enough of a passage stays the same for its changes to be readable inside it. */
export function isLightEdit(parts: readonly DiffPart[]): boolean {
	const length = (kind: DiffPart["kind"]) => parts.reduce((total, part) => total + (part.kind === kind ? part.text.length : 0), 0);
	return length("same") >= 0.4 * (length("same") + Math.max(length("removed"), length("added")));
}
