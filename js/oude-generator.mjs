// Oude Mechanismen — local perchance-style generator engine (design 008).
//
// Host-agnostic ES module: no DOM, process, or fs access at import time and
// no eval anywhere. Hosts inject the RNG (see mulberry32) via generate()
// options and may inject a loadText function for {import:...} resolution.
// The parser fails closed: any construct outside the supported subset raises
// a typed ParseError naming the construct, file, list, and line. The input is
// a generator pair: lhs (the left-hand side, i.e. the list definitions) and
// rhs (the right-hand side, i.e. the output template).

// Error text and structured fields are echoed to vault pages, so cap both
// message length and field length: the 1 MB output budget must not be
// bypassable through error text, whichever class is thrown.
const MAX_ERROR_MESSAGE_CHARS = 4096;
const MAX_NAME_CHARS = 200; // list-header / import-spec length cap (fail-closed)
const MAX_SNIPPET_CHARS = 80;

function truncate(value, max) {
  return typeof value === "string" && value.length > max
    ? `${value.slice(0, max)}… (${value.length} chars total)`
    : value;
}

export class ParseError extends Error {
  constructor(message, details = {}) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "ParseError";
    this.file = truncate(details.file ?? null, MAX_NAME_CHARS);
    this.list = truncate(details.list ?? null, MAX_NAME_CHARS);
    this.line = details.line ?? null;
    this.construct = details.construct ?? null;
  }
}

export class UndefinedReference extends Error {
  constructor(message) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "UndefinedReference";
  }
}

export class CircularImport extends Error {
  constructor(message) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "CircularImport";
  }
}

export class CycleError extends Error {
  constructor(message) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "CycleError";
  }
}

export class RenderBudgetExceeded extends Error {
  constructor(message) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "RenderBudgetExceeded";
  }
}

export class LoadError extends Error {
  constructor(message, details = {}) {
    super(truncate(message, MAX_ERROR_MESSAGE_CHARS));
    this.name = "LoadError";
    this.file = truncate(details.file ?? null, MAX_NAME_CHARS);
  }
}

const MAX_DEPTH = 64;
const MAX_EXPANSIONS = 10000;
const MAX_OUTPUT_CHARS = 1048576; // 1 MiB of rendered text
const MAX_EXPR_DEPTH = 128; // recursive-descent expression nesting limit
const MAX_TEXT_DEPTH = 256; // template ({a|…} / attribute) nesting limit
const MAX_IMPORT_DEPTH = 64; // {import:...} chain length limit
const MAX_WEIGHT = 1e6;
const HEADER_RE = /^[A-Za-z0-9_][A-Za-z0-9_.\-]*$/;
const IMPORT_RE = /^\{import:([^}]+)\}$/;
const WEIGHT_RE = /^(.*?)\s*\^(\S*)\s*$/;
const NUMBER_RE = /^\d+(\.\d+)?$/;
const DICE_RE = /^\s*(-?\d+)\s*-\s*(-?\d+)\s*$/;
const SAFE_IMPORT_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-/]*$/;
const METHODS = new Set(["selectOne", "selectUnique", "joinItems", "upperCase"]);

