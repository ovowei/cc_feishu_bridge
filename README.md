# CC Feishu Bridge

A bridge between [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI and [Feishu (飞书)](https://www.feishu.cn/) bot, enabling you to interact with Claude Code sessions from Feishu messages.

## Features

- **Bidirectional messaging** — Send prompts from Feishu, receive Claude Code responses back
- **Multi-session management** — Run multiple Claude Code sessions with short IDs (`#1`, `#2`, ...)
- **Permission mode switching** — Switch between `bypass`, `plan`, `accept-edit`, and `auto` modes from Feishu
- **Hook-based notifications** — Receive task completion and permission prompt notifications in Feishu
- **Session routing** — Send messages to specific sessions or a default one

## Architecture

```
Feishu App (WebSocket) <──> Bridge Server <──> Claude Code CLI (subprocess)
                              │
                     Hook endpoints (/hook/stop, /hook/notification)
```

- The bridge connects to Feishu via the official SDK's WebSocket long connection
- Claude Code is spawned as a child process with `-p` (prompt mode) and `--output-format json`
- Claude Code hooks POST to the bridge's HTTP endpoints on task completion and permission prompts

## Prerequisites

- Node.js >= 18
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI installed
- A Feishu self-built app with:
  - Bot capability enabled
  - `im:message` and `im:message.receive_v1` event subscribed
  - Long connection (长连接) mode enabled for event subscription

## Setup

1. **Clone and install dependencies**

```bash
git clone https://github.com/ovowei/cc_feishu_bridge.git
cd cc_feishu_bridge
npm install
```

2. **Create config file**

```bash
cp config.example.json config.json
```

Edit `config.json` with your Feishu app credentials and preferences:

```json
{
  "mode": "full",
  "feishu": {
    "appId": "YOUR_FEISHU_APP_ID",
    "targetOpenId": "YOUR_TARGET_OPEN_ID"
  },
  "bridge": {
    "port": 19199
  },
  "claude": {
    "binary": "claude",
    "defaultCwd": "/Users/you",
    "allowedTools": "Read,Write,Edit,Bash,Glob,Grep",
    "maxResponseChars": 3500,
    "timeoutMs": 600000
  }
}
```

- `targetOpenId` — Your Feishu Open ID (only this user can send commands to the bot)
- `binary` — Path to the Claude Code binary

3. **Install Claude Code hooks**

```bash
node scripts/install-hooks.mjs
```

This registers `on-stop` and `on-notification` hooks in Claude Code's settings, so active sessions send events to the bridge.

4. **Start the bridge**

```bash
FEISHU_APP_SECRET=your_app_secret npm start
```

## Feishu Commands

| Command | Description |
|---------|-------------|
| `/new [directory] prompt` | Start a new Claude Code session |
| `/to <id> message` | Send message to a specific session (e.g. `/to 1 fix the bug`) |
| `/use <id>` | Switch the default session |
| `/ls` | List all sessions |
| `/mode` | Show current permission mode |
| `/mode <name>` | Switch mode (`bypass`, `plan`, `accept-edit`, `auto`) |
| `/status` | Show bridge status |
| `/cancel` | Cancel the running Claude process |
| `/resume <session-id> prompt` | Resume a session by full UUID |
| *(plain text)* | Send to the current default session |

## Permission Modes

| Mode | Behavior |
|------|----------|
| `bypass` | Skip all permission checks (default) |
| `plan` | Claude only plans, does not execute |
| `accept-edit` | Auto-accept file edits, prompt for other actions |
| `auto` | Claude Code's auto mode |

## Uninstall Hooks

```bash
node scripts/uninstall-hooks.mjs
```

## License

MIT
