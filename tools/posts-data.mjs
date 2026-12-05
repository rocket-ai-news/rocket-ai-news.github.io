// Shared POSTS loader for tools/build-pages.mjs and tools/build-feed.mjs.
// Reads the POSTS array literal from posts-data.js and parses it as data only (nothing is executed).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Category display names (same grouping as the badges in index.html: TABS group name, else the CATS name).
// Both generators use this map and fail on a cat that is not listed here.
export const CAT_NAME = {
  breaking: "속보", justin: "속보",
  daily: "요약", top5: "요약",
  deep: "심층",
  korea: "국내 소식", tool: "도구 소개",
};
export function catName(p) {
  if (!Object.hasOwn(CAT_NAME, p.cat)) throw new Error(`unknown cat for ${p.id}: ${JSON.stringify(p.cat)} (known: ${Object.keys(CAT_NAME).join(", ")})`);
  return CAT_NAME[p.cat];
}

export function loadPosts() {
  const html = readFileSync(join(root, "posts-data.js"), "utf8");
  // Extract the POSTS array literal, respecting string/template-literal state.
  const startMarker = "var POSTS = ";
  const start = html.indexOf(startMarker);
  if (start < 0) throw new Error("POSTS not found");
  let i = html.indexOf("[", start);
  const arrStart = i;
  let depth = 0;
  let state = null; // null | "'" | '"' | '`'
  let esc = false;
  for (; i < html.length; i++) {
    const c = html[i];
    if (state) {
      if (esc) { esc = false; continue; }
      if (c === "\\") { esc = true; continue; }
      if (c === state) state = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") { state = c; continue; }
    if (c === "[") depth++;
    else if (c === "]") { depth--; if (depth === 0) { i++; break; } }
  }
  const literal = html.slice(arrStart, i);
  if (literal.includes("${")) throw new Error("POSTS contains a template expression '${'");
  if (/<\/script/i.test(literal)) throw new Error("POSTS contains '</script'");
  const POSTS = parseLiteral(literal);
  if (!Array.isArray(POSTS) || POSTS.length === 0) throw new Error("POSTS empty");
  return POSTS;

  // Parse the POSTS literal as data only (arrays, objects, '/"/` strings without
  // expressions, numbers, true/false/null). Nothing in it is executed.
  function parseLiteral(src) {
    let pos = 0;
    const fail = (msg) => { throw new Error(`POSTS parse error at ${pos}: ${msg}`); };
    const ws = () => {
      for (;;) {
        while (pos < src.length && /\s/.test(src[pos])) pos++;
        if (src.startsWith("/*", pos)) { const end = src.indexOf("*/", pos + 2); if (end < 0) fail("unterminated comment"); pos = end + 2; }
        else if (src.startsWith("//", pos)) { while (pos < src.length && src[pos] !== "\n") pos++; }
        else return;
      }
    };
    const ESC = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };
    function str() {
      const q = src[pos++];
      let out = "";
      for (;;) {
        if (pos >= src.length) fail("unterminated string");
        const c = src[pos++];
        if (c === q) return out;
        if (c === "\\") {
          const e = src[pos++];
          if (e in ESC && !(e === "0" && /[0-9]/.test(src[pos]))) out += ESC[e];
          else if (e === "x") { out += String.fromCharCode(parseInt(src.slice(pos, pos + 2), 16)); pos += 2; }
          else if (e === "u" && src[pos] === "{") { const end = src.indexOf("}", pos); out += String.fromCodePoint(parseInt(src.slice(pos + 1, end), 16)); pos = end + 1; }
          else if (e === "u") { out += String.fromCharCode(parseInt(src.slice(pos, pos + 4), 16)); pos += 4; }
          else if (e === "\r") { if (src[pos] === "\n") pos++; }
          else if (e === "\n" || e === "\u2028" || e === "\u2029") { /* line continuation */ }
          else if (/[1-9]/.test(e)) fail("octal escape");
          else out += e;
          continue;
        }
        if (q !== "`" && (c === "\n" || c === "\r")) fail("newline in string");
        if (q === "`" && c === "$" && src[pos] === "{") fail("template expression");
        if (q === "`" && c === "\r") { out += "\n"; if (src[pos] === "\n") pos++; continue; }
        out += c;
      }
    }
    function value() {
      ws();
      const c = src[pos];
      if (c === "[") {
        pos++; const arr = [];
        for (;;) { ws(); if (src[pos] === "]") { pos++; return arr; } arr.push(value()); ws(); if (src[pos] === ",") pos++; else if (src[pos] !== "]") fail("expected , or ]"); }
      }
      if (c === "{") {
        pos++; const obj = {};
        for (;;) {
          ws();
          if (src[pos] === "}") { pos++; return obj; }
          let key;
          if (src[pos] === '"' || src[pos] === "'") key = str();
          else { const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(pos, pos + 256)); if (!m) fail("bad key"); key = m[0]; pos += key.length; }
          ws(); if (src[pos++] !== ":") fail("expected :");
          Object.defineProperty(obj, key, { value: value(), enumerable: true, writable: true, configurable: true });
          ws(); if (src[pos] === ",") pos++; else if (src[pos] !== "}") fail("expected , or }");
        }
      }
      if (c === '"' || c === "'" || c === "`") return str();
      const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(src.slice(pos, pos + 64));
      if (!m) fail("unexpected token");
      pos += m[0].length;
      return JSON.parse(m[0]);
    }
    const v = value();
    ws();
    if (pos !== src.length) fail("trailing data");
    return v;
  }
}