// Seeded PRNG (not cryptographic — fine for dice, never for security).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Parses the left-hand side (LHS) list-definition text into { file, lists, imports }. Items are indented by
// exactly two spaces (tabs are rejected); deeper lines are sub-list
// attributes ("attr = value") of the preceding item; a trailing ^n sets the
// item weight (default 1, ^0 allowed, all-zero lists fall back to uniform).
export function parseLists(lhsText, file = "lhs") {
  if (typeof lhsText !== "string") {
    throw new ParseError("parseLists() expects the list-definition (LHS) text as a string", { file });
  }
  const lists = new Map();
  const imports = [];
  let current = null;
  let currentItem = null;
  const lines = lhsText.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    if (raw.trim() === "") continue;
    if (raw.includes("\t")) {
      throw new ParseError("tabs are rejected; indent with exactly two spaces", {
        file, list: current ? current.name : null, line: lineNo, construct: "indentation",
      });
    }
    const indent = raw.length - raw.replace(/^ +/, "").length;
    const text = raw.slice(indent);
    if (indent === 0) {
      currentItem = null;
      const imp = text.match(IMPORT_RE);
      if (imp) {
        imports.push({ file: imp[1].trim(), line: lineNo });
        continue;
      }
      if (!HEADER_RE.test(text)) {
        throw new ParseError(`unrecognised list header ${truncate(JSON.stringify(text), MAX_SNIPPET_CHARS)}`, {
          file, line: lineNo, construct: "list header",
        });
      }
      if (text.length > MAX_NAME_CHARS) {
        throw new ParseError(`list header too long: ${text.length} chars (limit ${MAX_NAME_CHARS})`, {
          file, line: lineNo, construct: "list header",
        });
      }
      if (lists.has(text)) {
        throw new ParseError(`duplicate list ${truncate(JSON.stringify(text), MAX_SNIPPET_CHARS)}`, {
          file, list: text, line: lineNo, construct: "list header",
        });
      }
      current = { name: text, file, line: lineNo, items: [], alias: null };
      lists.set(text, current);
      continue;
    }
    if (!current) {
      throw new ParseError("item appears before any list header", {
        file, line: lineNo, construct: "item",
      });
    }
    if (indent === 2) {
      let body = text;
      let weight = 1;
      const wm = text.match(WEIGHT_RE);
      if (wm) {
        body = wm[1].trimEnd();
        const wraw = wm[2];
        if (!NUMBER_RE.test(wraw)) {
          throw new ParseError(`invalid weight ^${wraw}: expected a non-negative number`, {
            file, list: current.name, line: lineNo, construct: "weight",
          });
        }
        weight = Number(wraw);
        if (weight > MAX_WEIGHT) {
          throw new ParseError(`weight ^${wraw} exceeds the 10^6 limit`, {
            file, list: current.name, line: lineNo, construct: "weight",
          });
        }
      }
      currentItem = { text: body, weight, attrs: new Map(), line: lineNo, list: current.name, file };
      current.items.push(currentItem);
      continue;
    }
    if (indent > 2) {
      if (!currentItem) {
        throw new ParseError("attribute line appears before any item", {
          file, list: current.name, line: lineNo, construct: "attribute",
        });
      }
      const am = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]*)$/);
      if (!am) {
        throw new ParseError(`invalid attribute line ${JSON.stringify(text)}: expected "attr = value"`, {
          file, list: current.name, line: lineNo, construct: "attribute",
        });
      }
      currentItem.attrs.set(am[1], am[2]);
      continue;
    }
    throw new ParseError(`invalid indentation of ${indent} space(s): items use exactly two spaces`, {
      file, list: current.name, line: lineNo, construct: "indentation",
    });
  }
  for (const list of lists.values()) {
    if (list.items.length === 0) {
      throw new ParseError(`list ${JSON.stringify(list.name)} has no items`, {
        file: list.file, list: list.name, line: list.line, construct: "list",
      });
    }
    if (list.items.every((item) => item.weight === 0)) {
      // All-zero list: fall back to a uniform draw.
      for (const item of list.items) item.weight = 1;
    }
  }
  return { file, lists, imports };
}

function isSafeImportSpec(spec) {
  if (typeof spec !== "string" || spec.length === 0 || spec.length > MAX_NAME_CHARS) return false;
  if (spec.includes("..")) return false;
  if (!SAFE_IMPORT_RE.test(spec)) return false;
  return spec.split("/").every((seg) => seg !== "" && !seg.startsWith(".") && !seg.startsWith("_"));
}

