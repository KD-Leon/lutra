import enAi from "./locales/en/ai";
import enAuth from "./locales/en/auth";
import enConnect from "./locales/en/connect";
import enCommon from "./locales/en/common";
import enEditor from "./locales/en/editor";
import enErrors from "./locales/en/errors";
import enHome from "./locales/en/home";
import enPalette from "./locales/en/palette";
import enPublic from "./locales/en/public";
import enSettings from "./locales/en/settings";
import enShare from "./locales/en/share";
import enCollab from "./locales/en/collab";
import enShortcuts from "./locales/en/shortcuts";
import enSidebar from "./locales/en/sidebar";
import enTrash from "./locales/en/trash";
import zhAi from "./locales/zh/ai";
import zhAuth from "./locales/zh/auth";
import zhConnect from "./locales/zh/connect";
import zhCommon from "./locales/zh/common";
import zhEditor from "./locales/zh/editor";
import zhErrors from "./locales/zh/errors";
import zhHome from "./locales/zh/home";
import zhPalette from "./locales/zh/palette";
import zhPublic from "./locales/zh/public";
import zhSettings from "./locales/zh/settings";
import zhShare from "./locales/zh/share";
import zhCollab from "./locales/zh/collab";
import zhShortcuts from "./locales/zh/shortcuts";
import zhSidebar from "./locales/zh/sidebar";
import zhTrash from "./locales/zh/trash";

const enMessages = {
	common: enCommon,
	ai: enAi,
	connect: enConnect,
	sidebar: enSidebar,
	editor: enEditor,
	palette: enPalette,
	shortcuts: enShortcuts,
	settings: enSettings,
	auth: enAuth,
	share: enShare,
	collab: enCollab,
	trash: enTrash,
	home: enHome,
	public: enPublic,
	errors: enErrors,
};

const zhMessages = {
	common: zhCommon,
	ai: zhAi,
	connect: zhConnect,
	sidebar: zhSidebar,
	editor: zhEditor,
	palette: zhPalette,
	shortcuts: zhShortcuts,
	settings: zhSettings,
	auth: zhAuth,
	share: zhShare,
	collab: zhCollab,
	trash: zhTrash,
	home: zhHome,
	public: zhPublic,
	errors: zhErrors,
} satisfies typeof enMessages;

export const messages = {
	en: enMessages,
	zh: zhMessages,
};

export type Language = keyof typeof messages;
export type TranslationParams = Record<string, string | number>;

type DeepKeyOf<T> = T extends string
	? never
	: {
			[K in keyof T & string]: T[K] extends string ? K : `${K}.${DeepKeyOf<T[K]>}`;
	  }[keyof T & string];

export type TranslationKey = DeepKeyOf<typeof enMessages>;

export const languageLocales = {
	en: "en-US",
	zh: "zh-CN",
} satisfies Record<Language, string>;

export function languageFromTag(tag: string | null | undefined): Language | null {
	const normalized = tag?.trim().toLowerCase();
	if (!normalized) return null;
	if (normalized.startsWith("zh")) return "zh";
	if (normalized.startsWith("en")) return "en";
	return null;
}

export function detectLanguage(acceptLanguage?: string | null): Language {
	if (!acceptLanguage) return "en";
	const candidates = acceptLanguage
		.split(",")
		.map((part, index) => {
			const [tag, ...attributes] = part.trim().split(";");
			let quality = 1;
			for (const attribute of attributes) {
				const trimmed = attribute.trim();
				if (!trimmed.startsWith("q=")) continue;
				const parsed = Number.parseFloat(trimmed.slice(2));
				if (Number.isFinite(parsed)) quality = parsed;
			}
			return { tag, quality, index };
		})
		.filter((candidate) => candidate.quality > 0)
		.sort((left, right) => right.quality - left.quality || left.index - right.index);

	for (const candidate of candidates) {
		const language = languageFromTag(candidate.tag);
		if (language) return language;
	}
	return "en";
}

function lookup(source: Record<string, unknown>, key: string): string {
	let current: unknown = source;
	for (const part of key.split(".")) {
		if (!current || typeof current !== "object") return key;
		current = (current as Record<string, unknown>)[part];
	}
	return typeof current === "string" ? current : key;
}

export function translate(
	language: Language,
	key: TranslationKey,
	params?: TranslationParams,
): string {
	const message = lookup(messages[language] as unknown as Record<string, unknown>, key);
	if (!params) return message;
	return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
		const value = params[name];
		return value === undefined ? placeholder : String(value);
	});
}
