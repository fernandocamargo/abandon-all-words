import { normalizeArgv, parseProbeOptions, probeModes } from "@everything-dies/abandon-all-words";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

void test("legacy probe options are normalized into the provisional probe command", () => {
  assert.deepEqual(
    normalizeArgv({
      allowLegacyProbeOptions: true,
      argv: ["--url", "http://example.test"],
    }),
    ["probe", "--url", "http://example.test"],
  );
});

void test("explicit commands are left untouched", () => {
  assert.deepEqual(
    normalizeArgv({
      allowLegacyProbeOptions: true,
      argv: ["probe", "--url", "http://example.test"],
    }),
    ["probe", "--url", "http://example.test"],
  );
});

void test("probe options are validated and coerced at the runtime boundary", () => {
  assert.deepEqual(
    parseProbeOptions({
      headed: true,
      mode: "block",
      out: "tmp",
      settle: "10",
      timeout: "20",
      url: "http://example.test",
    }),
    {
      headed: true,
      mode: "block",
      out: "tmp",
      settle: 10,
      timeout: 20,
      url: "http://example.test",
    },
  );

  assert.deepEqual(probeModes, ["observe", "block"]);
});

void test("the source-path compatibility shim still exposes the probe help", async () => {
  const { stdout } = await execFileAsync(process.execPath, [
    "packages/abandon-all-words/src/cli.mjs",
    "--help",
  ]);

  assert.match(stdout, /Usage: abandon-all-words probe \[options\]/u);
});
