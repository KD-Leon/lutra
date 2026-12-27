export type AiProviderConfig = {
	baseUrl: string;
	apiKey: string;
	model: string;
	/** Set when the model is an agent on this computer, as "agent:model". */
	via?: "bridge";
};

export type AiProviderConfigIssue =
	| "base_url_required"
	| "base_url_invalid"
	| "api_key_required"
	| "model_required";

export type AiProviderConfigResult =
	| { status: "configured"; config: AiProviderConfig; remember: boolean }
	| { status: "not_configured" }
	| { status: "unreadable" };

const STORAGE_PREFIX = "kern-ai-provider-v1:";
const API_STORAGE_PREFIX = "kern-ai-api-credential-v1:";

function readApiCredential(userId: string): { config: AiProviderConfig; remember: boolean } | null {
	if (!userId || typeof window === "undefined") return null;
	try {
		const local = window.localStorage.getItem(`${API_STORAGE_PREFIX}${encodeURIComponent(userId)}`);
		if (local !== null) {
			const config = parseStored(local);
			return config && !config.via ? { config, remember: true } : null;
		}
		const session = window.sessionStorage.getItem(`${API_STORAGE_PREFIX}${encodeURIComponent(userId)}`);
		if (session !== null) {
			const config = parseStored(session);
			return config && !config.via ? { config, remember: false } : null;
		}
	} catch {}
	return null;
}

/** Saved API credentials survive switching to a local agent and back. */
export function loadSavedApiConfig(userId: string): { config: AiProviderConfig; remember: boolean } | null {
	const stored = readApiCredential(userId);
	if (stored) return stored;
	const active = loadAiProviderConfig(userId);
	if (active.status === "configured" && !active.config.via) {
		return { config: active.config, remember: active.remember };
	}
	return null;
}

function writeApiCredential(userId: string, config: AiProviderConfig | null, remember: boolean): boolean {
	if (!userId || typeof window === "undefined") return false;
	const key = `${API_STORAGE_PREFIX}${encodeURIComponent(userId)}`;
	try {
		window.localStorage.removeItem(key);
		window.sessionStorage.removeItem(key);
		if (config) {
			const target = remember ? window.localStorage : window.sessionStorage;
			target.setItem(key, JSON.stringify(config));
		}
		return true;
	} catch {
		return false;
	}
}

export function clearSavedApiCredential(userId: string): boolean {
	return writeApiCredential(userId, null, false);
}

function storageKey(userId: string): string {
	return `${STORAGE_PREFIX}${encodeURIComponent(userId)}`;
}

export function validateAiProviderConfig(
	input: Partial<AiProviderConfig>,
): { config: AiProviderConfig | null; issues: AiProviderConfigIssue[] } {
	const baseUrl = input.baseUrl?.trim().replace(/\/+$/, "") ?? "";
	const apiKey = input.apiKey?.trim() ?? "";
	const model = input.model?.trim() ?? "";
	const issues: AiProviderConfigIssue[] = [];

	if (!baseUrl) {
		issues.push("base_url_required");
	} else {
		try {
			const parsed = new URL(baseUrl);
			if (
				(parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
				parsed.username ||
				parsed.password ||
				parsed.search ||
				parsed.hash
			) {
				issues.push("base_url_invalid");
			}
		} catch {
			issues.push("base_url_invalid");
		}
	}
	if (!apiKey) issues.push("api_key_required");
	if (!model) issues.push("model_required");

	if (issues.length > 0) return { config: null, issues };
	return {
		config: {
			baseUrl,
			apiKey,
			model,
			...(input.via ? { via: input.via } : {}),
		},
		issues,
	};
}

function readStored(storage: Storage, key: string): string | null {
	return storage.getItem(key);
}

function parseStored(raw: string): AiProviderConfig | null {
	try {
		const stored = JSON.parse(raw) as Partial<AiProviderConfig>;
		const result = validateAiProviderConfig(stored);
		return result.config;
	} catch {
		return null;
	}
}

export function loadAiProviderConfig(userId: string): AiProviderConfigResult {
	if (!userId || typeof window === "undefined") return { status: "not_configured" };
	const key = storageKey(userId);
	try {
		const local = readStored(window.localStorage, key);
		if (local !== null) {
			const config = parseStored(local);
			return config
				? { status: "configured", config, remember: true }
				: { status: "unreadable" };
		}
		const session = readStored(window.sessionStorage, key);
		if (session !== null) {
			const config = parseStored(session);
			return config
				? { status: "configured", config, remember: false }
				: { status: "unreadable" };
		}
		return { status: "not_configured" };
	} catch {
		return { status: "unreadable" };
	}
}

export function saveAiProviderConfig(
	userId: string,
	config: AiProviderConfig,
	remember: boolean,
): boolean {
	if (!userId || typeof window === "undefined") return false;
	const key = storageKey(userId);
	const payload = JSON.stringify(config);
	try {
		if (remember) {
			window.localStorage.setItem(key, payload);
			window.sessionStorage.removeItem(key);
		} else {
			window.sessionStorage.setItem(key, payload);
			window.localStorage.removeItem(key);
		}
		if (!config.via) return writeApiCredential(userId, config, remember);
		return true;
	} catch {
		return false;
	}
}

export function clearAiProviderConfig(userId: string): boolean {
	if (!userId || typeof window === "undefined") return false;
	const key = storageKey(userId);
	try {
		window.localStorage.removeItem(key);
		window.sessionStorage.removeItem(key);
		return true;
	} catch {
		return false;
	}
}
