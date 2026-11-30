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

// Builds a sync loadText serving a synthetic non-circular {import:...} chain
// i1 -> i2 -> ... -> i<depth>, each file defining one list "l".
function chainLoadText(spec) {
  const re = new RegExp(`^${spec.prefix}(\\d+)$`);
  return (name) => {
    const m = typeof name === "string" ? name.match(re) : null;
    if (!m) return null;
    const n = Number(m[1]);
    return n >= spec.depth ? "l\n  x" : `{import:${spec.prefix}${n + 1}}\nl\n  x`;
  };
}

for (const vector of vectors) {
  test(`vector: ${vector.id}`, () => {
    const rng = engine.mulberry32(vector.seed >>> 0);
    const loadText = vector.loadText
      ? (name) => (Object.prototype.hasOwnProperty.call(vector.loadText, name) ? vector.loadText[name] : null)
      : vector.loadTextChain
        ? chainLoadText(vector.loadTextChain)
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
        if (vector.expect.fields) {
          for (const [key, value] of Object.entries(vector.expect.fields)) {
            assert.deepEqual(err[key], value, `error field ${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(err[key])}`);
          }
        }
        if (vector.expect.maxMessageLength) {
          assert.ok(
            err.message.length <= vector.expect.maxMessageLength,
            `message length ${err.message.length} exceeds bound ${vector.expect.maxMessageLength}`,
          );
        }
        if (vector.expect.maxFieldLength) {
          for (const [field, bound] of Object.entries(vector.expect.maxFieldLength)) {
            const value = err[field];
            assert.ok(
              value == null || String(value).length <= bound,
              `field ${field} length ${value == null ? "null" : String(value).length} exceeds bound ${bound}`,
            );
          }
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

test("deep-nesting error messages stay bounded (no unbounded echo)", () => {
  const rhs = `[${"(".repeat(500)}1${")".repeat(500)}]`;
  assert.throws(
    () => engine.generate({ lhs: "x\n  y", rhs }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.ParseError, `expected ParseError, got ${err && err.constructor.name}`);
      assert.ok(err.message.length < 200, `error message length ${err.message.length} must stay bounded`);
      return true;
    },
  );
});

test("deep non-circular import chain raises a typed error, never RangeError", () => {
  const loadText = chainLoadText({ prefix: "i", depth: 5000 });
  assert.throws(
    () => engine.generate({ lhs: "{import:i1}", rhs: "[i1.l]" }, { rng: engine.mulberry32(1), loadText }),
    (err) => {
      assert.ok(err instanceof engine.LoadError, `expected LoadError, got ${err && err.constructor.name}`);
      assert.ok(!(err instanceof RangeError), "RangeError must never escape generate()");
      return true;
    },
  );
});

test("M9: 3MB identifier in brackets -> UndefinedReference with bounded message", () => {
  const rhs = `[${"x".repeat(3_000_000)}]`;
  assert.throws(
    () => engine.generate({ lhs: "a\n  y", rhs }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.UndefinedReference, `expected UndefinedReference, got ${err && err.constructor.name}`);
      assert.ok(err.message.length <= 4200, `message length ${err.message.length} must be bounded (raw echo would be ~3MB)`);
      return true;
    },
  );
});

test("M10: 2MB self-referencing list header -> typed ParseError with bounded message and fields", () => {
  const name = "n".repeat(2_000_000);
  const lhs = `${name}\n  [${name}]`;
  assert.throws(
    () => engine.generate({ lhs, rhs: `[${name}]` }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.ParseError, `expected ParseError, got ${err && err.constructor.name}`);
      assert.ok(err.message.includes("list header too long"), `message should name the construct: ${err.message}`);
      assert.ok(err.message.length <= 4200, `message length ${err.message.length} must be bounded (raw echo would be ~2MB)`);
      assert.ok(!err.list || err.list.length <= 250, `err.list length ${err.list && err.list.length} must be bounded`);
      return true;
    },
  );
});

test("M9: loadText throwing a 2MB message -> LoadError with bounded message", () => {
  const loadText = () => {
    throw new Error("E".repeat(2_000_000));
  };
  assert.throws(
    () => engine.generate({ lhs: "{import:x}", rhs: "y" }, { rng: engine.mulberry32(1), loadText }),
    (err) => {
      assert.ok(err instanceof engine.LoadError, `expected LoadError, got ${err && err.constructor.name}`);
      assert.ok(err.message.length <= 4200, `message length ${err.message.length} must be bounded (raw host message would be ~2MB)`);
      return true;
    },
  );
});

test("M10: simulated include page write stays bounded for a 3MB list header", () => {
  // Mirrors the include's catch block (capText at 80 for fields, 4096 for the message).
  const capText = (value, max = 80) => {
    const s = String(value);
    return s.length > max ? `${s.slice(0, max)}… (${s.length} chars total)` : s;
  };
  const name = "h".repeat(3_000_000);
  let pageWrite = null;
  try {
    engine.generate({ lhs: `${name}\n  x`, rhs: "y" }, { rng: engine.mulberry32(1) });
  } catch (err) {
    const loc = [];
    if (err.file) loc.push(capText(err.file));
    if (err.list) loc.push(`list ${capText(err.list)}`);
    if (err.line != null) loc.push(`line ${err.line}`);
    const where = loc.length > 0 ? ` at ${loc.join(" ")}` : "";
    const rawMessage = err.message ? String(err.message) : String(err);
    pageWrite = `${err.name}: ${capText(rawMessage, 4096)}${where}`;
  }
  assert.ok(pageWrite !== null, "expected a typed error");
  assert.ok(pageWrite.length <= 4300, `simulated page write ${pageWrite.length} chars must stay bounded (raw write would be ~3MB)`);
});