// Walker alias method: O(n) build, O(1) weighted draws.
function buildAlias(weights) {
  const n = weights.length;
  const prob = new Array(n).fill(1);
  const alias = new Array(n).fill(0);
  if (n <= 1) return { n, prob, alias };
  const total = weights.reduce((acc, w) => acc + w, 0);
  const scaled = weights.map((w) => (total > 0 ? (w * n) / total : 1));
  const small = [];
  const large = [];
  scaled.forEach((s, i) => (s < 1 ? small : large).push(i));
  while (small.length > 0 && large.length > 0) {
    const s = small.pop();
    const l = large.pop();
    prob[s] = scaled[s];
    alias[s] = l;
    scaled[l] = scaled[l] + scaled[s] - 1;
    if (scaled[l] < 1) small.push(l);
    else large.push(l);
  }
  return { n, prob, alias };
}

function drawIndex(alias, rng) {
  const i = Math.min(alias.n - 1, Math.floor(rng() * alias.n));
  return rng() < alias.prob[i] ? i : alias.alias[i];
}

function countExpansion(ctx) {
  ctx.expansions += 1;
  if (ctx.expansions > MAX_EXPANSIONS) {
    throw new RenderBudgetExceeded(`expansion budget exceeded: more than ${MAX_EXPANSIONS} expansions`);
  }
}

function isEscaped(text, index) {
  let backslashes = 0;
  for (let k = index - 1; k >= 0 && text[k] === "\\"; k--) backslashes++;
  return backslashes % 2 === 1;
}

