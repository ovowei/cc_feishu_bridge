#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SETTINGS_PATH = join(
  process.env.HOME || "",
  ".claude",
  "settings.json"
);

const HOOK_DIR = join(process.env.HOME || "", "cc-feishu-bridge", "hooks");

const HOOKS_CONFIG = {
  Stop: [
    {
      hooks: [
        {
          type: "command",
          command: `node ${join(HOOK_DIR, "on-stop.mjs")}`,
          timeout: 10,
        },
      ],
    },
  ],
  Notification: [
    {
      hooks: [
        {
          type: "command",
          command: `node ${join(HOOK_DIR, "on-notification.mjs")}`,
          timeout: 10,
        },
      ],
    },
  ],
};

let settings;
try {
  settings = JSON.parse(readFileSync(SETTINGS_PATH, "utf-8"));
} catch {
  settings = {};
}

// Merge hooks without clobbering existing entries
if (!settings.hooks) {
  settings.hooks = {};
}

for (const [event, entries] of Object.entries(HOOKS_CONFIG)) {
  if (!settings.hooks[event]) {
    settings.hooks[event] = [];
  }

  // Remove any existing bridge hooks (identified by path)
  settings.hooks[event] = settings.hooks[event].filter(
    (entry) =>
      !entry.hooks?.some((h) => h.command?.includes("cc-feishu-bridge"))
  );

  // Add new bridge hooks
  settings.hooks[event].push(...entries);
}

writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + "\n");

console.log(`Hooks installed into ${SETTINGS_PATH}`);
console.log("Events: Stop, Notification");
console.log("Restart Claude Code for hooks to take effect.");
