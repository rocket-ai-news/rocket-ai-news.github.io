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
const POSTS = eval(literal);
if (!Array.isArray(POSTS) || POSTS.length === 0) throw new Error("POSTS empty");

const SITE = "https://rocket-ai-news.github.io/";
const escXml = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${String(s ?? "").replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;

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
          .map((s) => `<a href="${escXml(s.url)}">${escXml(s.label)}</a>`)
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
