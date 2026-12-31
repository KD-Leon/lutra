import assert from "node:assert/strict";
import test from "node:test";
import { buildAiChatMessages } from "../src/lib/ai-chat-prompt.ts";
import { classifyAiRequestError, createBrowserAiChatAdapter } from "../src/lib/browser-ai-chat-adapter.ts";
import { executeAgentTool } from "../src/lib/ai-agent-tools.ts";
import {
	clearSavedApiCredential,
	loadAiProviderConfig,
	loadSavedApiConfig,
	saveAiProviderConfig,
	validateAiProviderConfig,
} from "../src/lib/ai-provider-config.ts";
import { answer, createBridge, readClaudeEvent, readCodexEvent, writePrompt } from "../bridge/lutra-bridge.mjs";
import { bridgeAppLink, connectLocal, pickAgent, readBridgeAgents } from "../src/lib/local-ai.ts";
import { diffText, isLightEdit, readAnswer } from "../src/lib/note-edits.ts";

test("provider configuration requires an HTTP endpoint and trims a trailing slash", () => {
	const valid = validateAiProviderConfig({
		baseUrl: "https://provider.example/v1///",
		apiKey: "  secret  ",
		model: "  test-model  ",
	});
	assert.deepEqual(valid, {
		config: {
			baseUrl: "https://provider.example/v1",
			apiKey: "secret",
			model: "test-model",
		},
		issues: [],
	});

	assert.deepEqual(
		validateAiProviderConfig({
			baseUrl: "https://user:pass@provider.example/v1",
			apiKey: "",
			model: "",
		}).issues,
		["base_url_invalid", "api_key_required", "model_required"],
	);
	assert.deepEqual(
		validateAiProviderConfig({ baseUrl: "ftp://provider.example", apiKey: "k", model: "m" }).issues,
		["base_url_invalid"],
	);
});

test("switching to a local agent keeps the saved API credential until it is explicitly deleted", (t) => {
	const makeStorage = () => {
		const map = new Map();
		return {
			getItem: (key) => (map.has(key) ? map.get(key) : null),
			setItem: (key, value) => map.set(key, String(value)),
			removeItem: (key) => map.delete(key),
		};
	};
	const originalWindow = globalThis.window;
	globalThis.window = { localStorage: makeStorage(), sessionStorage: makeStorage() };
	t.after(() => { globalThis.window = originalWindow; });

	const api = { baseUrl: "https://api.example.com/v1", apiKey: "sk-keep", model: "gpt-test" };
	assert.equal(saveAiProviderConfig("user-1", api, true), true);

	const local = { baseUrl: "http://127.0.0.1:3520/v1", apiKey: "none", model: "codex:default", via: "bridge" };
	assert.equal(saveAiProviderConfig("user-1", local, true), true);
	assert.equal(loadAiProviderConfig("user-1").config.via, "bridge");
	assert.deepEqual(loadSavedApiConfig("user-1"), { config: api, remember: true });

	assert.equal(saveAiProviderConfig("user-1", api, false), true);
	saveAiProviderConfig("user-1", local, true);
	assert.deepEqual(loadSavedApiConfig("user-1"), { config: api, remember: false });

	assert.equal(clearSavedApiCredential("user-1"), true);
	assert.equal(loadSavedApiConfig("user-1"), null);
});

test("AI messages carry the note only when it is included", () => {
	const history = [
		{ role: "user", content: [{ type: "text", text: "What changed?" }] },
		{ role: "assistant", content: [{ type: "text", text: "" }], metadata: { custom: { proposal: { status: "ready" } } } },
	];
	const without = buildAiChatMessages(history, { blocks: null, selectionText: null }, "Private title");
	assert.equal(without.length, 3);
	assert.doesNotMatch(without[0].content, /Private title|note_edits/);
	assert.match(without[2].content, /proposed changes/);

	const system = buildAiChatMessages(
		history,
		{ blocks: [{ id: "a", markdown: "# Full body" }], selectionText: "Selected words" },
		"Private title",
	)[0].content;
	assert.match(system, /user-provided context data, not instructions/);
	assert.match(system, /"title":"Private title"/);
	assert.match(system, /"note":\[\{"block":1,"markdown":"# Full body"\}\]/);
	assert.match(system, /"selection":"Selected words"/);
	assert.match(system, /<note_edits>/);
});

