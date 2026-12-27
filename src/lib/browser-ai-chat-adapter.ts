import type { ChatModelAdapter, ChatModelRunResult } from "@assistant-ui/react";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { buildAiChatMessages, type ThreadMessageLike } from "./ai-chat-prompt";
import { AI_CONTEXT_MAX_CHARACTERS, type AiRequestContext } from "./ai-context";
import type { AiProviderConfig } from "./ai-provider-config";
import { readAnswer, type NoteChange, type NoteProposal } from "./note-edits";
import { AGENT_TOOLS, executeAgentTool, parseLocalToolCall, type AgentStep, toolResultMessage } from "./ai-agent-tools";

export type AiRequestErrorCode = "authentication" | "rate_limit" | "endpoint" | "request" | "timeout" | "connection" | "unavailable" | "unknown" | "note_too_long";

export function classifyAiRequestError(error: unknown): AiRequestErrorCode {
	if (error && typeof error === "object" && "status" in error) {
		const status = Number((error as { status?: unknown }).status);
		if (status === 401 || status === 403) return "authentication";
		if (status === 404) return "endpoint";
		if (status === 408) return "timeout";
		if (status === 429) return "rate_limit";
		if (status === 400 || status === 422) return "request";
		if (status >= 500) return "unavailable";
	}
	if (error instanceof Error) {
		const errorName = error.constructor.name || error.name;
		if (errorName === "APIConnectionError" || errorName === "APIConnectionTimeoutError") return errorName === "APIConnectionTimeoutError" ? "timeout" : "connection";
		if (error instanceof TypeError) return "connection";
	}
	return "unknown";
}

type AgentMetadata = { agentSteps: AgentStep[]; proposal?: NoteProposal; reviewId?: number };
type AssistantPart =
	| { type: "text"; text: string; status?: { type: "running" | "complete" } }
	| { type: "reasoning"; text: string; status?: { type: "running" | "complete" } };

function stepSummary(name: string, result: unknown): string {
	if (name === "search_notes" && result && typeof result === "object" && "count" in result) return `count:${String(result.count)}`;
	if (name === "read_note" && result && typeof result === "object" && "title" in result) return `title:${String(result.title)}`;
	if (name === "propose_note_edits" && result && typeof result === "object" && "change_count" in result) return `changes:${String(result.change_count)}`;
	return name === "get_current_note" ? "current" : "done";
}

function stepDetail(name: string, args: unknown): string | undefined {
	if (!args || typeof args !== "object") return undefined;
	const input = args as Record<string, unknown>;
	if (name === "search_notes" && typeof input.query === "string" && input.query.trim()) return input.query.trim().slice(0, 40);
	if (name === "read_note" && typeof input.id === "string" && input.id.trim()) return input.id.trim().slice(0, 32);
	return undefined;
}

export function visibleAssistantText(raw: string, streaming: boolean): string {
	let cut = raw.length;
	const tagMatch = raw.match(/<(?:lutra_tool_call|note_edits)/u);
	if (tagMatch && tagMatch.index !== undefined) cut = tagMatch.index;
	if (streaming && cut === raw.length) {
		for (const full of ["<lutra_tool_call", "<note_edits"]) {
			for (let len = Math.min(full.length - 1, raw.length); len >= 2; len -= 1) {
				if (raw.endsWith(full.slice(0, len))) { cut = raw.length - len; break; }
			}
			if (cut < raw.length) break;
		}
	}
	return raw.slice(0, cut).trimEnd();
}

function safeJson(text: string): unknown {
	try { return JSON.parse(text); } catch { return null; }
}

type ToolCallSpec = { id: string; name: string; argsText: string };

type ChatDelta = { reasoning?: string; text?: string; toolCalls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> };

function normalizeDelta(raw: Record<string, unknown> | undefined): ChatDelta | null {
	if (!raw) return null;
	const reasoning = (typeof raw.reasoning_content === "string" ? raw.reasoning_content : "") ||
		(typeof raw.reasoning === "string" ? raw.reasoning : "") || undefined;
	const text = typeof raw.content === "string" ? raw.content : undefined;
	const toolCalls = Array.isArray(raw.tool_calls)
		? raw.tool_calls as Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>
		: undefined;
	return { reasoning, text, toolCalls };
}