// Quote tracking applies only inside [...] expression brackets; inside {...}
// alternation prose apostrophes and quotes are plain text, while nested [...]
// spans are skipped as bracket expressions so embedded quotes/braces never leak.
function findMatching(text, start, open, close) {
  const trackQuotes = open === "[";
  let depth = 0;
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote && !isEscaped(text, i)) quote = null;
      continue;
    }
    if (trackQuotes && (c === '"' || c === "'")) { quote = c; continue; }
    if (!trackQuotes && c === "[") {
      const end = findMatching(text, i, "[", "]");
      if (end >= 0) { i = end; continue; }
    }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTop(s, sep, respectQuotes = true) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === quote && !isEscaped(s, i)) quote = null;
      continue;
    }
    if (respectQuotes && (c === '"' || c === "'")) { quote = c; cur += c; continue; }
    if (!respectQuotes && c === "[") {
      const end = findMatching(s, i, "[", "]");
      if (end >= 0) { cur += s.slice(i, end + 1); i = end; continue; }
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (c === sep && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

function currentList(ctx) {
  return ctx.path.length > 0 ? ctx.path[ctx.path.length - 1] : null;
}

// Builds a render-phase ParseError carrying file/list/line from the context
// (line = the line of the list item currently being expanded, when known).
function renderError(ctx, message, construct) {
  const activeFile = ctx.files && ctx.files.length > 0 ? ctx.files[ctx.files.length - 1] : null;
  return new ParseError(message, {
    construct,
    file: activeFile ?? ctx.file ?? null,
    list: currentList(ctx),
    line: ctx.lines && ctx.lines.length > 0 ? ctx.lines[ctx.lines.length - 1] : null,
  });
}

// Single left-to-right pass over template text; inserted text (list items,
// alternation branches) is re-evaluated recursively. The output budget is
// checked per appended chunk.
function evalText(text, ctx) {
  ctx.textDepth += 1;
  if (ctx.textDepth > MAX_TEXT_DEPTH) {
    ctx.textDepth -= 1;
    throw renderError(ctx, `template nesting deeper than ${MAX_TEXT_DEPTH} levels`, "template nesting");
  }
  try {
    return evalTextBody(text, ctx);
  } finally {
    ctx.textDepth -= 1;
  }
}

function evalTextBody(text, ctx) {
  let out = "";
  let i = 0;
  const n = text.length;
  const append = (chunk) => {
    out += chunk;
    if (out.length > MAX_OUTPUT_CHARS) {
      throw new RenderBudgetExceeded(`output budget exceeded: more than ${MAX_OUTPUT_CHARS} characters (1 MB)`);
    }
  };
  while (i < n) {
    const ch = text[i];
    if (ch === "{" || ch === "[") {
      const close = ch === "{" ? "}" : "]";
      const end = findMatching(text, i, ch, close);
      if (end < 0) {
        throw renderError(ctx, `unbalanced "${ch}" in text`, ch === "{" ? "brace expression" : "bracket expression");
      }
      const inner = text.slice(i + 1, end);
      if (ch === "{") append(evalBraces(inner, ctx));
      else append(renderValue(evalBracket(inner, ctx), ctx));
      i = end + 1;
      continue;
    }
    let j = i;
    while (j < n && text[j] !== "{" && text[j] !== "[") j++;
    append(text.slice(i, j));
    i = j;
  }
  return out;
}

// {a-b} integer dice ranges are evaluated lazily; {a|b} is alternation.
function evalBraces(inner, ctx) {
  const dice = inner.match(DICE_RE);
  if (dice) {
    countExpansion(ctx);
    const lo = Number(dice[1]);
    const hi = Number(dice[2]);
    if (lo > hi) {
      throw renderError(ctx, `reversed dice range {${truncate(inner.trim(), MAX_SNIPPET_CHARS)}}: ${lo} is greater than ${hi}`, "dice range");
    }
    return String(lo + Math.min(hi - lo, Math.floor(ctx.rng() * (hi - lo + 1))));
  }
  const parts = splitTop(inner, "|", false);
  if (parts.length > 1) {
    countExpansion(ctx);
    const idx = Math.min(parts.length - 1, Math.floor(ctx.rng() * parts.length));
    return evalText(parts[idx], ctx);
  }
  throw renderError(ctx, `unrecognised construct {${truncate(inner.trim(), MAX_SNIPPET_CHARS)}}`, "brace expression");
}

// [ ... ] — comma sequences are evaluated in order and the last value wins;
// "var = expr" assigns into the per-render scope.
function evalBracket(inner, ctx) {
  const parts = splitTop(inner, ",");
  let last;
  for (const part of parts) last = evalPart(part, ctx);
  return last;
}

function evalPart(part, ctx) {
  const src = part.trim();
  const assign = src.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)([\s\S]*)$/);
  if (assign) {
    const value = materialise(evalExpr(assign[2], ctx), ctx);
    ctx.vars.set(assign[1], value);
    return value;
  }
  return evalExpr(src, ctx);
}

function materialise(v, ctx) {
  return v && v.kind === "list" ? expandList(v.name, ctx) : v;
}

function expandItem(list, item, ctx) {
  ctx.path.push(list.name);
  ctx.lines.push(item.line);
  ctx.files.push(item.file ?? null);
  try {
    const text = evalText(item.text, ctx);
    return { kind: "item", text, attrs: item.attrs, list: list.name, line: item.line, file: item.file ?? null };
  } finally {
    ctx.path.pop();
    ctx.lines.pop();
    ctx.files.pop();
  }
}

function guardPath(name, ctx) {
  if (ctx.path.includes(name)) {
    throw new CycleError(`reference cycle detected: ${truncate([...ctx.path, name].join(" -> "), MAX_SNIPPET_CHARS)}`);
  }
  if (ctx.path.length >= MAX_DEPTH) {
    throw new CycleError(`reference depth limit of ${MAX_DEPTH} exceeded at [${truncate(name, MAX_SNIPPET_CHARS)}]`);
  }
}

function expandList(name, ctx) {
  guardPath(name, ctx);
  countExpansion(ctx);
  const list = ctx.lists.get(name);
  if (!list) throw new UndefinedReference(`undefined reference [${truncate(name, MAX_SNIPPET_CHARS)}]`);
  if (!list.alias) list.alias = buildAlias(list.items.map((it) => it.weight));
  const item = list.items[drawIndex(list.alias, ctx.rng)];
  return expandItem(list, item, ctx);
}

