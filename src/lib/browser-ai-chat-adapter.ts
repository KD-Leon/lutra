import OpenAI from "openai";
import type { ChatModelAdapter } from "@assistant-ui/react";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import { buildAiChatMessages, type ThreadMessageLike } from "./ai-chat-prompt";
import { AI_CONTEXT_MAX_CHARACTERS, type AiRequestContext } from "./ai-context";
import type { AiProviderConfig } from "./ai-provider-config";
import { readAnswer, type NoteChange } from "./note-edits";
import { AGENT_TOOLS, executeAgentTool, parseLocalToolCall, type AgentProposal, type AgentStep, toolResultMessage } from "./ai-agent-tools";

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

type AgentMetadata = { agentSteps: AgentStep[]; proposal?: AgentProposal; reviewId?: number };

function stepSummary(name: string, result: unknown): string {
	if (name === "search_notes" && result && typeof result === "object" && "count" in result) return `count:${String(result.count)}`;
	if (name === "read_note" && result && typeof result === "object" && "title" in result) return `title:${String(result.title)}`;
	if (name === "propose_note_edits" && result && typeof result === "object" && "change_count" in result) return `changes:${String(result.change_count)}`;
	return name === "get_current_note" ? "current" : "done";
}

function emit(metadata: AgentMetadata, text: string, status: "running" | "complete") {
	return { content: [{ type: "text" as const, text, status: { type: status } }], metadata: { custom: metadata } };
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
			const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseUrl, dangerouslyAllowBrowser: true, maxRetries: 0, timeout: 120_000 });
			const modelMessages: ChatCompletionMessageParam[] = buildAiChatMessages(messages as readonly ThreadMessageLike[], context, getNoteTitle(), "agent");
			const steps: AgentStep[] = [];
			let proposal: AgentProposal | undefined;
			let reviewId: number | undefined;
			let finalText = "";

			try {
				const understandStep: AgentStep = { id: "understand-request", name: "understand_request", status: "running", summary: "running" };
				steps.push(understandStep);
				yield emit({ agentSteps: [...steps], proposal, reviewId }, "", "running");
				for (let round = 0; round < 8; round += 1) {
					const request: { model: string; messages: ChatCompletionMessageParam[]; stream: false; tools?: ChatCompletionTool[]; tool_choice?: "auto" } = { model: config.model, messages: modelMessages, stream: false };
					if (!config.via) { request.tools = AGENT_TOOLS; request.tool_choice = "auto"; }
					const completion = await client.chat.completions.create(request, { signal: abortSignal });
					const assistant = completion.choices[0]?.message;
					if (!assistant) throw new Error("The AI service returned no message.");
					const nativeCalls = config.via ? [] : (assistant.tool_calls ?? []).filter((call) => call.type === "function");
					const localCall = config.via ? parseLocalToolCall(assistant.content ?? "") : null;
					if (nativeCalls.length === 0 && !localCall) {
						understandStep.status = "complete";
						understandStep.summary = "done";
						finalText = assistant.content ?? "";
						break;
					}
					understandStep.status = "complete";
					understandStep.summary = "done";
					modelMessages.push(assistant);
					const calls = nativeCalls.length > 0
						? nativeCalls.map((call) => ({ id: call.id, name: call.function.name, argsText: call.function.arguments }))
						: [{ id: `local-tool-${round}`, name: localCall!.name, argsText: JSON.stringify(localCall!.args) }];
					if (localCall?.before) finalText = localCall.before;
					for (const call of calls) {
						const step: AgentStep = { id: call.id, name: call.name, status: "running", summary: "running" };
						steps.push(step);
						yield emit({ agentSteps: [...steps], proposal, reviewId }, finalText, "running");
						let args: unknown;
						try { args = JSON.parse(call.argsText); } catch { throw new Error("The AI service returned invalid tool arguments."); }
						try {
							const executed = await executeAgentTool(call.name, args, { requestContext: context, noteTitle: getNoteTitle(), startReview, signal: abortSignal });
							step.status = "complete";
							step.summary = stepSummary(call.name, executed.result);
							proposal = executed.proposal ?? proposal;
							reviewId = executed.reviewId ?? reviewId;
							modelMessages.push(toolResultMessage(call.id, executed.result));
						} catch (error) {
							step.status = "error";
							step.summary = "error";
							modelMessages.push(toolResultMessage(call.id, { error: error instanceof Error ? error.message : "Tool failed" }));
						}
						yield emit({ agentSteps: [...steps], proposal, reviewId }, finalText, "running");
					}
					if (round === 7 && !finalText) finalText = "The agent reached its tool-call limit before completing the request.";
				}
				const answer = readAnswer(finalText, context.blocks, true);
				const composeStep: AgentStep = { id: "compose-answer", name: "compose_answer", status: "complete", summary: "done" };
				steps.push(composeStep);
				if (!proposal && answer.proposal?.status === "ready") { proposal = answer.proposal; reviewId = startReview(answer.proposal.changes); }
				yield { ...emit({ agentSteps: steps, proposal, reviewId }, answer.text, "complete"), status: { type: "complete", reason: "stop" } };
			} catch (error) {
				if (abortSignal.aborted) return;
				throw new Error(formatError(classifyAiRequestError(error)));
			}
		},
	};
}
