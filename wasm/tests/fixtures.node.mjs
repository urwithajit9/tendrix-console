// P4-T01: the shared fixtures give the same results from JS as from Rust.
// Not a vitest file on purpose: it needs the wasm built first.
//   (cd wasm && wasm-pack build --target nodejs --out-dir pkg/node)
//   node --test wasm/tests/fixtures.node.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const seed = createRequire(import.meta.url)("../pkg/node/seed_wasm.js");
const fixtures = JSON.parse(readFileSync(new URL("fixtures.json", import.meta.url)));

function check(c, run) {
  let got;
  try {
    got = { ok: run() };
  } catch (e) {
    got = { err: String(e) };
  }
  if (c.expect.err !== undefined) {
    assert.ok(got.err?.startsWith(c.expect.err), `${c.name}: got ${JSON.stringify(got)}`);
  } else {
    assert.deepEqual(got, { ok: c.expect.ok }, c.name);
  }
}

const request = (c) => (typeof c.request === "string" ? c.request : JSON.stringify(c.request));
const hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));

for (const [fn, run] of [
  ["validate_zones", (c) => seed.validateZones(request(c)) ?? null],
  ["preview_rules", (c) => JSON.parse(seed.previewRules(request(c)))],
  ["decode_genome", (c) => JSON.parse(seed.decodeGenome(c.kind, hex(c.hex)))],
]) {
  test(`${fn} gives the shared results`, () => {
    assert.ok(fixtures[fn].length > 0);
    for (const c of fixtures[fn]) check(c, () => run(c));
  });
}
