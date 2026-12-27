import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
	AnimatePresence,
	motion,
} from "motion/react";
import {
	Check,
	ChevronRight,
	Copy,
	Eye,
	EyeOff,
	Loader2,
	RotateCw,
	Terminal,
	X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/dialog";
import { useT } from "@/i18n";
import { collapse, enter } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
	clearAiProviderConfig,
	clearSavedApiCredential,
	loadSavedApiConfig,
	saveAiProviderConfig,
	validateAiProviderConfig,
	type AiProviderConfig,
	type AiProviderConfigIssue,
	type AiProviderConfigResult,
} from "@/lib/ai-provider-config";
import {
	connectLocal,
	pickAgent,
	type LocalAgent,
	type LocalConnection,
	type LocalProblem,
} from "@/lib/local-ai";

type View = "agents" | "api";

const inputClass =
	"w-full rounded-[9px] border border-[var(--color-border-warm)] bg-[var(--color-card)] px-3 py-2 text-[13px] text-[var(--color-ink)] outline-none transition-colors placeholder:text-[var(--color-ink-muted)]/45 hover:border-[var(--color-ink-muted)]/40 focus:border-[var(--color-ink)]/50 focus-visible:outline-none";

export function CopyLine({ text }: { text: string }) {
	const t = useT();
	const [copied, setCopied] = useState(false);
	const label = copied ? t("ai.local.copied") : t("ai.local.copy");

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {}
	};

	return (
		<div className="flex items-start gap-2 rounded-[9px] bg-[var(--color-paper)] px-3 py-2">
			<Terminal size={13} className="mt-1 shrink-0 text-[var(--color-ink-muted)]" />
			<code className="min-w-0 flex-1 select-all break-all font-mono text-[11.5px] leading-[1.6] text-[var(--color-ink)]">{text}</code>
			<button
				type="button"
				onClick={handleCopy}
				aria-label={label}
				title={label}
				className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
			>
				{copied ? <Check size={13} className="text-[var(--color-ink)]" /> : <Copy size={13} />}
			</button>
		</div>
	);
}

function RememberField({
	checked,
	onChange,
}: {
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	const t = useT();
	return (
		<label className="flex cursor-pointer items-start gap-2.5 py-0.5">
			<input
				type="checkbox"
				checked={checked}
				onChange={(event) => onChange(event.target.checked)}
				className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--color-ink)]"
			/>
			<span className="min-w-0">
				<span className="block text-xs font-medium text-[var(--color-ink)]">{t("ai.dialog.remember")}</span>
				<span className="block text-[11px] leading-relaxed text-[var(--color-ink-muted)]">{t("ai.dialog.rememberHint")}</span>
			</span>
		</label>
	);
}

function Field({
	label,
	hint,
	trailing,
	children,
}: {
	label: string;
	hint?: string;
	trailing?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-[var(--color-ink)]">{label}</span>
				{trailing}
			</div>
			{children}
			{hint && <p className="text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">{hint}</p>}
		</div>
	);
}

