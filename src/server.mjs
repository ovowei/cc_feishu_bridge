import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import * as feishu from "./feishu.mjs";
import * as claude from "./claude.mjs";
import * as sessions from "./sessions.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf-8"));
const PID_FILE = join(ROOT, "bridge.pid");

const appSecret = process.env.FEISHU_APP_SECRET;
if (!appSecret) {
  console.error("FEISHU_APP_SECRET environment variable is required");
  process.exit(1);
}

const targetOpenId = config.feishu.targetOpenId;
const maxChars = config.claude.maxResponseChars || 3500;

// Initialize Feishu client
feishu.createClient(config.feishu.appId, appSecret);

// Express app for hook endpoints
const app = express();
app.use(express.json({ limit: "1mb" }));

// --- Hook endpoints ---

app.post("/hook/stop", async (req, res) => {
  const data = req.body;
  const sessionId = data.session_id || "";
  const cwd = data.cwd || "";
  const lastMsg = data.last_assistant_message || "";

  const shortId = sessions.addOrUpdate(sessionId, cwd);
  sessions.setCurrent(shortId);
  console.log(`[hook/stop] received: ${sessionId} (#${shortId})`);

  const truncated =
    lastMsg.length > maxChars
      ? lastMsg.slice(0, maxChars) + "\n...[truncated]"
      : lastMsg;

  const text = [
    `[CC #${shortId}] Task completed`,
    `Project: ${cwd}`,
    "---",
    truncated,
    "---",
    `Session: ${sessionId}`,
    "Reply to continue, /to <id> <msg> for specific session, /ls to list.",
  ].join("\n");

  await feishu.sendText(targetOpenId, text);
  res.json({ ok: true });
});

app.post("/hook/notification", async (req, res) => {
  const data = req.body;
  console.log("[hook/notification] received:", data.notification_type);

  const type = data.notification_type || "unknown";
  const message = data.message || "";
  const title = data.title || "Attention needed";

  // Try to find which session this belongs to
  const sessionId = data.session_id || "";
  const info = sessionId ? sessions.getBySessionId(sessionId) : null;
  const tag = info ? `[CC #${info.shortId}]` : "[CC]";

  const text = [`${tag} ${title}`, `Type: ${type}`, message].join("\n");

  await feishu.sendText(targetOpenId, text);
  res.json({ ok: true });
});

app.get("/health", (req, res) => {
  const current = sessions.getCurrent();
  res.json({
    running: true,
    mode: config.mode,
    ccBusy: claude.isRunning(),
    currentSession: current ? `#${current.shortId}` : null,
    sessions: sessions.listAll(),
  });
});

// --- Feishu message handler (full mode) ---

