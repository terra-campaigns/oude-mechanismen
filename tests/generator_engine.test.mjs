// Vector-driven contract tests for the local perchance-style generator
// engine (design 008, issue #134). Run with: node --test tests/generator_engine.test.mjs
//
// Each vector in tests/fixtures/generator_vectors.json is rendered with
// mulberry32 at the vector's seed; success vectors must match byte-for-byte
// and error vectors must raise the specified engine error class.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as engine from "../js/oude-generator.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { vectors } = JSON.parse(readFileSync(join(here, "fixtures", "generator_vectors.json"), "utf8"));

assert.ok(Array.isArray(vectors) && vectors.length > 0, "vectors fixture must contain vectors");

for (const vector of vectors) {
  test(`vector: ${vector.id}`, () => {
    const rng = engine.mulberry32(vector.seed >>> 0);
    const loadText = vector.loadText
      ? (name) => (Object.prototype.hasOwnProperty.call(vector.loadText, name) ? vector.loadText[name] : null)
      : undefined;
    const run = () => engine.generate({ lhs: vector.lhs, rhs: vector.rhs }, { rng, loadText });
    if (vector.expect.type === "ok") {
      assert.strictEqual(run(), vector.expect.output);
    } else {
      assert.throws(run, (err) => {
        assert.ok(
          err instanceof engine[vector.expect.class],
          `expected ${vector.expect.class} but got ${err && err.constructor ? err.constructor.name : typeof err}: ${err && err.message}`,
        );
        if (vector.expect.messageContains) {
          assert.ok(
            err.message.includes(vector.expect.messageContains),
            `message ${JSON.stringify(err.message)} must contain ${JSON.stringify(vector.expect.messageContains)}`,
          );
        }
        return true;
      });
    }
  });
}

test("engine module exposes the contract surface", () => {
  for (const name of ["parseLists", "generate", "mulberry32"]) {
    assert.equal(typeof engine[name], "function", `missing export ${name}`);
  }
  for (const name of ["ParseError", "UndefinedReference", "CircularImport", "CycleError", "RenderBudgetExceeded", "LoadError"]) {
    assert.equal(typeof engine[name], "function", `missing error class ${name}`);
    assert.ok(new engine[name]("x") instanceof Error);
  }
});

test("ParseError carries file, list, and line", () => {
  let caught = null;
  try {
    engine.parseLists("w\n  x ^nope", "gen_lhs.md");
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof engine.ParseError);
  assert.equal(caught.file, "gen_lhs.md");
  assert.equal(caught.list, "w");
  assert.equal(caught.line, 2);
});

test("generate requires a host-injected rng", () => {
  assert.throws(
    () => engine.generate({ lhs: "a\n  x", rhs: "[a]" }, {}),
    (err) => err instanceof engine.LoadError,
  );
});