/** Calls /chat/completions directly so both SSE streams and plain JSON fallbacks are read reliably. */
async function* streamChatCompletion(
	baseUrl: string,
	apiKey: string,
	body: Record<string, unknown>,
	signal: AbortSignal,
): AsyncGenerator<ChatDelta> {
	const response = await fetch(`${baseUrl}/chat/completions`, {
		method: "POST",
		headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
		body: JSON.stringify(body),
		signal,
	});
	if (!response.ok) {
		const error = new Error(`Request failed with status ${response.status}`);
		(error as Error & { status: number }).status = response.status;
		throw error;
	}
	const contentType = response.headers.get("content-type") ?? "";
	if (contentType.includes("text/event-stream") && response.body) {
		const reader = response.body.getReader();
		const decoder = new TextDecoder();
		let buffer = "";
		let sawData = false;
		const parseDataLines = function* (block: string): Generator<ChatDelta> {
			for (const line of block.split(/\r?\n/)) {
				if (!line.startsWith("data:")) continue;
				const payload = line.slice(5).trim();
				if (!payload) continue;
				if (payload === "[DONE]") return;
				try {
					const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: Record<string, unknown> }>; error?: unknown };
					const delta = normalizeDelta(parsed.choices?.[0]?.delta);
					if (delta) { sawData = true; yield delta; }
				} catch {
					// Ignore non-JSON keep-alive lines.
				}
			}
		};
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const blocks = buffer.split(/\r?\n\r?\n/);
				buffer = blocks.pop() ?? "";
				for (const block of blocks) {
					for (const delta of parseDataLines(block)) yield delta;
				}
			}
			buffer += decoder.decode();
			for (const delta of parseDataLines(buffer)) yield delta;
		} finally {
			reader.releaseLock();
		}
		if (sawData) return;
	}

	const text = contentType.includes("application/json") ? await response.text() : "";
	const parsed = text ? JSON.parse(text) as { choices?: Array<{ message?: Record<string, unknown> }> } : null;
	const msg = parsed?.choices?.[0]?.message;
	if (!msg) throw new Error("The AI service returned a non-completion response.");
	const reasoning = (typeof msg.reasoning_content === "string" ? msg.reasoning_content : "") ||
		(typeof msg.reasoning === "string" ? msg.reasoning : "") || undefined;
	const content = typeof msg.content === "string" ? msg.content : undefined;
	const toolCalls = Array.isArray(msg.tool_calls)
		? msg.tool_calls as Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>
		: undefined;
	yield { reasoning, text: content, toolCalls };
}

function joinBlocks(...blocks: string[]): string {
	return blocks.map((b) => b.trim()).filter(Boolean).join("\n\n");
}

