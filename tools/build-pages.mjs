// Build static per-article pages (posts/<id>/index.html), sitemap.xml and robots.txt
// from the POSTS array embedded in index.html. Pages read without JavaScript (only the share button needs it).
// Run from anywhere: node tools/build-pages.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

// POSTS parsing below is the same data-only parser as tools/build-feed.mjs (nothing is executed).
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
const OG_IMAGE = SITE + "assets/og.png";
const PRETENDARD = `<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css" integrity="sha384-2nNKoOPayicGa+aRguOQuiZP+RqQ4G3jalfDeOgftkKD7zBM2gJXTwcFqCZltdv0" crossorigin="anonymous" />`;

const escHtml = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (u) => { const s = String(u ?? "").trim(); return /^https?:/i.test(s) ? s : "#"; };

// Category display name: same grouping as the badges in index.html (TABS groups, else the category name).
const CAT_NAME = {
  breaking: "속보", justin: "속보",
  daily: "요약", top5: "요약",
  deep: "심층",
  korea: "국내 소식", tool: "도구 소개",
};

// Body cleanup: same rules as cleanText/cleanBlocks in index.html (keep the two in sync).
const TAIL_RE = /[ \t,]*(?:(?:자세한 내용은\s*)?댓글에\s*(?:이어서\s*)?풀어드릴게요|(?:(?:full breakdown|deep dive)\s+)?in the replies)\s*👇/gi;
const DROP_LINE_RE = /^(?:출처|Source)\s*:|로켓AI, AI 정보를 로켓배송으로 전해요 🚀|Rocket AI, delivering AI news at rocket speed 🚀|매일 AI 소식 받고 싶으면 팔로우 해주세요|Follow for daily AI news/i;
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
function cleanBlocks(d) {
  const hasSources = !!(d.sources && d.sources.length);
  const out = [];
  for (const b of d.blocks || []) {
    const label = b.label || "";
    if (hasSources && (label === "원문 댓글" || label === "Source")) continue;
    const text = cleanText(b.text, /^(?:대표글|Main post)(?: · |$)/.test(label) ? d.title : null);
    if (text) out.push({ label, text });
  }
  return out;
}
// Label rule from index.html: machine labels are hidden; the part after ' · ' is shown as a subheading.
const MACHINE_LABEL = /^(?:상세(?: 댓글 \d+[a-z]?)?|Detail(?: \d+[a-z]?)?|대표글|Main post|원문 댓글|Source|(?:심층 )?체인 \d+[a-z]?|(?:Deep dive|Chain) \d+[a-z]?)(?: · (.*))?$/;
function blockHeading(label) {
  const m = MACHINE_LABEL.exec(label || "");
  return m ? (m[1] || "").trim() : (label || "");
}

