#!/usr/bin/env node

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SETTINGS_PATH = join(
  process.env.HOME || "",
  ".claude",
  "settings.json"
);

let settings;
try {
  settings = JSON.parse(readFileSync(SETTINGS_PATH, "utf-8"));
} catch {
  console.log("No settings.json found, nothing to uninstall.");
  process.exit(0);
}

if (!settings.hooks) {
  console.log("No hooks configured, nothing to uninstall.");
  process.exit(0);
}

let removed = 0;

for (const event of Object.keys(settings.hooks)) {
  const before = settings.hooks[event].length;
  settings.hooks[event] = settings.hooks[event].filter(
    (entry) =>
      !entry.hooks?.some((h) => h.command?.includes("cc-feishu-bridge"))
  );
  removed += before - settings.hooks[event].length;

  // Clean up empty arrays
  if (settings.hooks[event].length === 0) {
    delete settings.hooks[event];
  }
}

// Clean up empty hooks object
if (Object.keys(settings.hooks).length === 0) {
  delete settings.hooks;
}

writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2) + "\n");

console.log(`Removed ${removed} hook entries from ${SETTINGS_PATH}`);
console.log("Restart Claude Code for changes to take effect.");
