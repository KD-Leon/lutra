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
	cannot: "It cannot delete or share notes.",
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
	copyTitle: "Let the AI set itself up",
	copyDescription: "Copy a message and send it to your AI tool. It adds Lutra for you.",
	copy: "Copy for AI",
	copied: "Copied",
	copyFailed: "Could not copy. Select the text and copy it yourself.",
	scope: "Connected tools can search, read and create notes. Only those with Edit on can change existing notes, and each change keeps a backup in version history. Notes they read are sent to the AI service they use.",
	connected: "Connected tools",
	none: "No tools connected yet. After you choose Allow in the browser, the tool shows up here.",
	loadFailed: "Could not load connected tools.",
	used: "Connected {created} · Last used {used}",
	disconnect: "Disconnect",
	disconnected: "Disconnected",
	disconnectFailed: "Could not disconnect. Try again.",
	canEdit: "Edit existing notes",
	canEditHint: "Each change keeps a backup in the note's version history.",
	palette: "Connect an AI tool",
	addressHint: "Add this MCP address to your AI tool, then choose Allow on the Lutra page that opens.",
	copyAddress: "Copy address",
	localHint: "This address only works for AI tools on this computer. Cloud services such as ChatGPT need a public HTTPS address.",
	client: "AI tool",
	other: "Other",
	copySetup: "Copy setup",
	openCursor: "Open in Cursor",
	clients: {
		claude: "Run these in a terminal. If login is unavailable, open /mcp in Claude Code and authenticate lutra.",
		codex: "Run this in a terminal. If no page opens, run codex mcp login lutra.",
		cursor: "Open it in Cursor or paste this into mcp.json, then sign in from Cursor's MCP settings.",
		other: "Paste this into the tool's MCP settings, or enter the address above as a remote HTTP server.",
	},
	editShort: "Edit",
	editFor: "Allow {client} to edit notes",
	editOn: "Editing allowed. Reconnect the tool if it does not see the change.",
	editOff: "Editing turned off",
	editFailed: "Could not change this permission. Try again.",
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
