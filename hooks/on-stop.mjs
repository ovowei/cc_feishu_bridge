#!/usr/bin/env node
import { postToBridge } from "./post-to-bridge.mjs";
postToBridge("/hook/stop").then(() => process.exit(0));
