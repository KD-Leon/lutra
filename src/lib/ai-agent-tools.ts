import type { ChatCompletionTool, ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { apiUrl } from "./cloud-config";
import type { AiRequestContext } from "./ai-context";
import type { NoteBlock, NoteChange } from "./note-edits";
import { noteContentToMarkdown } from "./note-export";

export type AgentStep = {
	id: string;
	name: string;
	status: "running" | "complete" | "error";
	summary: string;
	detail?: string;
};

export type AgentProposal = {
	status: "ready";
	changes: NoteChange[];
};

export type AgentToolContext = {
	requestContext: AiRequestContext;
	noteTitle?: string;
	startReview: (changes: readonly NoteChange[]) => number | undefined;
	signal: AbortSignal;
};

export const AGENT_TOOL_PROTOCOL = [
	"You are an action-capable assistant inside Lutra.",
	"Use the available Lutra tools when the request needs note search, note reading, or a note change.",
	"For a local Bridge connection, request one tool by outputting only this exact form, with valid JSON arguments:",
	'<lutra_tool_call name="search_notes">{"query":"distinctive words","limit":5}</lutra_tool_call>',
	"Wait for the tool result before continuing. Never invent a tool result.",
	"Use propose_note_edits for changes to the current note. It creates a proposal for the user and never writes by itself.",
	"Do not claim that a note changed until the user accepts the proposal.",
].join("\n");

export const AGENT_TOOLS: ChatCompletionTool[] = [
	{
		type: "function",
		function: {
			name: "search_notes",
			description: "Search the user's Lutra notes by words in their title or body.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "A few distinctive words to search for." },
					limit: { type: "integer", minimum: 1, maximum: 10, description: "Maximum number of notes to return." },
				},
				required: ["query"],
				additionalProperties: false,
			},
		},
	},
	{
		type: "function",
		function: {
			name: "read_note",
			description: "Read one Lutra note by id after finding it with search_notes.",
			parameters: {
				type: "object",
				properties: { id: { type: "string", description: "The note id returned by search_notes." } },
				required: ["id"],
				additionalProperties: false,
			},
		},
	},
	{
		type: "function",
		function: {
			name: "get_current_note",
			description: "Read the current note already open in the editor.",
			parameters: { type: "object", properties: {}, additionalProperties: false },
		},
	},
	{
		type: "function",
		function: {
			name: "propose_note_edits",
			description: "Propose changes to the current note. The user must accept them before anything is written.",
			parameters: {
				type: "object",
				properties: {
					changes: {
						type: "array",
						minItems: 1,
						items: {
							type: "object",
							properties: {
								kind: { type: "string", enum: ["replace", "insert", "delete"] },
								block: { type: "integer", minimum: 1, description: "Current note block number for replace or delete." },
								after: { type: "integer", minimum: 0, description: "Current note block number after which to insert. Use 0 for the top." },
								content: { type: "string", description: "Complete Markdown for the replacement or inserted block." },
							},
							required: ["kind"],
							additionalProperties: false,
						},
					},
				},
				required: ["changes"],
				additionalProperties: false,
			},
		},
	},
];

const TOOL_NAMES = new Set(AGENT_TOOLS.map((tool) => tool.type === "function" ? tool.function.name : ""));

