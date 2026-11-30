// Oude Mechanismen — local perchance-style generator engine (design 008).
//
// Host-agnostic ES module: no DOM, process, or fs access at import time and
// no eval anywhere. Hosts inject the RNG (see mulberry32) via generate()
// options and may inject a loadText function for {import:...} resolution.
// The parser fails closed: any construct outside the supported subset raises
// a typed ParseError naming the construct, file, list, and line. The input is
// a generator pair: lhs (the left-hand side, i.e. the list definitions) and
// rhs (the right-hand side, i.e. the output template).

// Error text is echoed to vault pages, so every engine error class caps its
// message length: the 1 MB output budget must not be bypassable through
// error text, whichever class is thrown.
const MAX_ERROR_MESSAGE_CHARS = 4096;
const MAX_NAME_CHARS = 200; // list-header / import-spec length cap (fail-closed)

function capMessage(message) {
  return typeof message === "string" && message.length > MAX_ERROR_MESSAGE_CHARS
    ? `${message.slice(0, MAX_ERROR_MESSAGE_CHARS)}… (${message.length} chars total)`
    : message;
}

// Structured error fields (file/list) are echoed to vault pages too, so cap
// them as well: the 1 MB output budget must not be bypassable through them.
function capField(value) {
  return typeof value === "string" && value.length > MAX_NAME_CHARS
    ? `${value.slice(0, MAX_NAME_CHARS)}… (${value.length} chars total)`
    : value;
}

export class ParseError extends Error {
  constructor(message, details = {}) {
    super(capMessage(message));
    this.name = "ParseError";
    this.file = capField(details.file ?? null);
    this.list = capField(details.list ?? null);
    this.line = details.line ?? null;
    this.construct = details.construct ?? null;
  }
}

export class UndefinedReference extends Error {
  constructor(message) {
    super(capMessage(message));
    this.name = "UndefinedReference";
  }
}

export class CircularImport extends Error {
  constructor(message) {
    super(capMessage(message));
    this.name = "CircularImport";
  }
}

export class CycleError extends Error {
  constructor(message) {
    super(capMessage(message));
    this.name = "CycleError";
  }
}

export class RenderBudgetExceeded extends Error {
  constructor(message) {
    super(capMessage(message));
    this.name = "RenderBudgetExceeded";
  }
}