function ApiForm({
	current,
	savedApi,
	onSave,
	onRemoveSaved,
	onClose,
}: {
	current: AiProviderConfigResult;
	savedApi: { config: AiProviderConfig; remember: boolean } | null;
	onSave: (config: AiProviderConfig, remember: boolean) => void;
	onRemoveSaved: () => void;
	onClose: () => void;
}) {
	const t = useT();
	const activeApi = current.status === "configured" && !current.config.via;
	const source = savedApi ?? (activeApi ? { config: current.config, remember: current.remember } : null);
	const [baseUrl, setBaseUrl] = useState(source?.config.baseUrl ?? "");
	const [apiKey, setApiKey] = useState(source?.config.apiKey ?? "");
	const [model, setModel] = useState(source?.config.model ?? "");
	const [remember, setRemember] = useState(source?.remember ?? false);
	const [showKey, setShowKey] = useState(false);
	const [issues, setIssues] = useState<AiProviderConfigIssue[]>([]);

	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const result = validateAiProviderConfig({ baseUrl, apiKey, model });
		setIssues(result.issues);
		if (result.config) onSave(result.config, remember);
	};

	return (
		<form onSubmit={handleSubmit} className="space-y-3.5">
			{source && !activeApi && (
				<div className="flex items-center justify-between gap-3 rounded-[10px] bg-[var(--color-paper)] px-3.5 py-2.5">
					<div className="min-w-0">
						<p className="truncate font-mono text-[11.5px] font-medium text-[var(--color-ink)]">{source.config.model}</p>
						<p className="truncate font-mono text-[11px] text-[var(--color-ink-muted)]">
							{(() => { try { return new URL(source.config.baseUrl).host; } catch { return source.config.baseUrl; } })()}
						</p>
					</div>
					<button
						type="button"
						onClick={() => onSave(source.config, source.remember)}
						className="shrink-0 rounded-[8px] bg-[var(--color-ink)] px-3 py-1.5 text-xs font-medium text-[var(--color-card)] transition-opacity hover:opacity-85"
					>
						{t("ai.dialog.useSavedKey")}
					</button>
				</div>
			)}
			{issues.length > 0 && (
				<div role="alert" className="rounded-[9px] bg-[var(--color-danger)]/8 px-3 py-2 text-xs leading-relaxed text-[var(--color-danger)]">
					<p className="font-medium">{t("ai.dialog.validationTitle")}</p>
					<ul className="mt-0.5 list-disc pl-4">
						{issues.map((issue) => <li key={issue}>{t(`ai.dialog.issues.${issue}`)}</li>)}
					</ul>
				</div>
			)}

			<Field label={t("ai.dialog.baseUrl")} hint={t("ai.dialog.baseUrlHint")}>
				<input
					type="url"
					inputMode="url"
					autoComplete="off"
					autoFocus={!source}
					value={baseUrl}
					onChange={(event) => setBaseUrl(event.target.value)}
					placeholder={t("ai.dialog.baseUrlPlaceholder")}
					className={cn(inputClass, "font-mono text-[12.5px]")}
				/>
			</Field>

			<Field
				label={t("ai.dialog.apiKey")}
				hint={t("ai.dialog.apiKeyHint")}
				trailing={
					<button
						type="button"
						onClick={() => setShowKey((value) => !value)}
						className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)]"
					>
						{showKey ? <EyeOff size={12} /> : <Eye size={12} />}
						{showKey ? t("ai.bridge.hideKey") : t("ai.bridge.showKey")}
					</button>
				}
			>
				<input
					type={showKey ? "text" : "password"}
					autoComplete="off"
					value={apiKey}
					onChange={(event) => setApiKey(event.target.value)}
					placeholder={t("ai.dialog.apiKeyPlaceholder")}
					className={cn(inputClass, "font-mono text-[12.5px]")}
				/>
			</Field>

			<Field label={t("ai.dialog.model")}>
				<input
					type="text"
					autoComplete="off"
					value={model}
					onChange={(event) => setModel(event.target.value)}
					placeholder={t("ai.dialog.modelPlaceholder")}
					className={cn(inputClass, "font-mono text-[12.5px]")}
				/>
			</Field>

			<div className="pt-0.5">
				<RememberField checked={remember} onChange={setRemember} />
			</div>

			<div className="flex items-center justify-between gap-3 border-t border-[var(--color-border-warm)] pt-3.5">
				{source ? (
					<button
						type="button"
						onClick={onRemoveSaved}
						title={t("ai.dialog.removeKeyHint")}
						className="text-xs font-medium text-[var(--color-danger)] transition-opacity hover:opacity-70"
					>
						{t("ai.dialog.removeKey")}
					</button>
				) : <span />}
				<div className="flex items-center gap-1.5">
					{(activeApi || source) && (
						<button
							type="button"
							onClick={onClose}
							className="rounded-[9px] px-3 py-1.5 text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
						>
							{t("ai.dialog.cancel")}
						</button>
					)}
					<button
						type="submit"
						className="rounded-[9px] bg-[var(--color-ink)] px-4 py-1.5 text-xs font-medium text-[var(--color-card)] transition-opacity hover:opacity-85"
					>
						{t("ai.dialog.save")}
					</button>
				</div>
			</div>
		</form>
	);
}

function bridgeRestartCommand(origin: string, needsDownload: boolean): string {
	if (!needsDownload) return `node ~/.lutra-bridge/lutra-bridge.mjs ${origin}`;
	return `curl -fsSL --create-dirs ${origin}/lutra-bridge.mjs -o ~/.lutra-bridge/lutra-bridge.mjs && node ~/.lutra-bridge/lutra-bridge.mjs ${origin}`;
}

function activeLocalChoice(current: AiProviderConfigResult, agents: LocalAgent[]): string | null {
	if (current.status !== "configured" || !current.config.via) return null;
	const picked = pickAgent(agents, current.config.model);
	return picked ? `${picked.agent.id}:${picked.model.id}` : null;
}