// .selectUnique(n): weighted partial Fisher–Yates over the item order.
function selectUnique(name, n, ctx) {
  guardPath(name, ctx);
  const list = ctx.lists.get(name);
  if (!list) throw new UndefinedReference(`undefined reference [${truncate(name, MAX_SNIPPET_CHARS)}]`);
  const size = list.items.length;
  if (!Number.isInteger(n) || n <= 0 || n > size) {
    throw renderError(ctx, `.selectUnique(n) on [${truncate(name, MAX_SNIPPET_CHARS)}] requires an integer 1 <= n <= ${size}, got ${String(n)}`, "selectUnique");
  }
  const order = list.items.map((_, i) => i);
  const picked = [];
  for (let i = 0; i < n; i++) {
    countExpansion(ctx);
    const remaining = order.slice(i);
    const alias = buildAlias(remaining.map((p) => list.items[p].weight));
    const j = drawIndex(alias, ctx.rng);
    const chosen = remaining[j];
    order[i + j] = order[i];
    order[i] = chosen;
    picked.push(chosen);
  }
  return picked.map((p) => expandItem(list, list.items[p], ctx));
}

function attributeAccess(v, name, ctx) {
  const val = materialise(v, ctx);
  if (val && val.kind === "item") {
    if (!val.attrs.has(name)) {
      throw new UndefinedReference(`attribute .${truncate(name, MAX_SNIPPET_CHARS)} is not defined on the item drawn from [${truncate(val.list, MAX_SNIPPET_CHARS)}]`);
    }
    // Attribute values are re-evaluated on access; count the expansion and
    // guard the path so a self-referencing attribute raises a typed error
    // instead of exhausting the call stack.
    const attrPath = `${val.list}.${name}`;
    countExpansion(ctx);
    guardPath(attrPath, ctx);
    ctx.path.push(attrPath);
    ctx.lines.push(val.line ?? null);
    ctx.files.push(val.file ?? null);
    try {
      return evalText(val.attrs.get(name), ctx);
    } finally {
      ctx.path.pop();
      ctx.lines.pop();
      ctx.files.pop();
    }
  }
  throw renderError(ctx, `.${name} attribute access requires an assigned list item`, "attribute access");
}

function toNumber(v, ctx) {
  const val = materialise(v, ctx);
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const num = Number(val);
    if (val.trim() === "" || Number.isNaN(num)) {
      throw renderError(ctx, `cannot use ${truncate(JSON.stringify(val), MAX_SNIPPET_CHARS)} as a number`, "arithmetic");
    }
    return num;
  }
  if (val && val.kind === "item") return toNumber(val.text, ctx);
  throw renderError(ctx, "arithmetic operand is not numeric", "arithmetic");
}

// Hand-rolled arithmetic — never eval; division by zero is a typed error.
function arith(left, op, right, ctx) {
  const a = toNumber(left, ctx);
  const b = toNumber(right, ctx);
  if (op === "+") return a + b;
  if (op === "-") return a - b;
  if (op === "*") return a * b;
  if (b === 0) throw renderError(ctx, "division by zero", "arithmetic");
  return a / b;
}

function renderValue(v, ctx) {
  const val = materialise(v, ctx);
  if (val === null || val === undefined) return "";
  if (typeof val === "number") return String(val);
  if (typeof val === "string") return val;
  if (Array.isArray(val)) return val.map((x) => renderValue(x, ctx)).join(", ");
  if (val.kind === "item") return val.text;
  throw renderError(ctx, "value cannot be rendered", "value");
}

// Recursive-descent parser for bracket expressions: + - * / with the usual
// precedence, parentheses, numbers, strings, list references, variables,
// method calls, and attribute access.
class ExprParser {
  constructor(src, ctx) {
    this.src = src;
    this.ctx = ctx;
    this.pos = 0;
    this.depth = 0;
  }

