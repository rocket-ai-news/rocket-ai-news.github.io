// Build per-article pages (posts/<id>/index.html), sitemap.xml and robots.txt from the POSTS array
// in posts-data.js. Each page is the full app (index.html shell) with the article's meta tags,
// window.INITIAL_POST set to its id, and the article body pre-rendered inside #detailArticle,
// the container the app's renderDetail() replaces on boot (so the body is shown exactly once).
// Run from anywhere: node tools/build-pages.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import { root, loadPosts, catName } from "./posts-data.mjs";

const POSTS = loadPosts();
const SHELL = readFileSync(join(root, "index.html"), "utf8");

const SITE = "https://rocket-ai-news.github.io/";

const escHtml = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (u) => { const s = String(u ?? "").trim(); return /^https?:/i.test(s) ? s : "#"; };

// Body cleanup: same rules as cleanText/cleanBlocks in index.html (keep the two in sync).
const TAIL_RE = /[ \t,]*(?:(?:자세한 내용은\s*)?댓글에\s*(?:이어서\s*)?풀어드릴게요|(?:(?:full breakdown|deep dive)\s+)?in the replies)\s*👇/gi;
const DROP_LINE_RE = /^(?:출처|Source)\s*:|로켓AI, AI 정보를 로켓배송으로 전해요 🚀|Rocket AI, delivering AI news at rocket speed 🚀|매일 AI 소식 받고 싶으면 팔로우 해주세요|Follow for daily AI news|원글 👇|Original post 👇|^https:\/\/www\.threads\.com\/@_rocket_ai_\/post\/\S+$/i;
// A '요약'/'Summary' block is not a subheading; it is dropped when its text repeats the summary.
const SUMMARY_LABEL = /^(?:요약|Summary)(?: \(Korean only\))?$/;
const normWs = (s) => String(s || "").replace(/\s+/g, " ").trim();
function cleanText(text, title) {
  let lines = String(text || "").split("\n").map((ln) => ln.replace(TAIL_RE, "").replace(/\s+$/, ""));
  lines = lines.filter((ln) => !DROP_LINE_RE.test(ln.trim()));
  let out = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (title != null) {
    const nl = out.indexOf("\n");
    const first = nl < 0 ? out : out.slice(0, nl);
    if (first.trim() === String(title).trim()) out = (nl < 0 ? "" : out.slice(nl + 1)).trim();
  }
  return out;
}
// 첫 블록 본문의 첫 줄이 '[속보] '(영어는 '[Breaking] ') + 제목 또는 제목 자체면 그 줄만 지운다. 정규화한 요약이 제목과 같으면 요약 문단을 그리지 않는다.
function dropTitleLine(text, title) {
  var nl = text.indexOf("\n");
  var first = (nl < 0 ? text : text.slice(0, nl)).trim();
  var t = String(title || "").trim();
  if (first === t || first === "[속보] " + t || first === "[Breaking] " + t) return (nl < 0 ? "" : text.slice(nl + 1)).trim();
  return text;
}
function summaryIsTitle(d) {
  var s = normWs(d.summary).replace(/^\[속보\]\s*/, "").replace(/\s*\[속보\]$/, "");
  return s === normWs(d.title);
}
function cleanBlocks(d) {
  const hasSources = !!(d.sources && d.sources.length);
  const out = [];
  for (const [i, b] of (d.blocks || []).entries()) {
    const label = b.label || "";
    if (hasSources && (label === "원문 댓글" || label === "Source")) continue;
    if (SUMMARY_LABEL.test(label) && normWs(b.text) === normWs(d.summary)) continue;
    let text = cleanText(b.text, /^(?:대표글|Main post)(?: · |$)/.test(label) ? d.title : null);
    if (i === 0) text = dropTitleLine(text, d.title);
    if (text) out.push({ label, text });
  }
  return out;
}
// Label rule from index.html: machine labels are hidden; the part after ' · ' is shown as a subheading.
const MACHINE_LABEL = /^(?:요약|Summary(?: \(Korean only\))?|상세(?: 댓글 \d+[a-z]?)?|Detail(?: \d+[a-z]?)?|대표글|Main post|원문 댓글|Source|(?:심층 )?체인 \d+[a-z]?|(?:Deep dive|Chain) \d+[a-z]?)(?: · (.*))?$/;
function blockHeading(label) {
  const m = MACHINE_LABEL.exec(label || "");
  return m ? (m[1] || "").trim() : (label || "");
}