function useLocalProbe() {
	const [connection, setConnection] = useState<LocalConnection | null>(null);
	const [attempt, setAttempt] = useState(0);
	const retry = useCallback(() => setAttempt((value) => value + 1), []);

	useEffect(() => {
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const look = async () => {
			const result = await connectLocal();
			if (stopped) return;
			setConnection(result);
			if (result.status === "problem" && result.problem !== "no_models") {
				timer = setTimeout(look, 3000);
			}
		};
		void look();
		return () => {
			stopped = true;
			if (timer !== undefined) clearTimeout(timer);
		};
	}, [attempt]);

	return { connection, retry };
}

function LocalPanel({
	current,
	connection,
	onRetry,
	onUseLocalAgent,
}: {
	current: AiProviderConfigResult;
	connection: LocalConnection | null;
	onRetry: () => void;
	onUseLocalAgent: (choice: string) => void;
}) {
	const t = useT();
	const [stopOpen, setStopOpen] = useState(false);
	const activeBridge = activeLocalChoice(current, connection?.status === "connected" ? connection.agents : []);

	if (connection === null) {
		return (
			<div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 py-8 text-xs text-[var(--color-ink-muted)]">
				<Loader2 size={16} className="animate-spin text-[var(--color-ink)]" />
				{t("ai.bridge.statusChecking")}
			</div>
		);
	}

	if (connection.status === "problem") {
		const problem: LocalProblem = connection.problem;
		const showCommand = problem === "not_running" || problem === "page_not_listed" || problem === "failed";
		return (
			<div className="space-y-4 py-1">
				<div className="space-y-2.5 rounded-[11px] bg-[var(--color-paper)] px-4 py-3.5">
					<div className="flex items-center justify-between gap-2">
						<span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--color-ink)]">
							<span className="h-2 w-2 rounded-full bg-[var(--color-ink-muted)]" />
							{t("ai.bridge.statusDisconnected")}
						</span>
						{problem !== "no_models" && (
							<button
								type="button"
								onClick={onRetry}
								className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
							>
								<RotateCw size={11} />
								{t("ai.bridge.retry")}
							</button>
						)}
					</div>
					<p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
						{t(`ai.bridge.problems.${problem}`)}
					</p>
					{showCommand && (
						<CopyLine text={bridgeRestartCommand(window.location.origin, problem === "not_running")} />
					)}
				</div>
				<p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">{t("ai.bridge.localHint")}</p>
			</div>
		);
	}

	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--color-ink-muted)]">
				<span className="inline-flex items-center gap-1.5">
					<span className="h-1.5 w-1.5 rounded-full bg-[var(--color-ink)]" />
					{t("ai.bridge.statusConnected")}
				</span>
				<button
					type="button"
					onClick={onRetry}
					className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
				>
					<RotateCw size={11} />
					{t("ai.bridge.retry")}
				</button>
			</div>

			<div className="divide-y divide-[var(--color-border-warm)] rounded-[12px] border border-[var(--color-border-warm)]">
				{connection.agents.map((agent) => (
					<div key={agent.id} className="px-3.5 py-2.5">
						<div className="flex items-center justify-between gap-2 pb-1.5">
							<span className="text-[13px] font-semibold tracking-tight text-[var(--color-ink)]">{agent.name}</span>
							<span className="text-[11px] text-[var(--color-ink-muted)]">
								{t("ai.bridge.modelCount", { count: agent.models.length })}
							</span>
						</div>
						<ul>
							{agent.models.map((entry) => {
								const choice = `${agent.id}:${entry.id}`;
								const selected = activeBridge === choice;
								return (
									<li key={entry.id}>
										<button
											type="button"
											aria-pressed={selected}
											onClick={() => !selected && onUseLocalAgent(choice)}
											className={cn(
												"group flex w-full items-center gap-3 rounded-[8px] px-2 py-1.5 text-left transition-colors",
												selected ? "bg-[var(--color-sidebar-active)]" : "hover:bg-[var(--color-paper)]",
											)}
										>
											<span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--color-ink)]">
												{entry.label}
											</span>
											{entry.provider && (
												<span className="shrink-0 text-[11px] text-[var(--color-ink-muted)]">{entry.provider}</span>
											)}
											{selected ? (
												<span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--color-ink)]">
													<Check size={12} />
													{t("ai.bridge.currentBadge")}
												</span>
											) : (
												<span className="shrink-0 text-[11px] text-[var(--color-ink-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
													{t("ai.bridge.useModel")}
												</span>
											)}
										</button>
									</li>
								);
							})}
						</ul>
					</div>
				))}
			</div>

			<p className="text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">{t("ai.bridge.localHint")}</p>

			<div className="border-t border-[var(--color-border-warm)] pt-2.5">
				<button
					type="button"
					onClick={() => setStopOpen((open) => !open)}
					aria-expanded={stopOpen}
					className="flex w-full items-center justify-between py-1 text-left text-[11.5px] text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)]"
				>
					<span>{t("ai.bridge.disconnectTitle")}</span>
					<ChevronRight size={13} className={cn("transition-transform", stopOpen && "rotate-90")} />
				</button>
				<AnimatePresence initial={false}>
					{stopOpen && (
						<motion.div
							initial="hidden"
							animate="show"
							exit="exit"
							variants={collapse}
							transition={enter}
							className="overflow-hidden"
						>
							<div className="space-y-2 pt-2">
								<p className="text-[11.5px] leading-relaxed text-[var(--color-ink-muted)]">{t("ai.bridge.uninstall")}</p>
								<CopyLine text="node ~/.lutra-bridge/lutra-bridge.mjs remove" />
							</div>
						</motion.div>
					)}
				</AnimatePresence>
			</div>
		</div>
	);
}

