// Build feed.xml (RSS 2.0) from the POSTS array embedded in index.html.
// Run from the repo root: node tools/build-feed.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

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

const SITE = "https://rocket-ai-news.github.io/";
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const safeUrl = (u) => { const s = String(u ?? "").trim(); return /^https?:/i.test(s) ? s : "#"; };
const escXml = (s) =>
  String(s ?? "")
    .replace(XML_INVALID, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${String(s ?? "").replace(XML_INVALID, "").replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;

const CAT_KO = {
  summary: "오늘의 AI 요약",
  korea: "국내 AI 소식",
  breaking: "속보",
  justin: "방금 들어온 소식",
  top5: "주간 TOP 5",
  tool: "도구 소개",
};

function pubDate(p) {
  const d = new Date(`${p.date}T${p.time || "00:00"}:00+09:00`);
  return d.toUTCString();
}

function itemBody(p) {
  const parts = [];
  if (p.ko.summary) parts.push(`<p>${escXml(p.ko.summary)}</p>`);
  for (const it of p.ko.items || []) {
    parts.push(`<p><strong>${escXml(it.head)}</strong><br/>${escXml(it.text)}</p>`);
  }
  const srcs = p.ko.sources || [];
  if (srcs.length) {
    parts.push(
      "<p>" +
        srcs
          .map((s) => `<a href="${escXml(safeUrl(s.url))}">${escXml(s.label)}</a>`)
          .join(" · ") +
        "</p>"
    );
  }
  return parts.join("\n");
}

const items = POSTS.map((p) => {
  const guid = `${p.date}-${p.time || "0000"}-${p.id}`;
  return [
    "    <item>",
    `      <title>${escXml(p.ko.title)}</title>`,
    `      <link>${SITE}</link>`,
    `      <guid isPermaLink="false">${escXml(guid)}</guid>`,
    `      <pubDate>${pubDate(p)}</pubDate>`,
    `      <category>${escXml(CAT_KO[p.cat] || p.cat)}</category>`,
    `      <description>${escXml(p.ko.summary || "")}</description>`,
    `      <content:encoded>${cdata(itemBody(p))}</content:encoded>`,
    "    </item>",
  ].join("\n");
});

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Rocket AI 뉴스 🚀</title>
    <link>${SITE}</link>
    <atom:link href="${SITE}feed.xml" rel="self" type="application/rss+xml"/>
    <description>AI 정보를 로켓배송해드리는 로켓AI. 매일 AI 뉴스와 도구 소식을 전해드려요.</description>
    <language>ko</language>
    <lastBuildDate>${pubDate(POSTS[0])}</lastBuildDate>
${items.join("\n")}
  </channel>
</rss>
`;

writeFileSync(join(root, "feed.xml"), feed, "utf8");
console.log(`feed.xml written: ${POSTS.length} items`);