  skipWs() {
    while (this.pos < this.src.length && /\s/.test(this.src[this.pos])) this.pos++;
  }

  peek() {
    return this.src[this.pos];
  }

  fail(message, construct = "expression") {
    throw renderError(this.ctx, `${message} in [${truncate(this.src.trim(), MAX_SNIPPET_CHARS)}]`, construct);
  }

  parseExpr() {
    this.depth += 1;
    if (this.depth > MAX_EXPR_DEPTH) {
      this.depth -= 1;
      throw renderError(this.ctx, `expression nesting deeper than ${MAX_EXPR_DEPTH} levels in [${truncate(this.src.trim(), MAX_SNIPPET_CHARS)}]`, "expression nesting");
    }
    try {
      return this.parseAddSub();
    } finally {
      this.depth -= 1;
    }
  }

  parseAddSub() {
    let left = this.parseMulDiv();
    for (;;) {
      this.skipWs();
      const op = this.peek();
      if (op === "+" || op === "-") {
        this.pos++;
        left = arith(left, op, this.parseMulDiv(), this.ctx);
      } else {
        return left;
      }
    }
  }

  parseMulDiv() {
    let left = this.parseUnary();
    for (;;) {
      this.skipWs();
      const op = this.peek();
      if (op === "*" || op === "/") {
        this.pos++;
        left = arith(left, op, this.parseUnary(), this.ctx);
      } else {
        return left;
      }
    }
  }