function objectValue(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function stringValue(value: unknown): string {
	return typeof value === "string" ? value.trim() : "";
}

function integerValue(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function currentNoteResult(context: AgentToolContext) {
	return {
		title: context.noteTitle?.trim() || "",
		blocks: context.requestContext.blocks?.map((block, index) => ({ block: index + 1, markdown: block.markdown })) ?? [],
		selection: context.requestContext.selectionText ?? "",
	};
}

async function fetchJson(path: string, signal: AbortSignal): Promise<unknown> {
	const response = await fetch(apiUrl(path), { credentials: "include", signal });
		if (!response.ok) throw new Error(`Lutra returned ${response.status}`);
	return response.json();
}

function noteSummary(note: Record<string, unknown>) {
	return {
		id: stringValue(note.id),
		title: stringValue(note.title),
		preview: stringValue(note.preview),
		updated_at: note.updated_at,
	};
}

function parseChanges(value: unknown, blocks: readonly NoteBlock[]): NoteChange[] {
	const input = objectValue(value);
	const changes = input?.changes;
	if (!Array.isArray(changes) || changes.length === 0 || changes.length > 30) throw new Error("The edit proposal has an invalid change list.");
	const changed = new Set<string>();
	return changes.map((raw) => {
		const item = objectValue(raw);
		const kind = stringValue(item?.kind);
		const blockNumber = integerValue(item?.block);
		const afterNumber = integerValue(item?.after);
		const content = stringValue(item?.content);
		if (kind === "insert") {
			if (afterNumber === null || afterNumber < 0 || afterNumber > blocks.length || !content) throw new Error("The insert proposal is invalid.");
			return { kind: "insert", blockId: afterNumber === 0 ? null : blocks[afterNumber - 1]!.id, after: content };
		}
		if (blockNumber === null || blockNumber < 1 || blockNumber > blocks.length) throw new Error("The note block in the proposal is invalid.");
		const block = blocks[blockNumber - 1]!;
		if (changed.has(block.id)) throw new Error("A note block was proposed more than once.");
		changed.add(block.id);
		if (kind === "delete") return { kind: "delete", blockId: block.id, before: block.markdown };
		if (kind === "replace" && content) return { kind: "replace", blockId: block.id, before: block.markdown, after: content };
		throw new Error("The note change kind is invalid.");
	});
}

export async function executeAgentTool(name: string, args: unknown, context: AgentToolContext): Promise<{ result: unknown; proposal?: AgentProposal; reviewId?: number }> {
	if (!TOOL_NAMES.has(name)) throw new Error(`Unknown Lutra tool: ${name}`);
	const input = objectValue(args) ?? {};
	if (name === "get_current_note") return { result: currentNoteResult(context) };
	if (name === "search_notes") {
		const query = stringValue(input.query).slice(0, 200);
		if (!query) throw new Error("Search needs a query.");
		const limit = Math.min(Math.max(integerValue(input.limit) ?? 5, 1), 10);
		const rows = await fetchJson(`/api/search?${new URLSearchParams({ q: query, limit: String(limit) })}`, context.signal);
		const notes = Array.isArray(rows) ? rows.slice(0, limit).map((row) => noteSummary(objectValue(row) ?? {})) : [];
		return { result: { query, notes, count: notes.length } };
	}
	if (name === "read_note") {
		const id = stringValue(input.id);
		if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("The note id is invalid.");
		const note = objectValue(await fetchJson(`/api/notes/${encodeURIComponent(id)}`, context.signal));
		if (!note) throw new Error("The note was not found.");
		const content = noteContentToMarkdown(stringValue(note.content));
		return { result: { id, title: stringValue(note.title), content: content.slice(0, 50_000), truncated: content.length > 50_000 } };
	}
	const changes = parseChanges(input, context.requestContext.blocks ?? []);
	const reviewId = context.startReview(changes);
	return {
		result: { status: "pending_confirmation", change_count: changes.length, message: "The proposal is shown in Lutra. Nothing has been written. Wait for the user to accept it." },
		proposal: { status: "ready", changes },
		reviewId,
	};
}

export function parseLocalToolCall(text: string): { name: string; args: unknown; before: string; after: string } | null {
	const match = text.match(/<lutra_tool_call\s+name="([a-z_]+)">([\s\S]*?)<\/lutra_tool_call>/);
	if (!match || !TOOL_NAMES.has(match[1]!)) return null;
	let args: unknown;
	try { args = JSON.parse(match[2]!); } catch { throw new Error("The model returned invalid tool arguments."); }
	return { name: match[1]!, args, before: text.slice(0, match.index).trim(), after: text.slice((match.index ?? 0) + match[0].length).trim() };
}

export function toolResultMessage(toolCallId: string, result: unknown): ChatCompletionMessageParam {
	return { role: "tool", tool_call_id: toolCallId, content: JSON.stringify(result) };
}