export class LoadError extends Error {
  constructor(message, details = {}) {
    super(capMessage(message));
    this.name = "LoadError";
    this.file = capField(details.file ?? null);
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
const WEIGHT_RE = /^(.*?)\s*\^(\S*)$/;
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
        throw new ParseError(`unrecognised list header ${snippet(JSON.stringify(text))}`, {
          file, line: lineNo, construct: "list header",
        });
      }
      if (text.length > MAX_NAME_CHARS) {
        throw new ParseError(`list header too long: ${text.length} chars (limit ${MAX_NAME_CHARS})`, {
          file, line: lineNo, construct: "list header",
        });
      }
      if (lists.has(text)) {
        throw new ParseError(`duplicate list ${snippet(JSON.stringify(text))}`, {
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
  if (typeof spec !== "string" || spec.length === 0 || spec.length > 200) return false;
  if (spec.includes("\\") || spec.startsWith("/") || spec.includes("..")) return false;
  if (!SAFE_IMPORT_RE.test(spec)) return false;
  return spec.split("/").every((seg) => seg !== "" && seg !== "." && seg !== ".."
    && !seg.startsWith(".") && !seg.startsWith("_"));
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

function findMatching(text, start, open, close) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote && text[i - 1] !== "\\") quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTop(s, sep) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === quote && s[i - 1] !== "\\") quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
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

// Truncates an echoed source snippet so error messages stay bounded.
function snippet(s, max = 80) {
  return s.length > max ? `${s.slice(0, max)}… (${s.length} chars total)` : s;
}

// Builds a render-phase ParseError carrying file/list/line from the context
// (line = the line of the list item currently being expanded, when known).
function renderError(ctx, message, construct) {
  return new ParseError(message, {
    construct,
    file: ctx.file ?? null,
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
      throw renderError(ctx, `reversed dice range {${snippet(inner.trim())}}: ${lo} is greater than ${hi}`, "dice range");
    }
    return String(lo + Math.floor(ctx.rng() * (hi - lo + 1)));
  }
  const parts = splitTop(inner, "|");
  if (parts.length > 1) {
    countExpansion(ctx);
    return evalText(parts[Math.floor(ctx.rng() * parts.length)], ctx);
  }
  throw renderError(ctx, `unrecognised construct {${snippet(inner.trim())}}`, "brace expression");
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
  try {
    const text = evalText(item.text, ctx);
    return { kind: "item", text, attrs: item.attrs, list: list.name, line: item.line };
  } finally {
    ctx.path.pop();
    ctx.lines.pop();
  }
}

function guardPath(name, ctx) {
  if (ctx.path.includes(name)) {
    throw new CycleError(`reference cycle detected: ${snippet([...ctx.path, name].join(" -> "))}`);
  }
  if (ctx.path.length >= MAX_DEPTH) {
    throw new CycleError(`reference depth limit of ${MAX_DEPTH} exceeded at [${snippet(name)}]`);
  }
}

function expandList(name, ctx) {
  guardPath(name, ctx);
  countExpansion(ctx);
  const list = ctx.lists.get(name);
  if (!list) throw new UndefinedReference(`undefined reference [${snippet(name)}]`);
  if (!list.alias) list.alias = buildAlias(list.items.map((it) => it.weight));
  const item = list.items[drawIndex(list.alias, ctx.rng)];
  return expandItem(list, item, ctx);
}

// .selectUnique(n): weighted partial Fisher–Yates over the item order.
function selectUnique(name, n, ctx) {
  guardPath(name, ctx);
  const list = ctx.lists.get(name);
  if (!list) throw new UndefinedReference(`undefined reference [${snippet(name)}]`);
  const size = list.items.length;
  if (!Number.isInteger(n) || n <= 0 || n > size) {
    throw renderError(ctx, `.selectUnique(n) on [${name}] requires an integer 1 <= n <= ${size}, got ${String(n)}`, "selectUnique");
  }
  const order = list.items.map((_, i) => i);
  const picked = [];
  for (let i = 0; i < n; i++) {
    countExpansion(ctx);
    const remaining = order.slice(i);
    const alias = buildAlias(remaining.map((p) => list.items[p].weight));
    const j = drawIndex(alias, ctx.rng);
    const chosen = remaining[j];
    const chosenPos = order.indexOf(chosen);
    order[chosenPos] = order[i];
    order[i] = chosen;
    picked.push(chosen);
  }
  return picked.map((p) => expandItem(list, list.items[p], ctx));
}

function attributeAccess(v, name, ctx) {
  const val = materialise(v, ctx);
  if (val && val.kind === "item") {
    if (!val.attrs.has(name)) {
      throw new UndefinedReference(`attribute .${snippet(name)} is not defined on the item drawn from [${snippet(val.list)}]`);
    }
    // Attribute values are re-evaluated on access; count the expansion and
    // guard the path so a self-referencing attribute raises a typed error
    // instead of exhausting the call stack.
    const attrPath = `${val.list}.${name}`;
    countExpansion(ctx);
    guardPath(attrPath, ctx);
    ctx.path.push(attrPath);
    ctx.lines.push(val.line ?? null);
    try {
      return evalText(val.attrs.get(name), ctx);
    } finally {
      ctx.path.pop();
      ctx.lines.pop();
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
      throw renderError(ctx, `cannot use ${snippet(JSON.stringify(val))} as a number`, "arithmetic");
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
    throw renderError(this.ctx, `${message} in [${snippet(this.src.trim())}]`, construct);
  }

  parseExpr() {
    this.depth += 1;
    if (this.depth > MAX_EXPR_DEPTH) {
      this.depth -= 1;
      throw renderError(this.ctx, `expression nesting deeper than ${MAX_EXPR_DEPTH} levels in [${snippet(this.src.trim())}]`, "expression nesting");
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
      throw new UndefinedReference(`undefined reference [${snippet(dotted)}]`);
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
      return val.map((x) => renderValue(x, this.ctx)).join(sep);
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
    parser.fail(`unexpected trailing input ${snippet(JSON.stringify(parser.src.slice(parser.pos)))}`);
  }
  return value;
}

// {import:file} merges the imported lists under a namespace prefix
// ("file.listname"); traversal specs are rejected and import cycles raise
// CircularImport.
function resolveImports(node, ctx, loadText, path) {
  if (path.length > MAX_IMPORT_DEPTH) {
    throw new LoadError(`import chain deeper than ${MAX_IMPORT_DEPTH} levels (reached ${snippet(path[path.length - 1])})`, {
      file: path[path.length - 1] ?? null,
    });
  }
  for (const imp of node.imports) {
    if (!isSafeImportSpec(imp.file)) {
      throw new LoadError(`unsafe import {import:${snippet(imp.file)}}: traversal, absolute, and hidden paths are rejected`);
    }
    if (path.includes(imp.file)) {
      throw new CircularImport(`circular import detected: ${snippet([...path, imp.file].join(" -> "))}`);
    }
    if (typeof loadText !== "function") {
      throw new LoadError(`cannot resolve {import:${snippet(imp.file)}}: no loadText function was provided`);
    }
    let text;
    try {
      text = loadText(imp.file);
    } catch (err) {
      throw new LoadError(`failed to load {import:${snippet(imp.file)}}: ${snippet(err && err.message ? err.message : String(err))}`);
    }
    if (typeof text !== "string") {
      throw new LoadError(`{import:${snippet(imp.file)}} did not resolve to text`);
    }
    const child = parseLists(text, imp.file);
    const ns = `${imp.file.replace(/\//g, "_")}.`;
    for (const [name, list] of child.lists) {
      const merged = ns + name;
      if (ctx.lists.has(merged)) {
        throw new ParseError(`duplicate list ${snippet(JSON.stringify(merged))} after {import:${snippet(imp.file)}}`, {
          file: imp.file, list: merged, line: imp.line, construct: "import",
        });
      }
      ctx.lists.set(merged, { ...list, name: merged });
    }
    resolveImports(child, ctx, loadText, [...path, imp.file]);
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
    expansions: 0,
    textDepth: 0,
  };
  // Every failure must stay typed: convert a stack overflow from pathologically
  // deep nesting (templates, expressions, or {import:...} chains) into a
  // ParseError instead of leaking a RangeError to hosts.
  try {
    resolveImports(parsed, ctx, options.loadText, [parsed.file || "lhs"]);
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