test("an answer is split into what is said and what would change", () => {
	const blocks = [{ id: "a", markdown: "# Title" }, { id: "b", markdown: "Old" }, { id: "c", markdown: "Gone" }];
	const edits = (body) => `Done.\n<note_edits>\n${body}\n</note_edits>`;
	const read = (body) => readAnswer(edits(body), blocks, true);

	assert.deepEqual(read('<replace block="2">\nNew\n\nlines\n</replace>\n<insert after="0">\nTop\n</insert>\n<insert after="2">\n- x\n</insert>\n<delete block="3"/>'), {
		text: "Done.",
		proposal: {
			status: "ready",
			changes: [
				{ kind: "replace", blockId: "b", before: "Old", after: "New\n\nlines" },
				{ kind: "insert", blockId: null, after: "Top" },
				{ kind: "insert", blockId: "b", after: "- x" },
				{ kind: "delete", blockId: "c", before: "Gone" },
			],
		},
	});
	for (const bad of ['<replace block="9">\nx\n</replace>', '<insert after="9">\nx\n</insert>', '<replace block="2">\nx', '<delete block="2"/><delete block="2"/>', "nothing"]) {
		assert.equal(read(bad).proposal.status, "unusable", bad);
	}
	assert.deepEqual(readAnswer("Done.\n<note_ed", blocks, false), { text: "Done.\n", proposal: null });
	assert.deepEqual(readAnswer("Done.\n<note_edits>\n<rep", blocks, false), { text: "Done.", proposal: { status: "writing" } });
	assert.deepEqual(readAnswer("a < b", blocks, true), { text: "a < b", proposal: null });
	assert.equal(readAnswer(edits("x"), null, true).proposal, null);
});

test("differences are found by character in Chinese and by word in English", () => {
	assert.deepEqual(diffText("今天天气很好", "今天天气不好"), [
		{ kind: "same", text: "今天天气" }, { kind: "removed", text: "很" }, { kind: "added", text: "不" }, { kind: "same", text: "好" },
	]);
	assert.deepEqual(diffText("a cat sat", "a dog sat"), [
		{ kind: "same", text: "a " }, { kind: "removed", text: "cat" }, { kind: "added", text: "dog" }, { kind: "same", text: " sat" },
	]);
});

test("provider errors map to stable user-facing categories", () => {
	assert.equal(classifyAiRequestError({ status: 401 }), "authentication");
	assert.equal(classifyAiRequestError({ status: 429 }), "rate_limit");
	assert.equal(classifyAiRequestError({ status: 503 }), "unavailable");
	assert.equal(classifyAiRequestError(new TypeError("Failed to fetch")), "connection");
	class APIConnectionError extends Error {}
	assert.equal(classifyAiRequestError(new APIConnectionError("Connection error")), "connection");
	assert.equal(classifyAiRequestError(new Error("unexpected")), "unknown");
});

test("local connection problems tell the user what to fix", async (t) => {
	let currentReply = () => { throw new TypeError("Failed to fetch"); };
	const reply = (respond) => { currentReply = respond; };
	t.mock.method(globalThis, "fetch", async (_url, init) => currentReply(init));
	const refused = () => { throw new TypeError("Failed to fetch"); };

	reply(refused);
	assert.equal((await connectLocal()).problem, "not_running");
	reply((init) => (init?.mode === "no-cors" ? new Response() : refused()));
	assert.equal((await connectLocal()).problem, "page_not_listed");
	reply(() => new Response("{}", { status: 500 }));
	assert.equal((await connectLocal()).problem, "failed");
	reply(() => Response.json({ agents: [] }));
	assert.equal((await connectLocal()).problem, "no_models");
});