// Same text as UI.ko.dateLine in index.html.
function dateLine(p) {
  const [y, m, d] = p.date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일 ` + (p.time ? `${p.time} KST` : "· 시각 미기록");
}

// Optional origin_time 'YYYY-MM-DD HH:mm' (KST): same text as originTag in index.html.
function originTag(p) {
  if (!p.origin_time) return "";
  const [ds, t] = p.origin_time.split(" ");
  const [, m, d] = ds.split("-").map(Number);
  return `<time class="post-origin" datetime="${ds}T${t}+09:00">원문 발행 ${m}월 ${d}일 ${t}</time>`;
}

// Values copied from the detail view CSS in index.html (masthead nameplate, .detail-head, .section,
// .body-block, .items-list, .ext-link, .back-btn, .prevnext rule); keep the two in sync.
const CSS = `
:root{--bg:#fbfbf9;--ink:#15171a;--ink-2:#464a51;--muted:#6f747c;--faint:#b4b8be;--line:#e4e3df;--line-strong:#15171a;--accent:#b3261e;--page:1160px;--measure:700px;--font:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Segoe UI","Malgun Gothic",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#121315;--ink:#ecebe8;--ink-2:#b8bbc0;--muted:#8f949b;--faint:#565a60;--line:#2a2c30;--line-strong:#ecebe8;--accent:#ff8b7e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font);font-size:16px;line-height:1.6;letter-spacing:-.005em;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
button{font:inherit;color:inherit;cursor:pointer}
::selection{background:var(--ink);color:var(--bg)}
[hidden]{display:none!important}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.wrap{max-width:var(--page);margin:0 auto;padding:0 40px 64px}
.masthead{border-bottom:3px solid var(--line-strong)}
.nameplate{padding:30px 0 20px;text-align:center}
.site-name{margin:0;font-size:52px;font-weight:800;line-height:1.02;letter-spacing:-.05em;word-break:keep-all;overflow-wrap:anywhere}
.site-name a{color:inherit;text-decoration:none}
.tagline{margin:8px 0 0;color:var(--ink-2);font-size:15px;letter-spacing:-.01em}
.back-btn{display:flex;align-items:center;width:fit-content;min-height:40px;padding:0;margin-top:24px;color:var(--muted);font-size:13px;font-weight:500;text-decoration:none}
.back-btn:hover{color:var(--ink)}
article,.home{max-width:var(--measure)}
.detail-head{padding:18px 0 20px;border-bottom:1px solid var(--line-strong)}
.post-head{display:block;margin-bottom:14px;line-height:1.5}
.post-head>*+*::before{content:"·";margin:0 7px;color:var(--faint);font-weight:400}
.cat-label{font-size:12px;font-weight:700;letter-spacing:.01em;color:var(--ink);white-space:nowrap}
.cat-label.breaking{color:var(--accent)}
.post-source,.post-origin{font-size:12.5px;color:var(--muted)}
h1{font-size:40px;font-weight:700;letter-spacing:-.042em;line-height:1.28;margin:0 0 18px;text-wrap:balance;word-break:keep-all;overflow-wrap:anywhere}
.detail-meta{color:var(--muted);font-size:13px;margin:0;font-variant-numeric:tabular-nums}
.detail-meta-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.share-btn{min-height:30px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--muted);font-size:12.5px;font-weight:500;white-space:nowrap}
.share-btn:hover{color:var(--ink);border-color:var(--ink)}
.share-box{width:100%;margin-top:10px;padding:7px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ink);font:inherit;font-size:13px}
.detail-summary{margin:16px 0 0;font-size:17.5px;line-height:1.8;color:var(--ink-2);word-break:keep-all;overflow-wrap:anywhere}
.section{margin-top:32px}
.detail-head+.section{margin-top:20px}
.section.body-sec{margin-top:0}
.detail-head+.body-sec>.body-block:first-child{border-top:0}
.section>h2{font-size:12px;font-weight:700;letter-spacing:.04em;color:var(--ink);margin:0;padding-bottom:10px}
.body-block{padding:20px 0 22px;border-top:1px solid var(--line)}
.section>h2+.body-block{border-top:0}
.body-block .blk-label{font-size:14px;font-weight:700;color:var(--ink);letter-spacing:-.015em;margin:0 0 8px;line-height:1.6}
.body-block p{margin:0;white-space:pre-line;font-size:17px;line-height:1.85;letter-spacing:-.012em;color:var(--ink);word-break:keep-all;overflow-wrap:anywhere}
.items-list{margin:0;padding:0;list-style:none}
.items-list li{margin:0;padding:14px 0;border-top:1px solid var(--line);font-size:16px;line-height:1.75;color:var(--ink-2);word-break:keep-all;overflow-wrap:anywhere}
.items-list li:first-child{border-top:0;padding-top:0}
.items-list li:last-child{padding-bottom:0}
.items-list li strong{color:var(--ink);font-weight:700}
.links-list{display:flex;flex-direction:column;padding-top:8px}
.ext-link{display:inline-flex;align-items:center;width:fit-content;max-width:100%;min-height:40px;padding:4px 0;color:var(--ink);font-size:15px;font-weight:500;overflow-wrap:anywhere;text-decoration:underline;text-decoration-color:var(--faint);text-decoration-thickness:1px;text-underline-offset:5px}
.ext-link:hover{color:var(--accent);text-decoration-color:currentColor}
.home{margin:56px 0 0;padding-top:18px;border-top:3px solid var(--line-strong);font-size:13px}
.home a{color:var(--muted);font-weight:500;text-decoration:none}
.home a:hover{color:var(--ink)}
@media (max-width:1000px){.wrap{padding:0 28px 56px}.nameplate{padding:24px 0 16px}.site-name{font-size:42px}}
@media (max-width:600px){.wrap{padding:0 18px 48px}.nameplate{padding:12px 0 10px}.site-name{font-size:26px;line-height:1.15;letter-spacing:-.04em}.tagline{font-size:12.5px;margin-top:2px;line-height:1.4}h1{font-size:28px}.detail-summary{font-size:16.5px}.body-block p{font-size:16.5px;line-height:1.8}.items-list li{font-size:15.5px}}
`.trim();

// Share button: opens the native share sheet (navigator.share) with this page's title and address
// (the canonical URL); without it, copies the address and shows it in a selected read-only box.
// The only script on the page;
// it is allowed by its sha256 hash in the CSP, so the policy stays closed to anything else.
const SHARE_JS = `(function () {
  var btn = document.getElementById("shareBtn");
  var box = document.getElementById("shareBox");
  var url = document.querySelector('link[rel="canonical"]').href;
  var timer = 0;
  function done() {
    btn.textContent = "링크 복사됨";
    setTimeout(function () { btn.textContent = "공유"; }, 1800);
  }
  function fallback() {
    var ta = document.createElement("textarea");
    ta.value = url;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
    if (ok) done();
  }
  function copyAndShow() {
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(done, fallback);
    else fallback();
    box.value = url;
    box.hidden = false;
    box.focus();
    box.select();
    clearTimeout(timer);
    timer = setTimeout(function () { box.hidden = true; }, 6000);
  }
  btn.addEventListener("click", function () {
    if (navigator.share) {
      navigator.share({ title: document.querySelector("h1").textContent, url: url }).catch(function (e) {
        if (!e || e.name !== "AbortError") copyAndShow();
      });
    } else {
      copyAndShow();
    }
  });
  document.addEventListener("click", function (e) {
    if (!box.hidden && e.target !== box && e.target !== btn) box.hidden = true;
  });
})();`;
const SHARE_JS_HASH = "sha256-" + createHash("sha256").update(SHARE_JS, "utf8").digest("base64");

function page(p) {
  const d = p.ko;
  const url = `${SITE}posts/${p.id}/`;
  const title = `${d.title} | Rocket AI 뉴스`;
  const cat = CAT_NAME[p.cat] || p.cat;
  const isBreaking = p.cat === "breaking" || p.cat === "justin";
  const blocks = cleanBlocks(d).map((b) => {
    const h = blockHeading(b.label);
    return `          <div class="body-block">${h ? `<h3 class="blk-label">${escHtml(h)}</h3>` : ""}<p>${escHtml(b.text)}</p></div>`;
  });
  const items = (d.items || []).map(
    (it) => `            <li><strong>${escHtml(it.head)}</strong> · ${escHtml(it.text)}</li>`
  );
  const sources = (d.sources || []).map(
    (s) => `          <a class="ext-link" href="${escHtml(safeUrl(s.url))}" rel="noopener noreferrer">${escHtml(s.label)} ↗</a>`
  );
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net; img-src 'self' data:; script-src '${SHARE_JS_HASH}'; base-uri 'none'; form-action 'none'" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escHtml(d.summary)}" />
  <link rel="canonical" href="${escHtml(url)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Rocket AI 뉴스" />
  <meta property="og:title" content="${escHtml(d.title)}" />
  <meta property="og:description" content="${escHtml(d.summary)}" />
  <meta property="og:url" content="${escHtml(url)}" />
  <meta property="og:image" content="${OG_IMAGE}" />
  <meta property="og:locale" content="ko_KR" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="alternate" type="application/rss+xml" title="Rocket AI 뉴스" href="../../feed.xml" />
  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
  ${PRETENDARD}
  <style>
${CSS}
  </style>
</head>
<body>
  <div class="wrap">
    <header class="masthead">
      <div class="nameplate">
        <p class="site-name"><a href="../../">Rocket AI 뉴스 🚀</a></p>
        <p class="tagline">AI 정보를 로켓배송으로 전해요</p>
      </div>
    </header>
    <a class="back-btn" href="../../">← 목록으로</a>
    <article>
      <div class="detail-head">
        <div class="post-head"><span class="cat-label${isBreaking ? " breaking" : ""}">${escHtml(cat)}</span>${d.source ? `<span class="post-source">${escHtml(d.source)}</span>` : ""}${originTag(p)}</div>
        <h1>${escHtml(d.title)}</h1>
        <div class="detail-meta-row"><p class="detail-meta"><time datetime="${escHtml(p.date)}${p.time ? "T" + escHtml(p.time) + "+09:00" : ""}">${escHtml(dateLine(p))}</time></p><button type="button" class="share-btn" id="shareBtn">공유</button></div>
        <input type="text" class="share-box" id="shareBox" readonly hidden aria-label="공유 링크" />
${d.summary ? `        <p class="detail-summary">${escHtml(d.summary)}</p>
` : ""}      </div>
${items.length ? `      <section class="section">
        <h2>주요 항목</h2>
        <div class="body-block"><ul class="items-list">
