export default {
	title: "Let {client} use your notes?",
	hint: "Only allow this if you just asked an AI tool to connect to Lutra.",
	account: "Account",
	temporary: "Temporary account on this browser",
	noteCount: "Notes: {count}",
	empty: "There are no notes in this account. If yours are in another account, log in to it first.",
	can: "It can",
	canRead: "Search and read all your notes",
	canCreate: "Create new notes",
	cannot: "It cannot change, delete or share your existing notes.",
	privacy: "Notes it reads are sent to the AI service it uses. You can disconnect it in settings at any time.",
	returnsTo: "The connection goes to {host}, not to a tool on this computer.",
	allow: "Allow",
	deny: "Cancel",
	allowed: "Allowed",
	denied: "Not connected",
	close: "You can close this page and go back to your AI tool.",
	invalid: "This connection link does not work",
	invalidHint: "It may be incomplete or too old. Ask your AI tool to connect to Lutra again.",
	failed: "Could not connect. Check your network and try again.",
	setup: "Connect",
	copyTitle: "Let your AI tool use your notes",
	copyDescription: "Copy the text below and send it to the AI tool on your computer. It sets itself up, then you choose Allow in the browser.",
	copy: "Copy for AI",
	copied: "Copied",
	copyFailed: "Could not copy. Select the text below and copy it yourself.",
	scope: "It can search and read notes and create new ones. It cannot change, delete or share existing notes. Notes it reads are sent to the AI service it uses.",
	connected: "Connected tools",
	none: "No tools connected yet.",
	loadFailed: "Could not load connected tools.",
	used: "Connected {created} · Last used {used}",
	disconnect: "Disconnect",
	disconnected: "Disconnected",
	disconnectFailed: "Could not disconnect. Try again.",
	prompt: `Please connect to my Lutra notes.
MCP address: {url} (HTTP, name it lutra)

1. Work out which tool you are and add it the matching way:
   - Claude Code: claude mcp add --transport http --scope user lutra {url}
     To log in on macOS, run: script -q /dev/null claude mcp login lutra (it needs an interactive terminal, and must keep running until I choose Allow)
     On other systems, ask me to run claude mcp login lutra in a terminal myself
   - Codex: codex mcp add lutra --url {url}
     if authorization does not start by itself, run: codex mcp login lutra
   - Other tools: use your own way of adding an MCP server
2. Before logging in, tell me that the browser will open a Lutra page where I need to choose Allow.
3. Tell me whether I need to start a new conversation, and how to try it.`,
};
