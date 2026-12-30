// The coding agents on the user's own computer, reached straight from this page
// through public/lutra-bridge.mjs. It answers only the sites it was told about.
export const BRIDGE_ADDRESS = "http://127.0.0.1:3520/v1";

/** Opens the Kern Bridge app, which asks the user before it allows this site. */
export function bridgeAppLink(origin: string): string {
	return `lutra://connect?site=${encodeURIComponent(origin)}`;
}

/** `provider` is null when magpie picks one for each request. */
export type LocalModel = { id: string; label: string; provider: string | null };
export type LocalAgent = { id: string; name: string; models: LocalModel[] };

/** The bridge takes "agent:model" as the model. */
export function pickAgent(agents: readonly LocalAgent[], choice: string): { agent: LocalAgent; model: LocalModel } | null {
	const colon = choice.indexOf(":");
	const agent = agents.find((entry) => entry.id === choice.slice(0, colon)) ?? agents[0];
	const model = agent?.models.find((entry) => entry.id === choice.slice(colon + 1)) ?? agent?.models[0];
	return agent && model ? { agent, model } : null;
}

export type LocalProblem =
	| "not_running"
	| "browser_blocked"
	| "page_not_listed"
	| "no_models"
	| "failed";

export type LocalConnection =
	| { status: "connected"; agents: LocalAgent[] }
	| { status: "problem"; problem: LocalProblem };

function problem(problem: LocalProblem): LocalConnection {
	return { status: "problem", problem };
}

function textOf(value: unknown): string | null {
	return typeof value === "string" && value !== "" ? value : null;
}

function listOf(body: unknown, key: string): Record<string, unknown>[] {
	const list = (body as Record<string, unknown> | null)?.[key];
	return Array.isArray(list) ? list.filter((entry) => entry && typeof entry === "object") : [];
}

// magpie's own routing, not a provider: "auto/…" and "group/…".
function providerOf(modelId: string): string | null {
	const prefix = modelId.split("/")[0]!;
	return prefix === "auto" || prefix === "group" || modelId === "default" ? null : prefix;
}

export function readBridgeAgents(body: unknown): LocalAgent[] {
	return listOf(body, "agents").flatMap((agent) => {
		const id = textOf(agent.id);
		const models = listOf(agent, "models").flatMap((model) => {
			const modelId = textOf(model.id);
			if (!modelId) return [];
			const provider = providerOf(modelId) && (textOf(model.provider) ?? providerOf(modelId));
			return [{ id: modelId, label: textOf(model.label) ?? modelId, provider }];
		});
		return id && models.length > 0 ? [{ id, name: textOf(agent.name) ?? id, models }] : [];
	});
}

async function browserBlocksLoopback(): Promise<boolean> {
	try {
		const permission = await navigator.permissions.query({ name: "loopback-network" as PermissionName });
		return permission.state === "denied";
	} catch {
		// Safari and Firefox don't have this permission.
		return false;
	}
}

export async function connectLocal(): Promise<LocalConnection> {
	let response: Response;
	try {
		response = await fetch(`${BRIDGE_ADDRESS}/agents`);
	} catch {
		if (await browserBlocksLoopback()) return problem("browser_blocked");
		// A page that isn't listed can't read the refusal, so it looks the same as
		// nothing running there. An opaque request still tells the two apart.
		const running = await fetch(BRIDGE_ADDRESS, { mode: "no-cors" }).then(() => true, () => false);
		return problem(running ? "page_not_listed" : "not_running");
	}

	if (!response.ok) return problem("failed");
	const agents = readBridgeAgents(await response.json().catch(() => null));
	return agents.length > 0 ? { status: "connected", agents } : problem("no_models");
}
