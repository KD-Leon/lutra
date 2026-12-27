import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type Dispatch,
	type ReactNode,
	type RefObject,
	type SetStateAction,
} from "react";
import {
	ActionBarPrimitive,
	AssistantRuntimeProvider,
	ComposerPrimitive,
	ErrorPrimitive,
	MessagePartPrimitive,
	MessagePrimitive,
	ThreadPrimitive,
	useAuiState,
	useLocalRuntime,
	type ChatModelAdapter,
} from "@assistant-ui/react";
import { MarkdownTextPrimitive } from "@assistant-ui/react-markdown";
import {
	AlertCircle,
	Brain,
	Check,
	ChevronDown,
	Copy,
	FileText,
	FolderSearch,
	Loader2,
	MessageSquareText,
	Plus,
	RefreshCw,
	Search,
	Send,
	Settings2,
	Sparkles,
	SquarePen,
	Square,
	TextSelect,
	X,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand";
import { AiProviderDialog, CopyLine } from "@/components/ai-provider-dialog";
import { NoteProposalCard } from "@/components/note-proposal-card";
import { Select } from "@/components/select";
import type { NoteReviewHandle } from "@/components/note-review";
import { Otter } from "@/components/otter";
import { useT } from "@/i18n";
import {
	AI_CONTEXT_MAX_CHARACTERS,
	type AiContextAttachment,
	type EditorAiContext,
} from "@/lib/ai-context";
import {
	createBrowserAiChatAdapter,
	type AiRequestErrorCode,
} from "@/lib/browser-ai-chat-adapter";
import {
	loadAiProviderConfig,
	saveAiProviderConfig,
	type AiProviderConfig,
	type AiProviderConfigResult,
} from "@/lib/ai-provider-config";
import { BRIDGE_ADDRESS, connectLocal, pickAgent, type LocalAgent, type LocalConnection } from "@/lib/local-ai";
import type { NoteProposal } from "@/lib/note-edits";
import type { AgentStep } from "@/lib/ai-agent-tools";

const iconButtonClass = "kern-ai-icon-button";

const NEW_CHAT_CONTEXT: AiContextAttachment = { includeDocument: true, selectionText: null };

const ReviewContext = createContext<NoteReviewHandle | undefined>(undefined);

function AssistantMarkdown() {
	return (
		<MarkdownTextPrimitive
			className="kern-ai-markdown"
			components={{
				a: ({ node: _node, ...props }) => (
					<a {...props} target="_blank" rel="noreferrer noopener" />
				),
				// Loading an address the model wrote could carry note text to another site.
				img: ({ alt }) => <span>{alt}</span>,
			}}
		/>
	);
}

function StreamingTextPart() {
	const running = useAuiState((state) => state.part.status?.type === "running");
	return (
		<div className={running ? "kern-ai-streaming" : undefined}>
			<AssistantMarkdown />
		</div>
	);
}

function ThinkingBlock() {
	const t = useT();
	const part = useAuiState((state) => state.part);
	const text = part.type === "reasoning" ? part.text : "";
	const streaming = part.status?.type === "running";
	const [manualOpen, setManualOpen] = useState<boolean | null>(null);
	const open = manualOpen ?? streaming;
	const startRef = useRef<number | null>(streaming ? Date.now() : null);
	const [elapsed, setElapsed] = useState<number | null>(null);

	useEffect(() => {
		if (streaming) {
			if (startRef.current === null) startRef.current = Date.now();
			const timer = window.setInterval(() => {
				if (startRef.current !== null) setElapsed((Date.now() - startRef.current) / 1000);
			}, 1000);
			setElapsed((Date.now() - startRef.current) / 1000);
			return () => window.clearInterval(timer);
		}
		if (startRef.current !== null) setElapsed((Date.now() - startRef.current) / 1000);
	}, [streaming]);

	return (
		<div className={`kern-ai-thinking ${streaming ? "kern-ai-thinking--running" : ""}`}>
			<button
				type="button"
				className="kern-ai-thinking-toggle"
				aria-expanded={open}
				onClick={() => setManualOpen(!open)}
			>
				{streaming ? <Loader2 size={13} className="animate-spin" /> : <Brain size={13} />}
				<span className="kern-ai-thinking-label">
					{streaming ? t("ai.thinking.running") : elapsed !== null && elapsed >= 1 ? t("ai.thinking.doneIn", { seconds: Math.max(1, Math.round(elapsed)) }) : t("ai.thinking.done")}
				</span>
				<ChevronDown size={13} className={`kern-ai-thinking-chevron ${open ? "kern-ai-thinking-chevron--open" : ""}`} />
			</button>
			{open && (
				<div className="kern-ai-thinking-body">
					<div className="kern-ai-thinking-text">{text}</div>
				</div>
			)}
		</div>
	);
}

function UserText() {
	return <MessagePartPrimitive.Text />;
}

function UserMessage() {
	const t = useT();
	return (
		<MessagePrimitive.Root className="kern-ai-user-message flex justify-end">
			<div
				aria-label={t("ai.message.you")}
				className="kern-ai-user-bubble max-w-[88%] whitespace-pre-wrap break-words"
			>
				<MessagePrimitive.Parts components={{ Text: UserText }} />
			</div>
		</MessagePrimitive.Root>
	);
}

function CopyAnswerButton() {
	const t = useT();
	const copied = useAuiState((state) => state.message.isCopied);
	return (
		<ActionBarPrimitive.Copy className={iconButtonClass} title={copied ? t("ai.message.copied") : t("ai.message.copy")}>
			{copied ? <Check size={14} /> : <Copy size={14} />}
			<span className="sr-only">{copied ? t("ai.message.copied") : t("ai.message.copy")}</span>
		</ActionBarPrimitive.Copy>
	);
}

function RetryAnswerButton() {
	const t = useT();
	return (
		<ActionBarPrimitive.Reload className={iconButtonClass} title={t("ai.message.retry")}>
			<RefreshCw size={14} />
			<span className="sr-only">{t("ai.message.retry")}</span>
		</ActionBarPrimitive.Reload>
	);
}

function AssistantMessage() {
	const t = useT();
	const status = useAuiState((state) => state.message.status);
	const stopped = status?.type === "incomplete" && status.reason === "cancelled";
	const proposal = useAuiState((state) => state.message.metadata.custom.proposal as NoteProposal | null | undefined);
	const reviewId = useAuiState((state) => state.message.metadata.custom.reviewId as number | undefined);
	const review = useContext(ReviewContext);
	return (
		<MessagePrimitive.Root className="kern-ai-assistant-message min-w-0 space-y-2">
			<div className="kern-ai-message-label">
				<span className="kern-ai-avatar"><Sparkles size={11} /></span>
				<span>{t("ai.message.assistant")}</span>
			</div>
			<AgentSteps />
			<div className="kern-ai-assistant-content min-w-0">
				<MessagePrimitive.Parts components={{ Text: StreamingTextPart, Reasoning: ThinkingBlock }} />
				{proposal && !(stopped && proposal.status === "writing") && (
					<NoteProposalCard proposal={proposal} review={review} reviewId={reviewId} />
				)}
			</div>
			<MessagePrimitive.Error>
				<div role="alert" className="kern-ai-error flex items-start gap-2 text-xs leading-relaxed text-[var(--color-danger)]">
					<AlertCircle size={14} className="mt-0.5 shrink-0" />
					<ErrorPrimitive.Message className="min-w-0 break-words" />
				</div>
			</MessagePrimitive.Error>
			{stopped && <p className="text-xs text-[var(--color-ink-muted)]">{t("ai.message.stopped")}</p>}
			<ActionBarPrimitive.Root className="kern-ai-message-actions flex items-center gap-0.5">
				<CopyAnswerButton />
				<MessagePrimitive.If last>
					<RetryAnswerButton />
				</MessagePrimitive.If>
			</ActionBarPrimitive.Root>
		</MessagePrimitive.Root>
	);
}

function AgentSteps() {
	const t = useT();
	const steps = useAuiState((state) => state.message.metadata.custom.agentSteps as AgentStep[] | undefined);
	const messageRunning = useAuiState((state) => state.message.status?.type === "running");
	if (!steps?.length) return null;
	const labels: Record<string, string> = {
		understand_request: t("ai.agent.tools.understand_request"),
		search_notes: t("ai.agent.tools.search_notes"),
		read_note: t("ai.agent.tools.read_note"),
		get_current_note: t("ai.agent.tools.get_current_note"),
		propose_note_edits: t("ai.agent.tools.propose_note_edits"),
		compose_answer: t("ai.agent.tools.compose_answer"),
	};
	return (
		<ol className="kern-ai-agent-trace" aria-label={t("ai.agent.traceLabel")}>
			{steps.map((step) => {
				const detail = step.detail ?? (step.name === "read_note" ? step.summary.startsWith("title:") ? step.summary.slice(6) : "" : "");
				const summaryBadge = step.name === "search_notes" && step.summary.startsWith("count:")
					? `${step.summary.slice(6)} ${t("ai.agent.notes")}`
					: step.name === "propose_note_edits" && step.summary.startsWith("changes:")
						? `${step.summary.slice(8)} ${t("ai.agent.changes")}`
						: "";
				const runningLabel = step.name === "search_notes"
					? t("ai.agent.status.searching")
					: step.name === "read_note"
						? t("ai.agent.status.reading")
						: step.name === "propose_note_edits"
							? t("ai.agent.status.proposing")
							: step.name === "compose_answer"
								? t("ai.agent.status.writing")
								: t("ai.agent.status.understanding");
				return (
				<li key={step.id} className={`kern-ai-agent-step kern-ai-agent-step--${step.status}`}>
					<span className="kern-ai-agent-step-mark">
						{step.status === "running" ? <span className="kern-ai-step-pulse" aria-hidden="true" /> : step.status === "error" ? <AlertCircle size={12} /> : <Check size={12} />}
					</span>
					<span className="kern-ai-agent-step-copy">
						<strong className={step.status === "running" ? "kern-ai-shimmer" : undefined}>
							{step.status === "running" ? runningLabel : labels[step.name] ?? step.name}
						</strong>
						<small>{step.status === "running" ? t("ai.agent.running") : step.status === "error" ? t("ai.agent.failed") : t("ai.agent.done")}</small>
					</span>
					{detail && step.status === "running" && <span className="kern-ai-agent-detail truncate">{detail}</span>}
					{summaryBadge && <span className="kern-ai-agent-result">{summaryBadge}</span>}
					{step.name === "read_note" && step.status === "complete" && detail && <span className="kern-ai-agent-result truncate">{detail}</span>}
				</li>
			);})}
			{messageRunning && steps.every((s) => s.status !== "running") && (
				<li className="kern-ai-agent-step kern-ai-agent-step--running kern-ai-agent-step--pending">
					<span className="kern-ai-agent-step-mark">
						<span className="kern-ai-step-pulse" aria-hidden="true" />
					</span>
					<span className="kern-ai-agent-step-copy">
						<strong className="kern-ai-shimmer">{t("ai.thinking.running")}</strong>
						<small>{t("ai.agent.running")}</small>
					</span>
				</li>
			)}
		</ol>
	);
}

function ContextChip({
	icon,
	label,
	count,
	removeLabel,
	disabled,
	onRemove,
}: {
	icon: ReactNode;
	label: string;
	count?: number;
	removeLabel: string;
	disabled: boolean;
	onRemove: () => void;
}) {
	const t = useT();
	return (
		<span className="kern-ai-context-chip inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--color-ink)]">
			<span className="shrink-0 text-[var(--color-ink-muted)]">{icon}</span>
			<span className="truncate font-medium">{label}</span>
			{count !== undefined && <span className="shrink-0 text-[var(--color-ink-muted)]">{t("ai.context.characters", { count })}</span>}
			<button
				type="button"
				disabled={disabled}
				onClick={onRemove}
				aria-label={removeLabel}
				className="kern-ai-context-remove flex h-5 w-5 shrink-0 items-center justify-center"
			>
				<X size={11} />
			</button>
		</span>
	);
}

function ContextBar({
	context,
	setContext,
	editorContext,
	disabled,
}: {
	context: AiContextAttachment;
	setContext: Dispatch<SetStateAction<AiContextAttachment>>;
	editorContext: RefObject<EditorAiContext | null>;
	disabled: boolean;
}) {
	const t = useT();

	const attachSelection = () => {
		const text = editorContext.current?.readSelectionText().trim() ?? "";
		if (!text) {
			toast.error(t("ai.context.selectionEmpty"));
			return;
		}
		if (text.length > AI_CONTEXT_MAX_CHARACTERS) {
			toast.error(t("ai.context.selectionTooLong", { limit: AI_CONTEXT_MAX_CHARACTERS }));
			return;
		}
		setContext((current) => ({ ...current, selectionText: text }));
	};

	return (
			<div className="kern-ai-context-bar flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
				{context.includeDocument ? (
					<ContextChip
						icon={<FileText size={12} />}
						label={t("ai.context.document")}
						removeLabel={t("ai.context.remove", { name: t("ai.context.document") })}
						disabled={disabled}
						onRemove={() => setContext((current) => ({ ...current, includeDocument: false }))}
					/>
				) : (
					<button
						type="button"
						disabled={disabled}
						onClick={() => setContext((current) => ({ ...current, includeDocument: true }))}
						className="kern-ai-context-add inline-flex items-center gap-1 text-xs text-[var(--color-ink-muted)] disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Plus size={12} />
						{t("ai.context.document")}
					</button>
				)}
				{context.selectionText ? (
					<ContextChip
						icon={<TextSelect size={12} />}
						label={t("ai.context.selection")}
						count={context.selectionText.length}
						removeLabel={t("ai.context.remove", { name: t("ai.context.selection") })}
						disabled={disabled}
						onRemove={() => setContext((current) => ({ ...current, selectionText: null }))}
					/>
				) : (
					<button
						type="button"
						disabled={disabled}
						onClick={attachSelection}
							className="kern-ai-context-add inline-flex items-center gap-1 text-xs text-[var(--color-ink-muted)] disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Plus size={12} />
						{t("ai.context.selection")}
					</button>
				)}
		</div>
	);
}

function AssistantHeader({
	model,
	running = false,
	hasMessages = false,
	onNewChat,
	onOpenSettings,
	onClose,
}: {
	model?: string;
	running?: boolean;
	hasMessages?: boolean;
	onNewChat?: () => void;
	onOpenSettings?: () => void;
	onClose: () => void;
}) {
	const t = useT();
	return (
		<header className="kern-ai-header flex shrink-0 items-center gap-2.5 py-3 pl-4 pr-2.5">
			<BrandMark size={24} />
			<div className="min-w-0">
				<div className="flex items-center gap-2">
					<h2 className="text-[14px] font-semibold tracking-tight text-[var(--color-ink)]">{t("common.appName")}</h2>
					{running && <Loader2 size={11} className="animate-spin text-[var(--color-accent)]" aria-label={t("ai.status.generating")} />}
				</div>
				<p className="truncate text-[11px] text-[var(--color-ink-muted)]" title={model}>
					{running ? t("ai.status.generating") : (model || t("ai.empty.descriptionShort"))}
				</p>
			</div>
			<div className="ml-auto flex shrink-0 items-center gap-0.5">
				{onNewChat && (
					<button
						type="button"
						onClick={onNewChat}
						disabled={!hasMessages && !running}
						aria-label={t("ai.newChat")}
						title={t("ai.newChat")}
						className={iconButtonClass}
					>
						<MessageSquareText size={15} />
					</button>
				)}
				{onOpenSettings && (
					<button
						type="button"
						onClick={onOpenSettings}
						disabled={running}
						aria-label={t("ai.settings")}
						title={t("ai.settings")}
						className={iconButtonClass}
					>
						<Settings2 size={15} />
					</button>
				)}
				<button
					type="button"
					onClick={onClose}
					aria-label={t("ai.close")}
					title={t("ai.close")}
					className={iconButtonClass}
				>
					<X size={16} />
				</button>
			</div>
		</header>
	);
}

function EmptyThread({
	context,
	setPrompt,
}: {
	context: AiContextAttachment;
	setPrompt: (prompt: string) => void;
}) {
	const t = useT();
	const hasContext = Boolean(context.includeDocument || context.selectionText);
	const suggestions = [
		...(context.selectionText
			? [{ key: "rewrite", label: t("ai.empty.suggestions.rewrite") }]
			: []),
		...(context.includeDocument ? [{ key: "proofread", label: t("ai.empty.suggestions.proofread") }] : []),
		...(hasContext ? [{ key: "summary", label: t("ai.empty.suggestions.summary") }] : []),
		{ key: "structure", label: t("ai.empty.suggestions.structure") },
		{ key: "tasks", label: t("ai.empty.suggestions.tasks") },
	];

	return (
		<div className="kern-ai-empty flex min-h-full flex-col justify-center px-1 py-4">
			<div className="kern-ai-empty-scene">
				<Otter className="kern-ai-otter" />
			</div>
			<div className="text-center">
				<h3 className="kern-ai-intro-title">{t("ai.empty.title")}</h3>
			</div>
			<div className="mt-5 grid gap-1.5">
				{suggestions.map((suggestion) => {
					const Icon = suggestion.key === "summary" ? FileText
						: suggestion.key === "proofread" ? SquarePen
							: suggestion.key === "rewrite" ? Sparkles
								: suggestion.key === "tasks" ? FolderSearch : Search;
					return (
						<button
							key={suggestion.key}
							type="button"
							onClick={() => setPrompt(suggestion.label)}
							className="kern-ai-suggestion group flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs text-[var(--color-ink)]"
						>
							<Icon size={13} className="shrink-0 text-[var(--color-ink-muted)] transition-colors group-hover:text-[var(--color-ink)]" />
							<span className="min-w-0 flex-1">{suggestion.label}</span>
							<ChevronDown size={12} className="-rotate-90 text-[var(--color-ink-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
						</button>
					);
				})}
			</div>
		</div>
	);
}

function AgentPicker({
	agents,
	model,
	onPick,
}: {
	agents: LocalAgent[];
	model: string;
	onPick: (choice: string) => void;
}) {
	const t = useT();
	const picked = pickAgent(agents, model);
	const running = useAuiState((state) => state.thread.isRunning);
	if (!picked) return null;
	return (
		<div className="flex min-w-0 items-center gap-1">
			<Select
				ariaLabel={t("ai.bridge.agent")}
				value={picked.agent.id}
				disabled={running}
				onChange={(value) => onPick(`${value}:${picked.model.id}`)}
				options={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
				className="kern-ai-select kern-ai-select--agent"
			/>
			<Select
				ariaLabel={t("ai.local.model")}
				value={picked.model.id}
				disabled={running}
				onChange={(value) => onPick(`${picked.agent.id}:${value}`)}
				options={picked.agent.models.map((entry) => ({ value: entry.id, label: entry.label }))}
				className="kern-ai-select kern-ai-select--model"
				menuWidth={240}
			/>
		</div>
	);
}

function ChatThread({
	runtime,
	context,
	setContext,
	editorContext,
	model,
	picker,
	onOpenSettings,
	onClose,
}: {
	runtime: ReturnType<typeof useLocalRuntime>;
	context: AiContextAttachment;
	setContext: Dispatch<SetStateAction<AiContextAttachment>>;
	editorContext: RefObject<EditorAiContext | null>;
	model?: string;
	picker?: ReactNode;
	onOpenSettings: () => void;
	onClose: () => void;
}) {
	const t = useT();
	const running = useAuiState((state) => state.thread.isRunning);
	const hasMessages = useAuiState((state) => state.thread.messages.length > 0);

	const handleNewChat = () => {
		runtime.thread.cancelRun();
		runtime.thread.reset();
		editorContext.current?.review.resolveAll(false);
		setContext(NEW_CHAT_CONTEXT);
	};

	const handleClose = () => {
		onClose();
	};

	return (
		<>
			<AssistantHeader
				model={model}
				running={running}
				hasMessages={hasMessages}
				onNewChat={handleNewChat}
				onOpenSettings={onOpenSettings}
				onClose={handleClose}
			/>
			<ThreadPrimitive.Root className="kern-ai-thread flex min-h-0 flex-1 flex-col">
				<ThreadPrimitive.Viewport className="kern-ai-thread-viewport min-h-0 flex-1 overflow-y-auto px-4 py-3">
					<ThreadPrimitive.Empty>
						<EmptyThread
							context={context}
							setPrompt={(prompt) => runtime.thread.composer.setText(prompt)}
						/>
					</ThreadPrimitive.Empty>
					<ThreadPrimitive.Messages
						components={{
							UserMessage,
							AssistantMessage,
						}}
					/>
				</ThreadPrimitive.Viewport>
				<ComposerPrimitive.Root className="kern-ai-composer shrink-0 px-3 pb-3 pt-1.5">
					<div className="kern-ai-composer-shell overflow-hidden">
						<ContextBar
							context={context}
							setContext={setContext}
							editorContext={editorContext}
							disabled={running}
						/>
						<ComposerPrimitive.Input
							rows={1}
							minRows={1}
							maxRows={6}
							submitMode="enter"
							placeholder={t("ai.composer.placeholder")}
							aria-label={t("ai.composer.placeholder")}
							className="kern-ai-composer-input block w-full resize-none bg-transparent px-3.5 pb-2 pt-2 text-[13px] leading-relaxed text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-muted)]/70"
						/>
						<div className="flex items-center justify-between gap-1.5 px-2.5 pb-2">
							<div className="min-w-0 flex-1 overflow-hidden">
								{picker ?? <span className="kern-ai-composer-hint block truncate pl-1 text-[11px] text-[var(--color-ink-muted)]">{t("ai.composer.hint")}</span>}
							</div>
							{running ? (
								<ComposerPrimitive.Cancel
									aria-label={t("ai.composer.stop")}
									title={t("ai.composer.stop")}
									className="kern-ai-composer-action flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-paper)]"
								>
									<Square size={12} fill="currentColor" />
								</ComposerPrimitive.Cancel>
							) : (
								<ComposerPrimitive.Send
									aria-label={t("ai.composer.send")}
									title={t("ai.composer.send")}
									className="kern-ai-composer-action kern-ai-composer-action--send flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-card)] disabled:cursor-not-allowed disabled:opacity-35"
								>
									<Send size={13} />
								</ComposerPrimitive.Send>
							)}
						</div>
					</div>
				</ComposerPrimitive.Root>
			</ThreadPrimitive.Root>
		</>
	);
}

function ConfiguredChat({
	config,
	context,
	setContext,
	editorContext,
	noteTitle,
	picker,
	onOpenSettings,
	onClose,
}: {
	config: AiProviderConfig;
	context: AiContextAttachment;
	setContext: Dispatch<SetStateAction<AiContextAttachment>>;
	editorContext: RefObject<EditorAiContext | null>;
	noteTitle?: string;
	picker?: ReactNode;
	onOpenSettings: () => void;
	onClose: () => void;
}) {
	const t = useT();
	const configRef = useRef(config);
	const contextRef = useRef(context);
	const noteTitleRef = useRef(noteTitle);
	configRef.current = config;
	contextRef.current = context;
	noteTitleRef.current = noteTitle;

	const adapter = useMemo<ChatModelAdapter>(
		() =>
			createBrowserAiChatAdapter({
				getConfig: () => configRef.current,
				getContext: () => ({
					blocks: contextRef.current.includeDocument ? (editorContext.current?.readBlocks() ?? null) : null,
					selectionText: contextRef.current.selectionText,
				}),
				getNoteTitle: () => noteTitleRef.current,
				startReview: (changes) => editorContext.current?.review.begin(changes),
				formatError: (code: AiRequestErrorCode) => {
					const { via } = configRef.current;
					if (via && code === "connection") return t("ai.bridge.problems.not_running");
					if (via && code === "unavailable") return t("ai.bridge.agentFailed");
					return t(`ai.errors.${code}`);
				},
			}),
		[editorContext, t],
	);
	const runtime = useLocalRuntime(adapter);

	useEffect(() => () => runtime.thread.cancelRun(), [runtime]);

	return (
		<AssistantRuntimeProvider runtime={runtime}>
			<ReviewContext value={editorContext.current?.review}>
				<ChatThread
					runtime={runtime}
					context={context}
					setContext={setContext}
					editorContext={editorContext}
					model={picker ? undefined : config.model}
					picker={picker}
					onOpenSettings={onOpenSettings}
					onClose={onClose}
				/>
			</ReviewContext>
		</AssistantRuntimeProvider>
	);
}

/** Finds the agents on this computer, and keeps looking until they answer. */
function useLocalAgents(enabled: boolean): LocalConnection | null {
	const [connection, setConnection] = useState<LocalConnection | null>(null);
	useEffect(() => {
		if (!enabled) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const look = async () => {
			const result = await connectLocal();
			if (stopped) return;
			setConnection(result);
			if (result.status === "problem") timer = setTimeout(look, 3000);
		};
		void look();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [enabled]);
	return connection;
}

function SetupState({
	connection,
	onOpenSettings,
	onClose,
}: {
	connection: LocalConnection | null;
	onOpenSettings: () => void;
	onClose: () => void;
}) {
	const t = useT();
	const { origin } = window.location;
	const problem = connection?.status === "problem" ? connection.problem : null;
	const startsItself = /Mac/.test(navigator.platform);
	return (
		<>
			<AssistantHeader onClose={onClose} />
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5 pt-6">
				<div className="my-auto pb-6">
					<div className="kern-ai-setup-scene"><Otter className="kern-ai-otter" /></div>
					{problem ? (
						<>
							<h3 className="kern-ai-intro-title">{t("ai.setup.title")}</h3>
							<p className="kern-ai-intro-text mb-4">{t(startsItself ? "ai.setup.once" : "ai.setup.keepOpen")}</p>
							<CopyLine
								text={`curl -fsSL --create-dirs ${origin}/lutra-bridge.mjs -o ~/.lutra-bridge/lutra-bridge.mjs && node ~/.lutra-bridge/lutra-bridge.mjs ${origin}`}
							/>
							<p aria-live="polite" className="mt-3 text-xs leading-relaxed text-[var(--color-ink-muted)]">
								{t(problem === "not_running" ? "ai.setup.waiting" : `ai.bridge.problems.${problem}`)}
							</p>
						</>
					) : (
						<p role="status" className="flex items-center gap-2 text-sm text-[var(--color-ink-muted)]">
							<Loader2 size={14} className="animate-spin" />
							{t("ai.setup.connecting")}
						</p>
					)}
				</div>
				<button
					type="button"
					onClick={onOpenSettings}
					className="self-start text-xs font-medium text-[var(--color-ink-muted)] underline-offset-4 hover:text-[var(--color-ink)] hover:underline"
				>
					{t("ai.dialog.useApi")}
				</button>
			</div>
		</>
	);
}

export function AiAssistant({
	userId,
	noteTitle,
	editorContext,
	onClose,
}: {
	userId: string;
	noteTitle?: string;
	editorContext: RefObject<EditorAiContext | null>;
	onClose: () => void;
}) {
	const t = useT();
	const [configState, setConfigState] = useState<AiProviderConfigResult>(() =>
		loadAiProviderConfig(userId),
	);
	const [configVersion, setConfigVersion] = useState(0);
	const [settings, setSettings] = useState<"agents" | "api" | null>(null);
	const [context, setContext] = useState<AiContextAttachment>(NEW_CHAT_CONTEXT);

	const saved = configState.status === "configured" ? configState.config : null;
	const usesAgents = !saved || Boolean(saved.via);
	const connection = useLocalAgents(usesAgents);
	const agents = usesAgents && connection?.status === "connected" ? connection.agents : null;
	const config = usesAgents
		? (agentConfigFrom(agents, saved?.model ?? "") ?? (saved?.via ? saved : null))
		: saved;
	function agentConfigFrom(source: LocalAgent[] | null, choice: string): AiProviderConfig | null {
		const picked = source && pickAgent(source, choice);
		if (!picked) return null;
		// The bridge asks for no key, but a request can't be made without one.
		return { baseUrl: BRIDGE_ADDRESS, apiKey: "none", model: `${picked.agent.id}:${picked.model.id}`, via: "bridge" };
	}

	const handlePick = (choice: string) => {
		const next: AiProviderConfig = { baseUrl: BRIDGE_ADDRESS, apiKey: "none", model: choice, via: "bridge" };
		saveAiProviderConfig(userId, next, true);
		// Keep configVersion untouched so ConfiguredChat keeps its thread history.
		setConfigState({ status: "configured", config: next, remember: true });
	};

	useEffect(() => {
		setConfigState(loadAiProviderConfig(userId));
		setConfigVersion((version) => version + 1);
		setContext(NEW_CHAT_CONTEXT);
	}, [userId]);

	const handleSaved = (config: AiProviderConfig, remember: boolean) => {
		setConfigState({ status: "configured", config, remember });
		setConfigVersion((version) => version + 1);
		setSettings(null);
	};

	const handleRemoved = () => {
		setConfigState({ status: "not_configured" });
		setConfigVersion((version) => version + 1);
		setSettings(null);
	};

	return (
		<aside
			aria-label={t("ai.title")}
			className="kern-ai-panel flex shrink-0 flex-col overflow-hidden rounded-[20px] border md:sticky md:top-16 md:w-[368px] xl:w-[388px]"
			onKeyDown={(event) => {
				if (event.key === "Escape" && !event.defaultPrevented) {
					event.preventDefault();
					onClose();
				}
			}}
		>
			{config ? (
				<ConfiguredChat
					key={`${userId}:${configVersion}`}
					config={config}
					context={context}
					setContext={setContext}
					editorContext={editorContext}
					noteTitle={noteTitle}
					picker={agents ? <AgentPicker agents={agents} model={config.model} onPick={handlePick} /> : undefined}
					onOpenSettings={() => setSettings(usesAgents ? "agents" : "api")}
					onClose={onClose}
				/>
			) : (
				<SetupState
					connection={connection}
					onOpenSettings={() => setSettings("api")}
					onClose={onClose}
				/>
			)}
			{settings && (
				<AiProviderDialog
					userId={userId}
					current={configState}
					initialView={settings}
					onUseLocalAgent={handlePick}
					onClose={() => setSettings(null)}
					onSaved={handleSaved}
					onRemoved={handleRemoved}
				/>
			)}
		</aside>
	);
}