export function AiProviderDialog({
	userId,
	current,
	initialView,
	onUseLocalAgent,
	onRemoved,
	onClose,
	onSaved,
}: {
	userId: string;
	current: AiProviderConfigResult;
	initialView: View;
	onUseLocalAgent: (choice: string) => void;
	onClose: () => void;
	onSaved: (config: AiProviderConfig, remember: boolean) => void;
	onRemoved: () => void;
}) {
	const t = useT();
	const [view, setView] = useState<View>(initialView);
	const [savedApi, setSavedApi] = useState(() => loadSavedApiConfig(userId));
	const probe = useLocalProbe();

	const handleSave = (config: AiProviderConfig, remember: boolean) => {
		if (!saveAiProviderConfig(userId, config, remember)) {
			toast.error(t("ai.dialog.saveFailed"));
			return;
		}
		toast.success(t("ai.dialog.saved"));
		setSavedApi(loadSavedApiConfig(userId));
		onSaved(config, remember);
	};

	const handleRemoveSaved = () => {
		const activeIsApi = current.status === "configured" && !current.config.via;
		if (activeIsApi) {
			if (!clearAiProviderConfig(userId)) {
				toast.error(t("ai.dialog.removeFailed"));
				return;
			}
			onRemoved();
		} else if (!clearSavedApiCredential(userId)) {
			toast.error(t("ai.dialog.removeFailed"));
			return;
		}
		setSavedApi(null);
		toast.success(activeIsApi ? t("ai.dialog.removed") : t("ai.dialog.removedKey"));
	};

	return (
		<Dialog
			open
			onClose={onClose}
			title={t("ai.dialog.title")}
			panelClassName="ai-settings-panel flex max-h-[calc(100dvh-2rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-[16px]"
		>
			<div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-4">
				<h2 className="text-[15px] font-semibold tracking-tight text-[var(--color-ink)]">{t("ai.dialog.title")}</h2>
				<button
					type="button"
					onClick={onClose}
					aria-label={t("ai.dialog.close")}
					title={t("ai.dialog.close")}
					className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]"
				>
					<X size={15} />
				</button>
			</div>

			<div className="shrink-0 px-5 pb-4">
				<div
					role="tablist"
					aria-label={t("ai.bridge.sourceLabel")}
					className="grid grid-cols-2 rounded-[10px] bg-[var(--color-paper)] p-1"
				>
					{([
						{ id: "agents", label: t("ai.bridge.localTab") },
						{ id: "api", label: t("ai.bridge.apiTab") },
					] as const).map((option) => {
						const active = view === option.id;
						return (
							<button
								key={option.id}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => setView(option.id)}
								className={cn(
									"rounded-[7px] py-1.5 text-xs font-medium transition-all",
									active
										? "bg-[var(--color-card)] text-[var(--color-ink)] shadow-hairline"
										: "text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]",
								)}
							>
								{option.label}
							</button>
						);
					})}
				</div>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto border-t border-[var(--color-border-warm)]/80 px-5 py-4">
				{view === "api" ? (
					<ApiForm
						current={current}
						savedApi={savedApi}
						onSave={handleSave}
						onRemoveSaved={handleRemoveSaved}
						onClose={onClose}
					/>
				) : (
					<LocalPanel
						current={current}
						connection={probe.connection}
						onRetry={probe.retry}
						onUseLocalAgent={onUseLocalAgent}
					/>
				)}
			</div>
		</Dialog>
	);
}
