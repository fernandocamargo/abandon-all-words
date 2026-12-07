#!/usr/bin/env node
import { main } from "../dist/src/cli.js";

process.exitCode = await main({
  allowLegacyProbeOptions: true,
  argv: process.argv.slice(2),
  programName: "abandon-all-words",
});
