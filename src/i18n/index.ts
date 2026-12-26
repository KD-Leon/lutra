import { useCallback, useSyncExternalStore } from "react";
import {
	languageFromTag,
	languageLocales,
	translate,
	type Language,
	type TranslationKey,
	type TranslationParams,
} from "./translate";

export {
	detectLanguage,
	languageLocales,
	messages,
	translate,
} from "./translate";
export type { Language, TranslationKey, TranslationParams } from "./translate";

export const LANGUAGE_STORAGE_KEY = "kern-lang";

function readStoredLanguage(): Language | null {
	if (typeof window === "undefined") return null;
	try {
		return languageFromTag(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
	} catch {
		return null;
	}
}

function detectClientLanguage(): Language {
	const stored = readStoredLanguage();
	if (stored) return stored;
	if (typeof navigator === "undefined") return "en";
	return navigator.language?.trim().toLowerCase().startsWith("zh") ? "zh" : "en";
}

let currentLanguage = detectClientLanguage();
const languageListeners = new Set<() => void>();

function applyDocumentLanguage(language: Language) {
	if (typeof document !== "undefined") {
		document.documentElement.lang = languageLocales[language];
	}
}

function notifyLanguageListeners() {
	for (const listener of languageListeners) listener();
}

applyDocumentLanguage(currentLanguage);

if (typeof window !== "undefined") {
	window.addEventListener("storage", (event) => {
		if (event.key !== LANGUAGE_STORAGE_KEY) return;
		const language = languageFromTag(event.newValue);
		if (!language || language === currentLanguage) return;
		currentLanguage = language;
		applyDocumentLanguage(language);
		notifyLanguageListeners();
	});
}

export function getLanguage(): Language {
	return currentLanguage;
}

export function setLanguage(language: Language) {
	if (typeof window !== "undefined") {
		try {
			window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
		} catch {}
	}
	if (language === currentLanguage) return;
	currentLanguage = language;
	applyDocumentLanguage(language);
	notifyLanguageListeners();
}

function subscribeLanguage(listener: () => void) {
	languageListeners.add(listener);
	return () => {
		languageListeners.delete(listener);
	};
}

export function useLanguage(): Language {
	return useSyncExternalStore(subscribeLanguage, getLanguage, () => "en");
}

export function useT() {
	const language = useLanguage();
	return useCallback(
		(key: TranslationKey, params?: TranslationParams) => translate(language, key, params),
		[language],
	);
}

export function t(key: TranslationKey, params?: TranslationParams): string {
	return translate(currentLanguage, key, params);
}