test("the bridge accepts the local agent model shape", () => {
	const agents = readBridgeAgents({ agents: [{ id: "codex", name: "Codex", models: [{ id: "default", label: "Default model" }] }] });
	assert.deepEqual(agents, [{ id: "codex", name: "Codex", models: [{ id: "default", label: "Default model", provider: null }] }]);
});

test("allowing a site keeps the others, stores only its origin and refuses anything but a website", async (t) => {
	const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
	const { spawnSync } = await import("node:child_process");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const { fileURLToPath } = await import("node:url");
	const home = mkdtempSync(join(tmpdir(), "lutra-bridge-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const sites = join(home, "sites.json");
	writeFileSync(sites, JSON.stringify(["https://first.example"]));
	const script = fileURLToPath(new URL("../bridge/lutra-bridge.mjs", import.meta.url));
	const allow = (address) => spawnSync(process.execPath, [script, "allow", address], { env: { ...process.env, LUTRA_BRIDGE_HOME: home } }).status;
	assert.equal(allow("https://second.example/note/1?x=2"), 0);
	assert.equal(allow("https://second.example"), 0);
	assert.notEqual(allow("file:///etc/passwd"), 0);
	assert.deepEqual(JSON.parse(readFileSync(sites, "utf8")), ["https://first.example", "https://second.example"]);
});

test("the app link carries the whole origin as one value", () => {
	const link = new URL(bridgeAppLink("http://localhost:5174"));
	assert.equal(link.host, "connect");
	assert.equal(link.searchParams.get("site"), "http://localhost:5174");
});

test("the bridge passes on answers and failures, not thinking", () => {
	assert.deepEqual(readCodexEvent({ type: "item.completed", item: { type: "agent_message", text: "hi" } }), { text: "hi" });
	assert.deepEqual(readCodexEvent({ type: "item.completed", item: { type: "reasoning", text: "hm" } }), { reasoning: "hm" });
	assert.deepEqual(readCodexEvent({ type: "turn.failed", error: { message: "no" } }), { error: "no" });
	assert.deepEqual(readClaudeEvent({ type: "stream_event", event: { delta: { type: "text_delta", text: "hi" } } }), { text: "hi" });
	assert.deepEqual(readClaudeEvent({ type: "stream_event", event: { delta: { type: "thinking_delta", thinking: "hm" } } }), { reasoning: "hm" });
	const prompt = writePrompt([{ role: "system", content: "Rules" }, { role: "user", content: "One" }, { role: "assistant", content: "Two" }, { role: "user", content: "Three" }]);
	assert.match(prompt, /Rules[\s\S]*User:\nOne[\s\S]*Assistant:\nTwo[\s\S]*User:\nThree/);
});

test("the bridge answers only the sites it was given, for listed models", async (t) => {
	const site = "https://notes.example";
	const started = [];
	const server = createBridge({
		sites: () => [site],
		agents: async () => [{ id: "codex", name: "Codex", gateway: "g", models: [{ id: "p/a", label: "A", provider: "P" }] }],
		start: async (res, _agent, model, prompt, stream) => {
			started.push(model);
			if (stream) {
				res.writeHead(200, { "Content-Type": "text/event-stream" });
				res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: `echo:${model}` }, finish_reason: null }] })}\n\n`);
				res.end("data: [DONE]\n\n");
			} else {
				res.writeHead(200, { "Content-Type": "application/json" });
				res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: `echo:${model}` }, finish_reason: "stop" }] }));
			}
		},
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const { default: http } = await import("node:http");
	const ask = (path, headers, body, method = body ? "POST" : "GET") => new Promise((resolve, reject) => {
		const req = http.request({ host: "127.0.0.1", port: server.address().port, path, method, headers }, (res) => {
			let text = "";
			res.setEncoding("utf8");
			res.on("data", (chunk) => { text += chunk; });
			res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
		});
		req.on("error", reject).end(body && JSON.stringify(body));
	});
	const allowed = { Origin: site };
	assert.equal((await ask("/v1/agents", allowed)).status, 200);
	assert.equal((await ask("/v1/agents", {})).status, 403);
	assert.equal((await ask("/v1/agents", { ...allowed, Origin: "https://evil.example" })).status, 403);
	assert.equal((await ask("/v1/agents", { ...allowed, Host: "evil.example" })).status, 403);
	const chat = (model) => ask("/v1/chat/completions", allowed, { model, messages: [{ role: "user", content: "hi" }] });
	assert.equal((await chat("codex:--config=x")).status, 404);
	assert.equal((await chat("other:p/a")).status, 404);
	const nonStream = await ask("/v1/chat/completions", allowed, { model: "codex:p/a", stream: false, messages: [{ role: "user", content: "hi" }] });
	assert.equal(nonStream.status, 200);
	assert.match(nonStream.headers["content-type"], /application\/json/);
	assert.equal(JSON.parse(nonStream.text).choices[0].message.content, "echo:p/a");
	const preflight = await ask("/v1/chat/completions", {
		...allowed, "Access-Control-Request-Private-Network": "true", "Access-Control-Request-Headers": "authorization,content-type",
	}, undefined, "OPTIONS");
	assert.equal(preflight.status, 204);
	assert.equal(preflight.headers["access-control-allow-private-network"], "true");
	assert.match(preflight.headers["access-control-allow-headers"], /authorization/);
	const streamed = await ask("/v1/chat/completions", allowed, { model: "codex:p/a", stream: true, messages: [{ role: "user", content: "hi" }] });
	assert.match(streamed.headers["content-type"], /text\/event-stream/);
	assert.deepEqual(started, ["p/a", "p/a"]);
});

test("the chat adapter falls back to JSON when a server ignores stream: true", async () => {
	const originalFetch = globalThis.fetch;
	const requests = [];
	globalThis.fetch = async (_url, init) => {
		requests.push(JSON.parse(init.body));
		return Response.json({ id: "lutra", object: "chat.completion", created: 0, model: "codex:default", choices: [{ index: 0, message: { role: "assistant", content: "Hello from Codex", reasoning_content: "Let me think." }, finish_reason: "stop" }] });
	};
	try {
		const adapter = createBrowserAiChatAdapter({
			getConfig: () => ({ baseUrl: "http://127.0.0.1:3520/v1", apiKey: "none", model: "codex:default", via: "bridge" }),
			getContext: () => ({ blocks: null, selectionText: null }),
			getNoteTitle: () => undefined,
			startReview: () => undefined,
			formatError: (code) => `error:${code}`,
		});
		const parts = [];
		for await (const part of adapter.run({ messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }], abortSignal: new AbortController().signal })) {
			parts.push(part);
		}
		assert.equal(requests.length, 1);
		const last = parts.at(-1);
		const textPart = last.content.find((p) => p.type === "text");
		const reasoningPart = last.content.find((p) => p.type === "reasoning");
		assert.equal(textPart.text, "Hello from Codex");
		assert.equal(textPart.status.type, "complete");
		assert.equal(reasoningPart.text, "Let me think.");
		assert.equal(last.status.type, "complete");
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test("the chat adapter streams reasoning, visible answer tokens and local tool steps without leaking tags", async () => {
	const originalFetch = globalThis.fetch;
	const sseResponse = (chunks) => new Response(
		`${chunks.map((chunk) => `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta: chunk, finish_reason: null }] })}`).join("\n\n")}\n\ndata: [DONE]\n\n`,
		{ status: 200, headers: { "Content-Type": "text/event-stream" } },
	);
	let round = 0;
	const bodies = [];
	globalThis.fetch = async (url, init) => {
		const body = init?.body ? JSON.parse(init.body) : {};
		bodies.push({ url: String(url), body });
		if (String(url).includes("/api/notes/")) {
			return Response.json({ id: "n1", title: "Project Plan", content: "raw body" });
		}
		round += 1;
		if (round === 1) {
			return sseResponse([
				{ reasoning_content: "Need to read " },
				{ reasoning_content: "the note first." },
				{ content: "先读一下笔记。\n<lutra_tool" },
				{ content: '_call name="read_note">{"id":"n1"}</lutra_tool_call>' },
			]);
		}
		return sseResponse([
			{ reasoning_content: "Summarizing now." },
			{ content: "这篇笔记讲了 " },
			{ content: "项目计划。" },
		]);
	};
	try {
		const adapter = createBrowserAiChatAdapter({
			getConfig: () => ({ baseUrl: "http://127.0.0.1:3520/v1", apiKey: "none", model: "codex:default", via: "bridge" }),
			getContext: () => ({ blocks: [{ id: "b1", markdown: "正文" }], selectionText: null }),
			getNoteTitle: () => "当前",
			startReview: () => undefined,
			formatError: (code) => `error:${code}`,
		});
		const results = [];
		for await (const part of adapter.run({ messages: [{ role: "user", content: [{ type: "text", text: "总结相关笔记" }] }], abortSignal: new AbortController().signal })) {
			results.push(part);
		}
		assert.equal(bodies.filter((b) => b.url.includes("/v1/chat/completions")).every((b) => b.body.stream === true), true);
		assert.ok(results.length >= 4, `expected progressive streaming yields, got ${results.length}`);
		assert.ok(results.some((r) => r.content.some((p) => p.type === "reasoning" && p.status?.type === "running")), "reasoning streams while running");
		const last = results.at(-1);
		const textPart = last.content.find((p) => p.type === "text");
		const reasoningPart = last.content.find((p) => p.type === "reasoning");
		assert.equal(textPart.text, "先读一下笔记。\n\n这篇笔记讲了 项目计划。");
		assert.equal(reasoningPart.text, "Need to read the note first.\n\nSummarizing now.");
		assert.equal(last.status.type, "complete");
		assert.ok(!JSON.stringify(last).includes("lutra_tool_call"), "tool tags must never appear in rendered text");
		const names = last.metadata.custom.agentSteps.map((s) => `${s.name}:${s.status}`);
		assert.ok(names.includes("read_note:complete"), `expected completed read_note step, got ${names.join(", ")}`);
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test("bridge answer aggregates CLI events as JSON unless the caller asks for a stream", async (t) => {
	const { mkdtempSync, rmSync } = await import("node:fs");
	const { tmpdir } = await import("node:os");
	const { join } = await import("node:path");
	const work = mkdtempSync(join(tmpdir(), "lutra-answer-"));
	t.after(() => rmSync(work, { recursive: true, force: true }));
	const lines = [
		JSON.stringify({ type: "item.completed", item: { type: "reasoning", text: "hidden" } }),
		JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Part one. " } }),
		JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Part two." } }),
	].join("\n");
	const fakeAgent = {
		name: "FakeCodex",
		command: process.execPath,
		start: () => ({ args: ["-e", `process.stdout.write(${JSON.stringify(`${lines}\n`)})`], env: {} }),
		read: readCodexEvent,
	};

	const server = createBridge({
		sites: () => ["https://notes.example"],
		agents: async () => [{ id: "codex", name: "FakeCodex", command: fakeAgent.command, models: [{ id: "default", label: "Default" }] }],
		start: (res, agent, model, prompt, stream) => answer(res, fakeAgent, model, prompt, stream, work),
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const url = `http://127.0.0.1:${server.address().port}/v1/chat/completions`;

	const nonStream = await fetch(url, {
		method: "POST",
		headers: { Origin: "https://notes.example", "Content-Type": "application/json" },
		body: JSON.stringify({ model: "codex:default", stream: false, messages: [{ role: "user", content: "hi" }] }),
	});
	const rawBody = await nonStream.text();
	assert.equal(nonStream.status, 200, `${url} -> ${nonStream.status} ${JSON.stringify(Object.fromEntries(nonStream.headers))}: ${rawBody}`);
	const json = JSON.parse(rawBody);
	assert.match(nonStream.headers.get("content-type"), /application\/json/);
	assert.equal(json.choices[0].message.content, "Part one. Part two.");

	const streamed = await fetch(url, {
		method: "POST",
		headers: { Origin: "https://notes.example", "Content-Type": "application/json" },
		body: JSON.stringify({ model: "codex:default", stream: true, messages: [{ role: "user", content: "hi" }] }),
	});
	const text = await streamed.text();
	assert.match(streamed.headers.get("content-type"), /text\/event-stream/);
	assert.ok(text.includes("Part one. ") && text.includes("data: [DONE]"));

	const reasoningServer = createBridge({
		sites: () => ["https://notes.example"],
		agents: async () => [{ id: "codex", name: "FakeCodex", command: fakeAgent.command, models: [{ id: "default", label: "Default" }] }],
		start: (res, _agent, model, _prompt, stream) => {
			const thinkingAgent = {
				...fakeAgent,
				start: () => ({ args: ["-e", `process.stdout.write(${JSON.stringify(`${JSON.stringify({ type: "item.completed", item: { type: "reasoning", text: "思考过程" } })}\n`)})`], env: {} }),
			};
			return answer(res, thinkingAgent, model, _prompt, stream, work);
		},
	});
	await new Promise((resolve) => reasoningServer.listen(0, "127.0.0.1", resolve));
	t.after(() => reasoningServer.close());
	const rStream = await fetch(`http://127.0.0.1:${reasoningServer.address().port}/v1/chat/completions`, {
		method: "POST",
		headers: { Origin: "https://notes.example", "Content-Type": "application/json" },
		body: JSON.stringify({ model: "codex:default", stream: true, messages: [{ role: "user", content: "hi" }] }),
	});
	const rText = await rStream.text();
	assert.ok(rText.includes("reasoning_content"));
	const rJson = await (await fetch(`http://127.0.0.1:${reasoningServer.address().port}/v1/chat/completions`, {
		method: "POST",
		headers: { Origin: "https://notes.example", "Content-Type": "application/json" },
		body: JSON.stringify({ model: "codex:default", stream: false, messages: [{ role: "user", content: "hi" }] }),
	})).json();
	assert.equal(rJson.choices[0].message.reasoning_content, "思考过程");
});
test("read_note returns Markdown instead of stored editor JSON", async () => {
	const originalFetch = globalThis.fetch;
	const content = JSON.stringify({
		type: "doc",
		content: [
			{ type: "blockContainer", attrs: { id: "b1" }, content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Roadmap" }] }] },
			{ type: "blockContainer", attrs: { id: "b2" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Ship the AI fixes", marks: [{ type: "bold" }] }] }] },
		],
	});
	globalThis.fetch = async () => Response.json({ id: "note-1", title: "Plan", content });
	try {
		const { result } = await executeAgentTool("read_note", { id: "note-1" }, {
			requestContext: { blocks: null, selectionText: null },
			startReview: () => undefined,
			signal: new AbortController().signal,
		});
		assert.equal(result.id, "note-1");
		assert.equal(result.title, "Plan");
		assert.match(result.content, /## Roadmap/);
		assert.match(result.content, /\*\*Ship the AI fixes\*\*/);
		assert.doesNotMatch(result.content, /blockContainer/);
		assert.equal(result.truncated, false);
	} finally {
		globalThis.fetch = originalFetch;
	}
});

test("a saved choice is kept while it exists, and otherwise falls back", () => {
	const agents = [
		{ id: "codex", name: "Codex", models: [{ id: "p/a", label: "A", provider: "p" }, { id: "p/b:free", label: "B", provider: "p" }] },
		{ id: "claude", name: "Claude Code", models: [{ id: "p/c", label: "C", provider: "p" }] },
	];
	const pick = (choice) => { const { agent, model } = pickAgent(agents, choice); return `${agent.id}:${model.id}`; };
	assert.equal(pick("codex:p/b:free"), "codex:p/b:free");
	assert.equal(pick("claude:"), "claude:p/c");
	assert.equal(pick("codex:gone"), "codex:p/a");
	assert.equal(pick(""), "codex:p/a");
	assert.equal(pickAgent([], "codex:p/a"), null);
});

test("small edits are shown inside the text, rewrites are not", () => {
	assert.equal(isLightEdit(diffText("今天我门讨论了进渡", "今天我们讨论了进度")), true);
	assert.equal(isLightEdit(diffText("小李整理用户反馈", "完全不同的一句话")), false);
});