// Same text as UI.ko.dateLine in index.html.
function dateLine(p) {
  const [y, m, d] = p.date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일 ` + (p.time ? `${p.time} KST` : "· 시각 미기록");
}

// Optional origin_time 'YYYY-MM-DD HH:mm' (KST): same markup as originTag in index.html.
function originTag(p) {
  if (!p.origin_time) return "";
  const [ds, t] = p.origin_time.split(" ");
  const [, m, d] = ds.split("-").map(Number);
  return `<time class="post-origin" datetime="${ds}T${t}+09:00">원문 발행 ${m}월 ${d}일 ${t}</time>`;
}

// Korean detail markup: same structure as renderDetail() in index.html (keep the two in sync).
// The app replaces it with its own render (current language, live share button) on boot.
function detailHtml(p) {
  const d = p.ko;
  const isBreaking = p.cat === "breaking" || p.cat === "justin";
  let html = `<div class="detail-head"><div class="post-head"><span class="cat-label${isBreaking ? " breaking" : ""}">${escHtml(catName(p))}</span>` +
    (d.source ? `<span class="post-source">${escHtml(d.source)}</span>` : "") + originTag(p) + "</div>" +
    `<h2>${escHtml(d.title)}</h2>` +
    `<div class="detail-meta-row"><p class="detail-meta">${escHtml(dateLine(p))}</p>` +
    `<button type="button" class="share-btn" id="shareBtn">공유</button></div>` +
    `<input type="text" class="share-box" id="shareBox" readonly hidden aria-label="공유 링크" />` +
    (d.summary && !summaryIsTitle(d) ? `<p class="detail-summary">${escHtml(d.summary)}</p>` : "") + "</div>";
  if (d.items && d.items.length) {
    html += `<section class="section"><h3>주요 항목</h3><div class="body-block"><ul class="items-list">` +
      d.items.map((it) => `<li><strong>${escHtml(it.head)}</strong> · ${escHtml(it.text)}</li>`).join("") +
      "</ul></div></section>";
  }
  const blocks = cleanBlocks(d);
  if (blocks.length) {
    html += `<section class="section body-sec">` + blocks.map((b) => {
      const h = blockHeading(b.label);
      return `<div class="body-block">${h ? `<div class="blk-label">${escHtml(h)}</div>` : ""}<p>${escHtml(b.text)}</p></div>`;
    }).join("") + "</section>";
  }
  if (d.sources && d.sources.length) {
    html += `<section class="section"><h3>원문 출처</h3><div class="links-list">` +
      d.sources.map((s) => `<a class="ext-link" href="${escHtml(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${escHtml(s.label)} ↗</a>`).join("") +
      "</div></section>";
  }
  return html;
}

// Replace exactly one occurrence of `find` (string or regex) in the shell; fail if the shell changed shape.
function swap(html, find, repl) {
  const n = typeof find === "string" ? html.split(find).length - 1 : (html.match(new RegExp(find.source, "g")) || []).length;
  if (n !== 1) throw new Error(`index.html shell: expected 1 match for ${find}, found ${n}`);
  return html.replace(find, () => repl);
}

