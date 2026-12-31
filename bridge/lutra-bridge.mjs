#!/usr/bin/env node
// A local, OpenAI-compatible adapter for the coding agents already installed
// on the user's computer. It never exposes a network listener beyond loopback.

import { spawn, execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PORT = Number(process.env.LUTRA_BRIDGE_PORT || 3520);
const HOME = process.env.LUTRA_BRIDGE_HOME || join(homedir(), ".lutra-bridge");
const CONFIG = join(HOME, "config.json");
const WORK = join(HOME, "empty");
const SITES = join(HOME, "sites.json");
const LOG = join(HOME, "log.txt");
const LOGIN_ITEM = "com.lutra.bridge";
const LOGIN_FILE = join(homedir(), "Library", "LaunchAgents", `${LOGIN_ITEM}.plist`);
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_RUNS = 3;
const DEFAULT_MODEL = "default";
const ANSWER_ONLY = "You are a writing assistant inside a note-taking app. Follow the instructions and conversation you are given, and reply with your answer only.";
const CODEX_TOOLS_OFF = ["shell_tool", "view_image", "multi_agent", "apps", "plugins", "image_generation", "goals", "hooks", "memories", "tool_suggest", "sleep_tool", "model_catalog_in_context"];

const AGENTS = {
    codex: {
        name: "Codex",
        command: "codex",
        start: (model) => ({
            args: ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--web-search", "disabled", "--no-subagents", "-c", "mcp_servers={}", ...CODEX_TOOLS_OFF.flatMap((feature) => ["--disable", feature]), ...(model !== DEFAULT_MODEL ? ["--model", model] : []), "-"],
            env: {},
        }),
        read: readCodexEvent,
    },
    claude: {
        name: "Claude Code",
        command: "claude",
        start: (model) => ({
            args: ["--print", "--tools", "", "--strict-mcp-config", "--permission-mode", "dontAsk", "--no-session-persistence", "--setting-sources", "", "--system-prompt", ANSWER_ONLY, "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...(model !== DEFAULT_MODEL ? ["--model", model] : [])],
            env: {},
        }),
        read: readClaudeEvent,
    },
};

export function readCodexEvent(event) {
    if (event.type === "item.completed" && event.item?.type === "agent_message") return { text: event.item.text };
    if (event.type === "item.completed" && event.item?.type === "reasoning" && event.item?.text) return { reasoning: event.item.text };
    if (event.type === "item.delta" && event.item?.type === "agent_message" && event.delta) return { text: event.delta };
    if (event.type === "item.delta" && event.item?.type === "reasoning" && event.delta) return { reasoning: event.delta };
    if (event.type === "turn.failed") return { error: event.error?.message || "Codex failed" };
    if (event.type === "error") return { error: event.message || "Codex failed" };
    return {};
}

export function readClaudeEvent(event) {
    if (event.type === "stream_event" && event.event?.delta?.type === "thinking_delta") return { reasoning: event.event.delta.thinking };
    if (event.type === "stream_event" && event.event?.delta?.type === "text_delta") return { text: event.event.delta.text };
    if (event.type === "result" && event.is_error) return { error: event.result || "Claude Code failed" };
    if (event.type === "assistant" && event.message?.content) {
        const blocks = event.message.content.filter((block) => block?.type === "text" || block?.type === "thinking");
        return {
            __blocks: blocks.map((block) => ({ text: block.type === "text" ? block.text : undefined, reasoning: block.type === "thinking" ? block.thinking : undefined })),
        };
    }
    return {};
}

export function writePrompt(messages) {
    const text = (content) => typeof content === "string" ? content : (Array.isArray(content) ? content : []).map((part) => part?.text ?? "").join("");
    const instructions = messages.filter((message) => message.role === "system").map((message) => text(message.content));
    const conversation = messages.filter((message) => message.role !== "system").map((message) => `${message.role === "assistant" ? "Assistant" : message.role === "tool" ? "Tool result" : "User"}:\n${text(message.content)}`);
    return [ANSWER_ONLY, ...instructions, "Conversation so far:", ...conversation, "Reply to the last user message."].join("\n\n");
}

function run(command, args) {
    return new Promise((resolve, reject) => execFile(command, args, { timeout: 20_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout))));
}

const findCommand = (command) => run(process.platform === "win32" ? "where" : "which", [command]).then((output) => String(output).split(/\r?\n/)[0]?.trim() || null, () => null);

function readConfig() {
    try {
        const value = JSON.parse(readFileSync(CONFIG, "utf8"));
        return value && typeof value === "object" ? value : {};
    } catch {
        return {};
    }
}

function configuredModels(id) {
    const configured = readConfig()[id]?.models;
    if (!Array.isArray(configured)) return [{ id: DEFAULT_MODEL, label: "Default model" }];
    const models = configured.filter((model) => typeof model === "string" && model.trim()).map((model) => model.trim()).filter((model, index, all) => all.indexOf(model) === index).map((model) => ({ id: model, label: model }));
    return models.length > 0 ? models : [{ id: DEFAULT_MODEL, label: "Default model" }];
}

async function listAgents() {
    const found = await Promise.all(Object.entries(AGENTS).map(async ([id, agent]) => {
        const command = await findCommand(agent.command);
        if (!command) return null;
        return { id, name: agent.name, models: configuredModels(id), command };
    }));
    return found.filter(Boolean);
}

function readSites() {
    try {
        const sites = JSON.parse(readFileSync(SITES, "utf8"));
        return Array.isArray(sites) ? sites.filter((site) => typeof site === "string") : [];
    } catch {
        return [];
    }
}

function allowSites(addresses) {
    const added = addresses.map((address) => {
        const url = new URL(address);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error(`Not a website address: ${address}`);
        return url.origin;
    });
    for (const folder of [HOME, WORK]) mkdirSync(folder, { recursive: true });
    chmodSync(HOME, 0o700);
    writeFileSync(SITES, JSON.stringify([...new Set([...readSites(), ...added])]), { mode: 0o600 });
    return added;
}

function sendJson(res, status, body) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
}

