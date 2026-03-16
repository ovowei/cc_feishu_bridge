import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const configPath = join(__dirname, "..", "config.json");
const config = JSON.parse(readFileSync(configPath, "utf-8"));

let currentProcess = null;

const MODES = {
  bypass: "bypassPermissions",
  plan: "plan",
  "accept-edit": "acceptEdits",
  auto: "auto",
};
const MODE_NAMES = Object.keys(MODES);

let currentMode = "bypass"; // default

export function getMode() {
  return currentMode;
}

export function setMode(mode) {
  if (!MODES[mode]) return false;
  currentMode = mode;
  return true;
}

export function listModes() {
  return MODE_NAMES;
}

export function isRunning() {
  return currentProcess !== null;
}

export function cancel() {
  if (currentProcess) {
    currentProcess.kill("SIGTERM");
    setTimeout(() => {
      if (currentProcess) currentProcess.kill("SIGKILL");
    }, 5000);
  }
}

export function run(prompt, opts = {}) {
  if (currentProcess) {
    return Promise.reject(new Error("CC is busy"));
  }

  return new Promise((resolve) => {
    const args = [];

    if (opts.continue) {
      args.push("--continue");
    } else if (opts.sessionId) {
      args.push("--resume", opts.sessionId);
    }

    args.push("-p", prompt);
    args.push("--output-format", "json");
    args.push("--allowedTools", config.claude.allowedTools);
    args.push("--permission-mode", MODES[currentMode]);

    const cwd = opts.cwd || config.claude.defaultCwd;
    const binary = config.claude.binary;
    const timeoutMs = config.claude.timeoutMs || 600000;

    console.log(`[claude] spawning: ${binary} ${args.join(" ")}`);
    console.log(`[claude] cwd: ${cwd}`);

    const proc = spawn(binary, args, {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    currentProcess = proc;
    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (d) => {
      stdout += d;
    });
    proc.stderr.on("data", (d) => {
      stderr += d;
    });

    const timer = setTimeout(() => {
      console.log("[claude] process timed out, killing");
      proc.kill("SIGTERM");
      setTimeout(() => {
        if (currentProcess === proc) proc.kill("SIGKILL");
      }, 5000);
    }, timeoutMs);

    proc.on("close", (code) => {
      clearTimeout(timer);
      currentProcess = null;

      console.log(`[claude] process exited with code ${code}`);

      try {
        const parsed = JSON.parse(stdout);
        resolve({
          result: parsed.result || "",
          sessionId: parsed.session_id || null,
          usage: parsed.usage || null,
          error: false,
        });
      } catch {
        resolve({
          result: stdout || stderr || `Process exited with code ${code}`,
          sessionId: null,
          usage: null,
          error: true,
        });
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      currentProcess = null;
      resolve({
        result: `Failed to start claude: ${err.message}`,
        sessionId: null,
        usage: null,
        error: true,
      });
    });
  });
}