function page(p) {
  const d = p.ko;
  const url = `${SITE}posts/${p.id}/`;
  const title = `${d.title} · Rocket AI 뉴스 🚀`; // same as document.title set by route() in index.html
  const desc = d.summary || d.title;
  let h = SHELL;
  h = swap(h, /<title>[^<]*<\/title>/, `<title>${escHtml(title)}</title>`);
  h = swap(h, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escHtml(desc)}" />\n    <link rel="canonical" href="${escHtml(url)}" />`);
  h = swap(h, /<meta property="og:type" content="[^"]*" \/>/, `<meta property="og:type" content="article" />\n    <meta property="og:site_name" content="Rocket AI 뉴스" />\n    <meta property="og:url" content="${escHtml(url)}" />`);
  h = swap(h, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${escHtml(d.title)}" />`);
  h = swap(h, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${escHtml(desc)}" />`);
  h = swap(h, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${escHtml(d.title)}" />`);
  h = swap(h, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${escHtml(desc)}" />`);
  // Relative paths would resolve under /posts/<id>/: make the data script absolute.
  h = swap(h, `<script src="posts-data.js"></script>`, `<script>window.INITIAL_POST = ${JSON.stringify(p.id)};</script>\n    <script src="/posts-data.js"></script>`);
  // Start in the detail view with the pre-rendered article.
  h = swap(h, `<body data-view="list">`, `<body data-view="detail">`);
  h = swap(h, `<div id="listView">`, `<div id="listView" hidden>`);
  h = swap(h, `<div id="detailView" hidden>`, `<div id="detailView">`);
  h = swap(h, `<button class="back-btn" id="backBtn" type="button"></button>`, `<button class="back-btn" id="backBtn" type="button">← 목록으로</button>`);
  h = swap(h, `<article id="detailArticle"></article>`, `<article id="detailArticle">${detailHtml(p)}</article>`);
  const rel = /\s(?:src|href)="(?!https?:|\/|#|data:|mailto:|')[^"]*"/.exec(h); // ' = JS string in the app script
  if (rel) throw new Error(`relative path left in page shell: ${rel[0].trim()}`);
  return h;
}

// Validate all data before touching posts/ (ids become directory names).
const seen = new Set();
for (const p of POSTS) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(p.id || "")) throw new Error(`unsafe post id: ${p.id}`);
  if (seen.has(p.id)) throw new Error(`duplicate post id: ${p.id}`);
  seen.add(p.id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || "")) throw new Error(`bad date for ${p.id}: ${p.date}`);
  if (p.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.time)) throw new Error(`bad time for ${p.id}: ${p.time}`);
  if (p.origin_time != null && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(p.origin_time)) throw new Error(`bad origin_time for ${p.id}: ${p.origin_time}`);
  catName(p);
  const d = p.ko;
  if (!d || typeof d !== "object") throw new Error(`missing ko content: ${p.id}`);
  for (const k of ["blocks", "items", "sources"]) {
    if (d[k] != null && !Array.isArray(d[k])) throw new Error(`ko.${k} is not an array: ${p.id}`);
  }
  for (const s of d.sources || []) {
    if (!/^https?:\/\/\S+$/i.test(String(s && s.url))) throw new Error(`bad source url for ${p.id}: ${s && s.url}`);
  }
}

// posts/ is generated output only: build everything in a temp folder, then swap it in,
// so removed posts do not linger and a failed build leaves the old posts/ untouched.
const postsDir = join(root, "posts");
const tmpDir = join(root, "posts.tmp");
const oldDir = join(root, "posts.old");
rmSync(tmpDir, { recursive: true, force: true });
rmSync(oldDir, { recursive: true, force: true });
try {
  for (const p of POSTS) {
    const dir = join(tmpDir, p.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), page(p), "utf8");
  }
} catch (e) {
  rmSync(tmpDir, { recursive: true, force: true });
  throw e;
}
if (existsSync(postsDir)) renameSync(postsDir, oldDir);
renameSync(tmpDir, postsDir);
rmSync(oldDir, { recursive: true, force: true });

const latest = POSTS.reduce((a, p) => (p.date > a ? p.date : a), "");
const urls = [
  `  <url><loc>${SITE}</loc><lastmod>${latest}</lastmod></url>`,
  ...POSTS.map((p) => `  <url><loc>${SITE}posts/${p.id}/</loc><lastmod>${p.date}</lastmod></url>`),
];
writeFileSync(
  join(root, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
  "utf8"
);
writeFileSync(join(root, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`, "utf8");

console.log(`posts written: ${POSTS.length} pages, sitemap.xml (${urls.length} urls), robots.txt`);