${items.join("\n")}
        </ul></div>
      </section>
` : ""}${blocks.length ? `      <section class="section body-sec">
${blocks.join("\n")}
      </section>
` : ""}${sources.length ? `      <section class="section">
        <h2>원문 출처</h2>
        <div class="links-list">
${sources.join("\n")}
        </div>
      </section>
` : ""}    </article>
    <p class="home"><a href="../../">← Rocket AI 뉴스 아카이브 홈으로</a></p>
  </div>
  <script>${SHARE_JS}</script>
</body>
</html>
`;
}

// Validate ids before using them as directory names.
const seen = new Set();
for (const p of POSTS) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(p.id || "")) throw new Error(`unsafe post id: ${p.id}`);
  if (seen.has(p.id)) throw new Error(`duplicate post id: ${p.id}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || "")) throw new Error(`bad date for ${p.id}: ${p.date}`);
  if (p.origin_time != null && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(p.origin_time)) throw new Error(`bad origin_time for ${p.id}: ${p.origin_time}`);
  if (!p.ko) throw new Error(`missing ko content: ${p.id}`);
  seen.add(p.id);
}

// posts/ is generated output only: rebuild it so removed posts do not linger.
const postsDir = join(root, "posts");
rmSync(postsDir, { recursive: true, force: true });
for (const p of POSTS) {
  const dir = join(postsDir, p.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), page(p), "utf8");
}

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