  parseUnary() {
    this.skipWs();
    if (this.peek() === "-") {
      this.pos++;
      return arith(0, "-", this.parseUnary(), this.ctx);
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let v = this.parsePrimary();
    for (;;) {
      if (this.peek() !== ".") return v;
      const save = this.pos;
      this.pos++;
      const name = this.readIdent();
      if (!name) {
        this.pos = save;
        this.fail('expected a method or attribute name after "."');
      }
      if (METHODS.has(name)) v = this.applyMethod(v, name);
      else v = attributeAccess(v, name, this.ctx);
    }
  }

  readIdent() {
    const m = this.src.slice(this.pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (!m) return null;
    this.pos += m[0].length;
    return m[0];
  }

  readNumber() {
    const m = this.src.slice(this.pos).match(/^\d+(\.\d+)?/);
    if (!m) this.fail("expected a number");
    this.pos += m[0].length;
    return Number(m[0]);
  }

  readString() {
    const quote = this.src[this.pos];
    let j = this.pos + 1;
    let out = "";
    while (j < this.src.length) {
      const c = this.src[j];
      if (c === "\\" && j + 1 < this.src.length) {
        out += this.src[j + 1];
        j += 2;
        continue;
      }
      if (c === quote) {
        this.pos = j + 1;
        return out;
      }
      out += c;
      j++;
    }
    this.fail("unterminated string literal");
  }

  // Matches a known list or namespaced import reference (including hyphenated
  // or digit-leading headers accepted by HEADER_RE / SAFE_IMPORT_RE) before
  // falling back to numeric literals or subtraction.
  matchListRef() {
    const m = this.src.slice(this.pos).match(/^[A-Za-z0-9_][A-Za-z0-9_.\-]*/);
    if (!m) return null;
    let candidate = m[0];
    while (candidate.length > 0) {
      if (this.ctx.lists.has(candidate)) {
        this.pos += candidate.length;
        return { kind: "list", name: candidate };
      }
      const dot = candidate.lastIndexOf(".");
      if (dot <= 0) break;
      candidate = candidate.slice(0, dot);
    }
    return null;
  }

  parsePrimary() {
    this.skipWs();
    const c = this.peek();
    if (c === undefined) this.fail("unexpected end of expression");
    if (c === "(") {
      this.pos++;
      const v = this.parseExpr();
      this.skipWs();
      if (this.peek() !== ")") this.fail('expected ")"');
      this.pos++;
      return v;
    }
    if (c === '"' || c === "'") return this.readString();
    const knownList = this.matchListRef();
    if (knownList) return knownList;
    if (/[0-9]/.test(c)) return this.readNumber();
    if (/[A-Za-z_]/.test(c)) {
      const segments = [this.readIdent()];
      for (;;) {
        if (this.peek() !== ".") break;
        const save = this.pos;
        this.pos++;
        const seg = this.readIdent();
        if (!seg || METHODS.has(seg)) {
          this.pos = save;
          break;
        }
        segments.push(seg);
      }
      const dotted = segments.join(".");
      if (this.ctx.lists.has(dotted)) return { kind: "list", name: dotted };
      if (segments.length > 1 && this.ctx.vars.has(segments[0])) {
        let v = this.ctx.vars.get(segments[0]);
        for (const seg of segments.slice(1)) v = attributeAccess(v, seg, this.ctx);
        return v;
      }
      if (this.ctx.vars.has(dotted)) return this.ctx.vars.get(dotted);
      throw new UndefinedReference(`undefined reference [${truncate(dotted, MAX_SNIPPET_CHARS)}]`);
    }
    this.fail(`unexpected character ${JSON.stringify(c)}`);
  }

  applyMethod(v, name) {
    if (name === "selectOne") {
      if (v && v.kind === "list") return expandList(v.name, this.ctx);
      this.fail(".selectOne applies to a list reference", "method");
    }
    if (name === "selectUnique") {
      this.skipWs();
      if (this.peek() !== "(") this.fail('expected "(" after .selectUnique', "method");
      this.pos++;
      const n = toNumber(this.parseExpr(), this.ctx);
      this.skipWs();
      if (this.peek() !== ")") this.fail('expected ")" after .selectUnique argument', "method");
      this.pos++;
      if (v && v.kind === "list") return selectUnique(v.name, n, this.ctx);
      this.fail(".selectUnique applies to a list reference", "method");
    }
    const val = materialise(v, this.ctx);
    if (name === "joinItems") {
      this.skipWs();
      if (this.peek() !== "(") this.fail('expected "(" after .joinItems', "method");
      this.pos++;
      const sep = renderValue(this.parseExpr(), this.ctx);
      this.skipWs();
      if (this.peek() !== ")") this.fail('expected ")" after .joinItems argument', "method");
      this.pos++;
      if (!Array.isArray(val)) this.fail(".joinItems applies to a list of items", "method");
      let total = 0;
      const parts = val.map((x, idx) => {
        const rendered = renderValue(x, this.ctx);
        total += rendered.length + (idx > 0 ? sep.length : 0);
        if (total > MAX_OUTPUT_CHARS) {
          throw new RenderBudgetExceeded(`output budget exceeded: more than ${MAX_OUTPUT_CHARS} characters (1 MB)`);
        }
        return rendered;
      });
      return parts.join(sep);
    }
    if (name === "upperCase") {
      return renderValue(val, this.ctx).toUpperCase();
    }
    this.fail(`unknown method .${name}`, "method");
  }
}

function evalExpr(src, ctx) {
  const parser = new ExprParser(src, ctx);
  const value = parser.parseExpr();
  parser.skipWs();
  if (parser.pos < parser.src.length) {
    parser.fail(`unexpected trailing input ${truncate(JSON.stringify(parser.src.slice(parser.pos)), MAX_SNIPPET_CHARS)}`);
  }
  return value;
}

// {import:file} merges the imported lists under a namespace prefix
// ("file.listname"); traversal specs are rejected, import cycles raise
// CircularImport, and diamond imports deduplicate via visited.
function resolveImports(node, ctx, loadText, path, visited = new Set()) {
  if (path.length > MAX_IMPORT_DEPTH) {
    throw new LoadError(`import chain deeper than ${MAX_IMPORT_DEPTH} levels (reached ${truncate(path[path.length - 1], MAX_SNIPPET_CHARS)})`, {
      file: path[path.length - 1] ?? null,
    });
  }
  for (const imp of node.imports) {
    if (!isSafeImportSpec(imp.file)) {
      throw new LoadError(`unsafe import {import:${truncate(imp.file, MAX_SNIPPET_CHARS)}}: traversal, absolute, and hidden paths are rejected`);
    }
    if (path.includes(imp.file)) {
      throw new CircularImport(`circular import detected: ${truncate([...path, imp.file].join(" -> "), MAX_SNIPPET_CHARS)}`);
    }
    if (visited.has(imp.file)) continue;
    if (typeof loadText !== "function") {
      throw new LoadError(`cannot resolve {import:${truncate(imp.file, MAX_SNIPPET_CHARS)}}: no loadText function was provided`);
    }
    let text;
    try {
      text = loadText(imp.file);
    } catch (err) {
      throw new LoadError(`failed to load {import:${truncate(imp.file, MAX_SNIPPET_CHARS)}}: ${truncate(err && err.message ? err.message : String(err), MAX_SNIPPET_CHARS)}`);
    }
    if (typeof text !== "string") {
      throw new LoadError(`{import:${truncate(imp.file, MAX_SNIPPET_CHARS)}} did not resolve to text`);
    }
    visited.add(imp.file);
    const child = parseLists(text, imp.file);
    const ns = `${imp.file.replace(/\//g, "_")}.`;
    for (const [name, list] of child.lists) {
      const merged = ns + name;
      if (ctx.lists.has(merged)) {
        throw new ParseError(`duplicate list ${truncate(JSON.stringify(merged), MAX_SNIPPET_CHARS)} after {import:${truncate(imp.file, MAX_SNIPPET_CHARS)}}`, {
          file: imp.file, list: merged, line: imp.line, construct: "import",
        });
      }
      ctx.lists.set(merged, { ...list, name: merged });
    }
    resolveImports(child, ctx, loadText, [...path, imp.file], visited);
  }
}

export function generate(input, options = {}) {
  if (!input || typeof input !== "object") {
    throw new ParseError("generate() expects an object with lhs (list definitions) and rhs (output template)");
  }
  const { lhs, rhs } = input;
  const rng = options.rng;
  if (typeof rng !== "function") {
    throw new LoadError("generate() requires a host-injected rng() function returning [0, 1)");
  }
  const parsed = typeof lhs === "string" ? parseLists(lhs, options.file || "lhs") : lhs;
  if (!parsed || !(parsed.lists instanceof Map)) {
    throw new ParseError("generate() expects lhs as list-definition text or parseLists() output");
  }
  const rhsText = typeof rhs === "string" ? rhs : "";
  const ctx = {
    rng,
    file: parsed.file || options.file || "lhs",
    lists: new Map(parsed.lists),
    vars: new Map(), // per-render scope, reset on every generate() call
    path: [], // reference path stack for cycle detection
    lines: [], // line of the item being expanded, parallel to path
    files: [], // source file of the item being expanded, parallel to path
    expansions: 0,
    textDepth: 0,
  };
  // Every failure must stay typed: convert a stack overflow from pathologically
  // deep nesting (templates, expressions, or {import:...} chains) into a
  // ParseError instead of leaking a RangeError to hosts.
  try {
    resolveImports(parsed, ctx, options.loadText, [parsed.file || "lhs"]);
    ctx.file = options.rhsFile || "rhs";
    return evalText(rhsText, ctx);
  } catch (err) {
    if (err instanceof RangeError) {
      throw new ParseError("template, expression, or import nesting exceeded the supported depth", {
        construct: "nesting", file: ctx.file, list: currentList(ctx),
      });
    }
    throw err;
  }
}
