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

test("RHS ParseError attributes file to rhsFile instead of lhs", () => {
  assert.throws(
    () => engine.generate({ lhs: "a\n  ok", rhs: "{9-2}" }, { rng: engine.mulberry32(1), file: "sample_lhs.md", rhsFile: "sample_rhs.md" }),
    (err) => {
      assert.ok(err instanceof engine.ParseError);
      assert.equal(err.file, "sample_rhs.md");
      assert.equal(err.list, null);
      return true;
    },
  );
});

test("escaped backslash before closing quote inside [...] expression parses cleanly", () => {
  const out = engine.generate({ lhs: "a\n  ok", rhs: '["foo\\\\"]' }, { rng: engine.mulberry32(1) });
  assert.equal(out, "foo\\");
});

test("generate requires a host-injected rng", () => {
  assert.throws(
    () => engine.generate({ lhs: "a\n  x", rhs: "[a]" }, {}),
    (err) => err instanceof engine.LoadError,
  );
});

test("dice draw clamps to hi when the host rng violates the [0,1) contract", () => {
  const out = engine.generate({ lhs: "x\n  y", rhs: "{1-6}" }, { rng: () => 1.0 });
  assert.equal(out, "6");
});

test("deep expression parens raise typed ParseError with bounded message", () => {
  const rhs = `[${"(".repeat(200)}1${")".repeat(200)}]`;
  assert.throws(
    () => engine.generate({ lhs: "x\n  y", rhs }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.ParseError, `expected ParseError, got ${err && err.constructor.name}`);
      assert.ok(err.message.includes("nesting"));
      assert.ok(err.message.length < 200, `error message length ${err.message.length} must stay bounded`);
      return true;
    },
  );
});

test("deep template alternation exercises MAX_TEXT_DEPTH (256) cleanly", () => {
  const rhs = `${"{a|".repeat(300)}x${"}".repeat(300)}`;
  assert.throws(
    () => engine.generate({ lhs: "x\n  y", rhs }, { rng: () => 0.9 }),
    (err) => {
      assert.ok(err instanceof engine.ParseError, `expected ParseError, got ${err && err.constructor.name}`);
      assert.ok(err.message.includes("template nesting"), `unexpected message: ${err.message}`);
      return true;
    },
  );
});

test("deep non-circular import chain raises LoadError, never RangeError", () => {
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

test("diamond import DAG resolves in linear time without duplicate-list or exponential blowup", () => {
  const depth = 30;
  const files = {};
  for (let i = 0; i < depth; i++) {
    files[`d${i}`] = `{import:d${i + 1}a}\n{import:d${i + 1}b}\n`;
    files[`d${i + 1}a`] = i + 1 < depth ? `{import:d${i + 1}}\n` : "v\n  leaf\n";
    files[`d${i + 1}b`] = i + 1 < depth ? `{import:d${i + 1}}\n` : "v\n  leaf\n";
  }
  const out = engine.generate(
    { lhs: "{import:d0}\nmain\n  [d30a.v]", rhs: "[main]" },
    { rng: engine.mulberry32(1), loadText: (n) => files[n] ?? null },
  );
  assert.equal(out, "leaf");
});

test("3MB identifier in brackets -> UndefinedReference with bounded message", () => {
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

test("huge import spec -> LoadError with bounded message", () => {
  const lhs = `{import:${"a".repeat(5000)}}`;
  assert.throws(
    () => engine.generate({ lhs, rhs: "x" }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.LoadError, `expected LoadError, got ${err && err.constructor.name}`);
      assert.ok(err.message.length <= 4200, `message length ${err.message.length} must be bounded`);
      return true;
    },
  );
});

test("list-header 200-char accepted and 201-char / 2MB rejected with bounded message and fields", () => {
  const okName = "n".repeat(200);
  assert.throws(
    () => engine.generate({ lhs: `${okName}\n  x{y\n`, rhs: `[${okName}]` }, { rng: engine.mulberry32(1) }),
    (err) => {
      assert.ok(err instanceof engine.ParseError);
      assert.equal(err.file, "lhs");
      assert.equal(err.line, 2);
      assert.equal(err.list.length, 200);
      return true;
    },
  );
  for (const len of [201, 2_000_000]) {
    const badName = "n".repeat(len);
    assert.throws(
      () => engine.generate({ lhs: `${badName}\n  [${badName}]`, rhs: `[${badName}]` }, { rng: engine.mulberry32(1) }),
      (err) => {
        assert.ok(err instanceof engine.ParseError, `expected ParseError, got ${err && err.constructor.name}`);
        assert.ok(err.message.includes("list header too long"), `message should name the construct: ${err.message}`);
        assert.ok(err.message.length <= 4200, `message length ${err.message.length} must be bounded`);
        assert.ok(!err.list || err.list.length <= 250, `err.list length ${err.list && err.list.length} must be bounded`);
        return true;
      },
    );
  }
});

test("loadText throwing a 2MB message -> LoadError with bounded message", () => {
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

test("joinItems respects MAX_OUTPUT_CHARS budget", () => {
  const big = "x".repeat(600_000);
  assert.throws(
    () => engine.generate({ lhs: `a\n  ${big}\n  ${big}\n`, rhs: "[a.selectUnique(2).joinItems('-')]" }, { rng: engine.mulberry32(1) }),
    (err) => err instanceof engine.RenderBudgetExceeded,
  );
});