async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) throw new Error("too large");
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function answer(res, agent, model, prompt, stream = false, cwd = WORK) {
    return new Promise((resolve) => {
        const { args, env } = agent.start(model);
        const child = spawn(agent.command, args, { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
        let failure = "";
        let stderr = "";
        let pending = "";
        let answered = false;
        let output = "";
        let reasoningOutput = "";
        let sawStreamDelta = false;
        const fallbackBlocks = [];
        const chunk = (delta, finishReason = null) => {
            if (!res.headersSent) res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
            res.write(`data: ${JSON.stringify({ id: "lutra", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`);
        };
        const pushPiece = (delta) => {
            if (delta.reasoning) {
                reasoningOutput += delta.reasoning;
                if (stream) chunk({ reasoning_content: delta.reasoning });
            }
            if (delta.text) {
                output += delta.text;
                if (stream) chunk({ content: delta.text });
            }
        };
        const readLine = (line) => {
            let event;
            try { event = JSON.parse(line); } catch { return; }
            const parsed = agent.read(event);
            const { error } = parsed;
            if (error) failure = error;
            if (parsed.__blocks) {
                fallbackBlocks.push(...parsed.__blocks);
                return;
            }
            if (parsed.text || parsed.reasoning) {
                sawStreamDelta = true;
                answered = true;
                pushPiece(parsed);
            }
        };
        res.on("close", () => child.kill());
        child.stdin.on("error", () => {});
        child.stdin.end(prompt);
        child.stdout.setEncoding("utf8").on("data", (data) => {
            const lines = (pending + data).split("\n");
            pending = lines.pop();
            lines.forEach(readLine);
        });
        child.stderr.setEncoding("utf8").on("data", (data) => { stderr = (stderr + data).slice(-2000); });
        child.on("error", (error) => { failure = error.message; });
        child.on("close", (code) => {
            readLine(pending);
            if (!sawStreamDelta && fallbackBlocks.length > 0) {
                for (const block of fallbackBlocks) {
                    if (block.text || block.reasoning) answered = true;
                    pushPiece(block);
                }
            }
            resolve();
            if (res.destroyed) return;
            if (code !== 0 || failure || !answered) {
                console.error(`${agent.name}: ${failure || stderr.trim() || `stopped with code ${code}`}`);
                if (res.headersSent) res.destroy();
                else sendJson(res, 502, { error: { message: failure || `${agent.name} gave no answer` } });
                return;
            }
            if (stream) {
                chunk({}, "stop");
                res.end("data: [DONE]\n\n");
            } else {
                res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
                res.end(JSON.stringify({
                    id: "lutra",
                    object: "chat.completion",
                    created: Math.floor(Date.now() / 1000),
                    model,
                    choices: [{
                        index: 0,
                        message: { role: "assistant", content: output, ...(reasoningOutput ? { reasoning_content: reasoningOutput } : {}) },
                        finish_reason: "stop",
                    }],
                }));
            }
        });
    });
}

export function createBridge({ sites, agents, start = answer }) {
    let runs = 0;
    return http.createServer(async (req, res) => {
        const host = (req.headers.host ?? "").replace(/:\d+$/, "");
        if (!["127.0.0.1", "localhost"].includes(host) || !sites().includes(req.headers.origin)) return sendJson(res, 403, { error: { message: "This page is not allowed to use the bridge." } });
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
        res.setHeader("Vary", "Origin");
        if (req.method === "OPTIONS") {
            res.setHeader("Access-Control-Allow-Methods", "GET, POST");
            res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "");
            res.setHeader("Access-Control-Allow-Private-Network", "true");
            res.writeHead(204);
            return res.end();
        }
        try {
            if (req.method === "GET" && req.url === "/v1/agents") {
                return sendJson(res, 200, { agents: (await agents()).map(({ command: _command, ...agent }) => agent) });
            }
            if (req.method !== "POST" || req.url !== "/v1/chat/completions") return sendJson(res, 404, { error: { message: "Not found." } });
            const body = await readBody(req);
            const [, id, model] = String(body.model).match(/^(\w+):(.+)$/) ?? [];
            const available = await agents();
            const listed = available.find((entry) => entry.id === id);
            const agent = listed && AGENTS[id] ? { ...AGENTS[id], command: listed.command } : null;
            if (!agent || !listed?.models.some((entry) => entry.id === model) || !Array.isArray(body.messages)) return sendJson(res, 404, { error: { message: "This agent or model is not available." } });
            if (runs >= MAX_RUNS) return sendJson(res, 429, { error: { message: "Too many answers at once." } });
            runs += 1;
            try { await start(res, agent, model, writePrompt(body.messages), body.stream === true); } finally { runs -= 1; }
        } catch (error) {
            console.error(error.message);
            if (!res.headersSent) sendJson(res, 500, { error: { message: "The bridge could not answer." } });
        }
    });
}

function serve() {
    mkdirSync(WORK, { recursive: true });
    const server = createBridge({ sites: readSites, agents: listAgents });
    server.on("error", (error) => {
        console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is already in use. If that is this bridge, it now allows the new site too.` : error.message);
        process.exit(1);
    });
    return new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
}

export function loginItem({ script, path, port }) {
    const text = (value) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</string>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key>${text(LOGIN_ITEM)}\n<key>ProgramArguments</key><array>${["/usr/bin/env", "node", script, "serve"].map(text).join("")}</array>\n<key>EnvironmentVariables</key><dict><key>PATH</key>${text(path)}<key>LUTRA_BRIDGE_PORT</key>${text(String(port))}</dict>\n<key>RunAtLoad</key><true/>\n<key>KeepAlive</key><true/>\n<key>ThrottleInterval</key><integer>30</integer>\n<key>StandardOutPath</key>${text(LOG)}\n<key>StandardErrorPath</key>${text(LOG)}\n</dict></plist>\n`;
}

const domain = () => `gui/${process.getuid()}`;
const stopLoginItem = () => run("launchctl", ["bootout", `${domain()}/${LOGIN_ITEM}`]).catch(() => {});
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function answers(site) { return fetch(`http://127.0.0.1:${PORT}/`, { headers: { Origin: site } }).then((response) => response.status === 404, () => false); }

/** Resolves to false once nothing answers, or true if something still does after three seconds. */
async function keepsAnswering(site) {
    for (let attempt = 0; attempt < 12; attempt += 1) { if (!(await answers(site))) return false; await wait(250); }
    return answers(site);
}

async function startAtLogin(site) {
    const hadLoginItem = existsSync(LOGIN_FILE);
    await stopLoginItem();
    // The app is already serving, and there is no login item whose exit we need to wait for.
    if (!hadLoginItem && await answers(site)) return "app";
    // Still answering after the login item was stopped: the Kern Bridge app runs the bridge, and starts it at login itself.
    if (hadLoginItem && await keepsAnswering(site)) { rmSync(LOGIN_FILE, { force: true }); return "app"; }
    mkdirSync(dirname(LOGIN_FILE), { recursive: true });
    writeFileSync(LOG, "", { mode: 0o600 });
    writeFileSync(LOGIN_FILE, loginItem({ script: fileURLToPath(import.meta.url), path: process.env.PATH ?? "", port: PORT }));
    for (let attempt = 0; ; attempt += 1) {
        try { await run("launchctl", ["bootstrap", domain(), LOGIN_FILE]); break; }
        catch (error) { if (attempt === 4) throw error; await wait(1000); }
    }
    for (let attempt = 0; attempt < 20; attempt += 1) { if (await answers(site)) return "login"; await wait(250); }
    return null;
}

async function main() {
    const [first, ...others] = process.argv.slice(2);
    if (first === "serve") {
        // The app holds the other end of stdin, so this ends with it even if the app crashes.
        if (others.includes("--with-parent")) process.stdin.on("end", () => process.exit(0)).resume();
        return void (await serve());
    }
    if (first === "remove") {
        if (process.platform === "darwin") await stopLoginItem();
        rmSync(LOGIN_FILE, { force: true });
        const [site] = readSites();
        if (site) await keepsAnswering(site);
        console.log("Lutra bridge is stopped and won't start at login. / 已停止，以后开机也不会启动。");
        return;
    }
    if (first === "allow" && others.length > 0) return void allowSites(others);
    if (!first) { console.error("Usage: node lutra-bridge.mjs https://your-lutra-site"); process.exit(1); }
    const agents = await listAgents();
    if (agents.length === 0) { console.error("No supported local AI CLI was found. Install Codex or Claude Code first."); process.exit(1); }
    const added = allowSites([first, ...others]);
    const startedBy = process.platform === "darwin" ? await startAtLogin(added[0]) : "terminal";
    if (startedBy === "terminal") await serve();
    if (!startedBy) { console.error(`The bridge did not start. Another program may be using port ${PORT}. Details: ${LOG}`); process.exit(1); }
    console.log(`\nLutra is connected to ${agents.map((agent) => agent.name).join(", ")} for ${added.join(", ")}`);
    if (startedBy === "app") console.log("The Kern Bridge app is running it. You can close this window. / 由 Kern Bridge 应用运行，现在可以关闭这个窗口。");
    else console.log(startedBy === "login" ? "It starts by itself at login. You can close this window. / 以后开机会自动启动，现在可以关闭这个窗口。" : "Keep this window open. Press Ctrl+C to stop. / 请保持窗口打开，按 Ctrl+C 停止.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