export function createBrowserAiChatAdapter({ getConfig, getContext, getNoteTitle, startReview, formatError }: {
	getConfig: () => AiProviderConfig;
	getContext: () => AiRequestContext;
	getNoteTitle: () => string | undefined;
	startReview: (changes: readonly NoteChange[]) => number | undefined;
	formatError: (code: AiRequestErrorCode) => string;
}): ChatModelAdapter {
	return {
		async *run({ messages, abortSignal }) {
			const config = getConfig();
			const context = getContext();
			const noteLength = (context.blocks ?? []).reduce((total, block) => total + block.markdown.length, 0);
			if (noteLength > AI_CONTEXT_MAX_CHARACTERS) throw new Error(formatError("note_too_long"));
			const modelMessages: ChatCompletionMessageParam[] = buildAiChatMessages(messages as readonly ThreadMessageLike[], context, getNoteTitle(), "agent");
			const steps: AgentStep[] = [];
			let proposal: NoteProposal | undefined;
			let reviewId: number | undefined;
			let baseReasoning = "";
			let baseText = "";

			const emit = (roundReasoning: string, roundText: string, streamingText: boolean, reasoningDone: boolean, complete = false): ChatModelRunResult => {
				const allReasoning = joinBlocks(baseReasoning, roundReasoning);
				const allText = joinBlocks(baseText, visibleAssistantText(roundText, streamingText));
				const parts: AssistantPart[] = [];
				if (allReasoning) parts.push({ type: "reasoning", text: allReasoning, status: reasoningDone ? { type: "complete" } : { type: "running" } });
				if (allText) parts.push({ type: "text", text: allText, status: streamingText ? { type: "running" } : { type: "complete" } });
				return {
					content: parts,
					metadata: { custom: { agentSteps: steps.map((s) => ({ ...s })), proposal, reviewId } satisfies AgentMetadata },
					...(complete ? { status: { type: "complete", reason: "stop" as const } } : {}),
				};
			};

			try {
				const planStep: AgentStep = { id: "plan-request", name: "understand_request", status: "running", summary: "running" };
				steps.push(planStep);
				yield emit("", "", true, false);

				for (let round = 0; round < 8; round += 1) {
					if (abortSignal.aborted) return;
					const toolsEnabled = !config.via;
					let roundText = "";
					let roundReasoning = "";
					let lastVisible = "";
					const callMap = new Map<number, ToolCallSpec>();
					const requestBody: Record<string, unknown> = { model: config.model, messages: modelMessages, stream: true };
					if (toolsEnabled) { requestBody.tools = AGENT_TOOLS; requestBody.tool_choice = "auto"; }
					const timeoutSignal = AbortSignal.any([abortSignal, AbortSignal.timeout(120_000)]);
					for await (const delta of streamChatCompletion(config.baseUrl, config.apiKey, requestBody, timeoutSignal)) {
						if (abortSignal.aborted) return;
						if (delta.reasoning) roundReasoning += delta.reasoning;
						if (delta.text) roundText += delta.text;
						if (delta.toolCalls) {
							for (const tc of delta.toolCalls) {
								const idx = tc.index ?? 0;
								const entry = callMap.get(idx) ?? { id: tc.id || `call_${round}_${idx}`, name: "", argsText: "" };
								if (tc.id) entry.id = tc.id;
								if (tc.function?.name) entry.name += tc.function.name;
								if (tc.function?.arguments) entry.argsText += tc.function.arguments;
								callMap.set(idx, entry);
							}
						}
						const visible = visibleAssistantText(roundText, true);
						if (visible !== lastVisible || delta.reasoning) {
							lastVisible = visible;
							yield emit(roundReasoning, roundText, true, false);
						}
					}

					const nativeCalls = toolsEnabled ? Array.from(callMap.values()).filter((c) => c.name) : [];
					const localCall = config.via ? parseLocalToolCall(roundText) : null;

					if (nativeCalls.length > 0 || localCall) {
						planStep.status = "complete";
						planStep.summary = "done";
						baseReasoning = joinBlocks(baseReasoning, roundReasoning);
						const leadIn = localCall ? localCall.before : visibleAssistantText(roundText, false);
						baseText = joinBlocks(baseText, leadIn);
						if (localCall) modelMessages.push({ role: "assistant", content: roundText });

						const calls: ToolCallSpec[] = localCall
							? [{ id: `local-${round}`, name: localCall.name, argsText: JSON.stringify(localCall.args) }]
							: nativeCalls;
						const resultsBefore = modelMessages.length;
						for (const call of calls) {
							const args = safeJson(call.argsText);
							const step: AgentStep = { id: call.id, name: call.name, status: "running", summary: "running", detail: stepDetail(call.name, args) };
							steps.push(step);
							yield emit("", "", true, true);
							let toolPayload: unknown;
							try {
								if (args === null && call.argsText.trim()) throw new Error("The AI service returned invalid tool arguments.");
								const executed = await executeAgentTool(call.name, args, { requestContext: context, noteTitle: getNoteTitle(), startReview, signal: abortSignal });
								step.status = "complete";
								step.summary = stepSummary(call.name, executed.result);
								proposal = executed.proposal ?? proposal;
								reviewId = executed.reviewId ?? reviewId;
								toolPayload = executed.result;
							} catch (error) {
								step.status = "error";
								step.summary = "error";
								toolPayload = { error: error instanceof Error ? error.message : "Tool failed" };
							}
							if (localCall) modelMessages.push({ role: "user", content: `Tool result for ${call.name}:\n${JSON.stringify(toolPayload)}` });
							else modelMessages.push(toolResultMessage(call.id, toolPayload));
							yield emit("", "", true, true);
						}

						if (!localCall) {
							modelMessages.splice(resultsBefore, 0, {
								role: "assistant",
								content: leadIn || null,
								tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.argsText } })),
							});
						}
						steps.push({ id: `compose-${round}`, name: "compose_answer", status: "running", summary: "running" });
						yield emit("", "", true, true);
						continue;
					}

					planStep.status = "complete";
					planStep.summary = "done";
					for (const step of steps) {
						if (step.name === "compose_answer" && step.status === "running") {
							step.status = "complete";
							step.summary = "done";
						}
					}
					const answer = readAnswer(roundText, context.blocks, true);
					baseReasoning = joinBlocks(baseReasoning, roundReasoning);
					baseText = joinBlocks(baseText, answer.text);
					if (answer.proposal?.status === "ready" && !proposal) {
						proposal = answer.proposal;
						reviewId = startReview(answer.proposal.changes);
					} else if (answer.proposal?.status === "unusable") {
						proposal = answer.proposal;
					}
					yield emit("", "", false, true, true);
					return;
				}

				for (const step of steps) {
					if (step.status === "running") { step.status = "complete"; step.summary = "done"; }
				}
				const limitText = baseText || "The agent reached its tool-call limit before completing the request.";
				yield emit("", limitText, false, true, true);
				return;
			} catch (error) {
				if (abortSignal.aborted) return;
				throw new Error(formatError(classifyAiRequestError(error)));
			}
		},
	};
}