function timeAgo(isoStr) {
  const diff = Date.now() - new Date(isoStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

async function handleFeishuMessage({ text, senderId, messageId }) {
  // Only respond to the configured user
  if (senderId !== targetOpenId) {
    console.log(`[feishu] ignoring message from ${senderId}`);
    return;
  }

  const trimmed = text.trim();
  console.log(`[feishu] received: "${trimmed}"`);

  // Command: /mode [name]
  if (trimmed === "/mode" || trimmed.startsWith("/mode ")) {
    const arg = trimmed.slice(5).trim();
    if (!arg) {
      const modes = claude.listModes();
      const lines = modes.map(
        (m) => `${m === claude.getMode() ? "* " : "  "}${m}`
      );
      await feishu.sendText(
        targetOpenId,
        `Permission mode: ${claude.getMode()}\n\n${lines.join("\n")}\n\nUse /mode <name> to switch.`
      );
    } else if (claude.setMode(arg)) {
      await feishu.sendText(targetOpenId, `Mode switched to: ${arg}`);
    } else {
      await feishu.sendText(
        targetOpenId,
        `Unknown mode "${arg}". Available: ${claude.listModes().join(", ")}`
      );
    }
    return;
  }

  // Command: /status
  if (trimmed === "/status") {
    const current = sessions.getCurrent();
    const status = [
      `Bridge: running (${config.mode} mode)`,
      `CC busy: ${claude.isRunning()}`,
      `Mode: ${claude.getMode()}`,
      `Current: ${current ? `#${current.shortId} (${current.cwd})` : "none"}`,
    ].join("\n");
    await feishu.sendText(targetOpenId, status);
    return;
  }

  // Command: /ls
  if (trimmed === "/ls") {
    const list = sessions.listAll();
    if (list.length === 0) {
      await feishu.sendText(targetOpenId, "No sessions. Use /new to start one.");
      return;
    }
    const lines = ["Sessions:"];
    for (const s of list) {
      const marker = s.isCurrent ? "*" : " ";
      const ago = timeAgo(s.lastActivity);
      const cwdShort = s.cwd ? s.cwd.replace(/^\/Users\/\w+/, "~") : "?";
      lines.push(`${marker} #${s.shortId}  ${cwdShort}  ${ago}`);
    }
    lines.push("", "* = current default. Use /to <id> <msg> or /use <id>.");
    await feishu.sendText(targetOpenId, lines.join("\n"));
    return;
  }

  // Command: /use <id>
  if (trimmed.startsWith("/use")) {
    const id = trimmed.slice(4).trim();
    if (sessions.setCurrent(id)) {
      const s = sessions.getByShortId(id);
      await feishu.sendText(targetOpenId, `Switched to #${id} (${s.cwd})`);
    } else {
      await feishu.sendText(targetOpenId, `Session #${id} not found. Use /ls.`);
    }
    return;
  }

  // Command: /cancel
  if (trimmed === "/cancel") {
    if (claude.isRunning()) {
      claude.cancel();
      await feishu.sendText(targetOpenId, "CC process cancelled.");
    } else {
      await feishu.sendText(targetOpenId, "No CC process running.");
    }
    return;
  }

  // Command: /to <id> <message>
  if (trimmed.startsWith("/to ")) {
    const rest = trimmed.slice(4).trim();
    const spaceIdx = rest.indexOf(" ");
    if (spaceIdx < 1) {
      await feishu.sendText(targetOpenId, "Usage: /to <id> <message>");
      return;
    }
    const id = rest.slice(0, spaceIdx);
    const prompt = rest.slice(spaceIdx + 1).trim();
    const session = sessions.getByShortId(id);
    if (!session) {
      await feishu.sendText(targetOpenId, `Session #${id} not found. Use /ls.`);
      return;
    }
    await runAndReply(prompt, {
      sessionId: session.sessionId,
      cwd: session.cwd,
      shortId: id,
    });
    return;
  }

  // Command: /new [cwd] prompt
  if (trimmed.startsWith("/new")) {
    const rest = trimmed.slice(4).trim();

    // Check if first token is a path
    let cwd = config.claude.defaultCwd;
    let prompt = rest;
    if (rest.startsWith("/") || rest.startsWith("~/")) {
      const spaceIdx = rest.indexOf(" ");
      if (spaceIdx > 0) {
        cwd = rest.slice(0, spaceIdx).replace("~", process.env.HOME || "");
        prompt = rest.slice(spaceIdx + 1).trim();
      }
    }

    if (!prompt) {
      await feishu.sendText(targetOpenId, "Usage: /new [directory] prompt");
      return;
    }

    await runAndReply(prompt, { cwd });
    return;
  }

  // Command: /resume <id> prompt (keep for backward compat)
  if (trimmed.startsWith("/resume")) {
    const parts = trimmed.slice(7).trim().split(/\s+/);
    if (parts.length < 2) {
      await feishu.sendText(
        targetOpenId,
        "Usage: /resume <session-id> prompt"
      );
      return;
    }
    const sessionId = parts[0];
    const prompt = parts.slice(1).join(" ");
    await runAndReply(prompt, { sessionId });
    return;
  }

  // Plain text: continue current session or start new
  if (claude.isRunning()) {
    await feishu.sendText(
      targetOpenId,
      "CC is busy. Wait or send /cancel first."
    );
    return;
  }

  const current = sessions.getCurrent();
  const opts = {};
  if (current) {
    opts.sessionId = current.sessionId;
    opts.cwd = current.cwd;
    opts.shortId = current.shortId;
  }

  await runAndReply(trimmed, opts);
}

async function runAndReply(prompt, opts = {}) {
  const tag = opts.shortId ? `#${opts.shortId}` : "new";

  // Send "working" indicator
  await feishu.sendText(targetOpenId, `[CC ${tag}] Working...`);

  try {
    const result = await claude.run(prompt, opts);

    let shortId = opts.shortId;
    if (result.sessionId) {
      shortId = sessions.addOrUpdate(result.sessionId, opts.cwd);
      sessions.setCurrent(shortId);
    }

    const label = shortId ? `#${shortId}` : "";
    const output = result.result || "(no output)";
    const truncated =
      output.length > maxChars
        ? output.slice(0, maxChars) + "\n...[truncated]"
        : output;

    const errorTag = result.error ? " ERROR" : "";

    await feishu.sendText(
      targetOpenId,
      `[CC ${label}${errorTag}]\n${truncated}`
    );
  } catch (err) {
    await feishu.sendText(targetOpenId, `[CC] Error: ${err.message}`);
  }
}

// --- Start ---

const port = config.bridge.port || 19199;

app.listen(port, "127.0.0.1", () => {
  console.log(`[bridge] HTTP server listening on 127.0.0.1:${port}`);

  // Write PID file
  writeFileSync(PID_FILE, String(process.pid));

  // Start Feishu WS in full mode
  if (config.mode === "full") {
    console.log("[bridge] Starting Feishu WebSocket (full mode)");
    feishu.startReceiving(handleFeishuMessage);
  } else {
    console.log("[bridge] notify-only mode, no Feishu WS");
  }

  console.log(`[bridge] mode=${config.mode}, pid=${process.pid}`);
});

// Graceful shutdown
function cleanup() {
  console.log("[bridge] shutting down...");
  try {
    unlinkSync(PID_FILE);
  } catch {}
  feishu.stopReceiving();
  process.exit(0);
}

process.on("SIGTERM", cleanup);
process.on("SIGINT", cleanup);
