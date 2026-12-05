// Build feed.xml (RSS 2.0) from the POSTS array embedded in index.html.
// Run from the repo root: node tools/build-feed.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { root, loadPosts, catName } from "./posts-data.mjs";

const POSTS = loadPosts();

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

// Validate dates, times and categories before writing anything.
for (const p of POSTS) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || "") || isNaN(Date.parse(`${p.date}T00:00:00+09:00`))) throw new Error(`bad date for ${p.id}: ${p.date}`);
  if (p.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.time)) throw new Error(`bad time for ${p.id}: ${p.time}`);
  if (!p.ko) throw new Error(`missing ko content: ${p.id}`);
  catName(p);
}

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

// Most recent post by date and time (not assuming POSTS[0] is newest).
const latest = POSTS.reduce((a, p) => (`${p.date} ${p.time || "00:00"}` > `${a.date} ${a.time || "00:00"}` ? p : a));

const items = POSTS.map((p) => {
  const url = `${SITE}posts/${encodeURIComponent(p.id)}/`;
  return [
    "    <item>",
    `      <title>${escXml(p.ko.title)}</title>`,
    `      <link>${escXml(url)}</link>`,
    `      <guid isPermaLink="true">${escXml(url)}</guid>`,
    `      <pubDate>${pubDate(p)}</pubDate>`,
    `      <category>${escXml(catName(p))}</category>`,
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
    <lastBuildDate>${pubDate(latest)}</lastBuildDate>
${items.join("\n")}
  </channel>
</rss>
`;

writeFileSync(join(root, "feed.xml"), feed, "utf8");
console.log(`feed.xml written: ${POSTS.length} items`);
