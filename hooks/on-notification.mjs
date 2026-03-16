#!/usr/bin/env node
import { postToBridge } from "./post-to-bridge.mjs";
postToBridge("/hook/notification").then(() => process.exit(0));
