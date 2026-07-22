import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL, fileURLToPath } from "node:url";

import hljs from "highlight.js";
import MarkdownIt from "markdown-it";
import puppeteer from "puppeteer-core";

const execFileAsync = promisify(execFile);

const RTL_CHARACTER_PATTERN =
  /[֐-ࣿ‏יִ-﷿ﹰ-ﻼ]/u;

// مسیر فایل seed تنظیمات CTL برای پروفایل موقت LibreOffice (کنار همین فایل).
const CTL_SEED_XCU = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "lo-ctl-seed.xcu",
);

// قالب‌های خروجی پشتیبانی‌شده.
export const SUPPORTED_FORMATS = ["pdf", "fodt", "wordxml"];

// تشخیص فرمت خروجی از پسوند فایل.
export function detectFormat(outputPath) {
  const ext = path.extname(outputPath).toLowerCase();

  if (ext === ".pdf") {
    return "pdf";
  }

  if (ext === ".fodt") {
    return "fodt";
  }

  if (ext === ".xml" || ext === ".docx") {
    return "wordxml";
  }

  return "pdf";
}

// جدا کردن و parse کردن YAML front matter از ابتدا‌ی سند.
// metadata به‌صورت آرایه‌ای از جفت‌های [کلید, مقدار] برگردانده می‌شود تا
// به‌جای خام‌نمایی، به‌عنوان یک جدول فراداده رندر شود.
function extractFrontMatter(markdown) {
  const normalizedMarkdown = markdown.replace(/^﻿/u, "");
  const lines = normalizedMarkdown.split(/\r?\n/u);

  if (lines[0]?.trim() !== "---") {
    return { metadata: [], body: normalizedMarkdown };
  }

  const closingIndex = lines.findIndex(
    (line, index) =>
      index > 0 && (line.trim() === "---" || line.trim() === "..."),
  );

  if (closingIndex === -1) {
    return { metadata: [], body: normalizedMarkdown };
  }

  const metadataLines = lines.slice(1, closingIndex);
  const metadata = [];

  for (const line of metadataLines) {
    const match = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/u);

    if (!match) {
      continue;
    }

    const key = match[1];
    // حذف علامت‌های نقل‌قول و فضای اضافه‌ی دور مقدار.
    let value = match[2].trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (value.length > 0) {
      metadata.push([key, value]);
    }
  }

  const body = lines
    .slice(closingIndex + 1)
    .join("\n")
    .replace(/^\n+/u, "");

  return { metadata, body };
}

// برچسب فارسی/انگلیسی کلیدهای رایج front matter برای نمایش خواناتر.
const FRONT_MATTER_LABELS = {
  title: "عنوان",
  status: "وضعیت",
  created: "تاریخ ساخت",
  updated: "تاریخ به‌روزرسانی",
  product: "محصول",
  organization: "سازمان",
  project_type: "نوع پروژه",
  stage: "مرحله",
  owner: "مسئول",
  author: "نویسنده",
  tags: "برچسب‌ها",
  version: "نسخه",
};

function renderFrontMatter(metadata) {
  if (metadata.length === 0) {
    return "";
  }

  const rows = metadata
    .map(([key, value]) => {
      const label = FRONT_MATTER_LABELS[key] ?? key;
      return `      <tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
    })
    .join("\n");

  return `    <section class="front-matter" dir="auto">
      <table>
<tbody>
${rows}
</tbody>
      </table>
    </section>
`;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function documentTitle(markdown, inputPath) {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1];
  return heading?.replace(/[*_`[\]]/g, "").trim() || path.basename(inputPath, path.extname(inputPath));
}

function addDirectionAttribute(renderer, ruleName) {
  const originalRule = renderer.rules[ruleName];

  renderer.rules[ruleName] = (tokens, index, options, environment, self) => {
    tokens[index].attrSet("dir", "auto");
    tokens[index].attrJoin("class", "auto-direction");

    if (originalRule) {
      return originalRule(tokens, index, options, environment, self);
    }

    return self.renderToken(tokens, index, options);
  };
}

function createMarkdownRenderer() {
  const markdown = new MarkdownIt({
    html: false,
    breaks: false,
    linkify: true,
    typographer: false,
    highlight(code, language) {
      if (language && hljs.getLanguage(language)) {
        return `<pre class="hljs"><code>${hljs.highlight(code, {
          language,
          ignoreIllegals: true,
        }).value}</code></pre>`;
      }

      return `<pre class="hljs"><code>${escapeHtml(code)}</code></pre>`;
    },
  });

  for (const ruleName of [
    "paragraph_open",
    "heading_open",
    "li_open",
    "th_open",
    "td_open",
  ]) {
    addDirectionAttribute(markdown.renderer, ruleName);
  }

  const defaultCodeInline =
    markdown.renderer.rules.code_inline ??
    ((tokens, index, options, environment, self) =>
      self.renderToken(tokens, index, options));

  markdown.renderer.rules.code_inline = (
    tokens,
    index,
    options,
    environment,
    self,
  ) => {
    tokens[index].attrSet("dir", "ltr");
    return defaultCodeInline(tokens, index, options, environment, self);
  };

  const defaultLinkOpen =
    markdown.renderer.rules.link_open ??
    ((tokens, index, options, environment, self) =>
      self.renderToken(tokens, index, options));

  markdown.renderer.rules.link_open = (
    tokens,
    index,
    options,
    environment,
    self,
  ) => {
    tokens[index].attrSet("dir", "auto");
    return defaultLinkOpen(tokens, index, options, environment, self);
  };

  const defaultImage =
    markdown.renderer.rules.image ??
    ((tokens, index, options, environment, self) =>
      self.renderToken(tokens, index, options));

  markdown.renderer.rules.image = (
    tokens,
    index,
    options,
    environment,
    self,
  ) => {
    tokens[index].attrSet("loading", "eager");
    tokens[index].attrSet("decoding", "sync");
    return defaultImage(tokens, index, options, environment, self);
  };

  markdown.renderer.rules.table_open = () =>
    '<div class="table-wrapper"><table>\n';
  markdown.renderer.rules.table_close = () => "</table></div>\n";

  return markdown;
}

// 🏗️ ساخت HTML نهایی از بدنه‌ی مارک‌داون.
//
// fontBaseUrl: آدرس پایه‌ی فونت در @font-face.
//   - در کانتینر برای puppeteer/PDF: file:///app/fonts/
//   - برای پیش‌نمایش مرورگر: /fonts/ (که Express سرو می‌کند)
// baseUrl: مقدار <base href>. null یعنی بدون base.
function buildHtml(body, title, frontMatterHtml, fontBaseUrl, baseUrl) {
  const renderer = createMarkdownRenderer();
  const bodyDirection = RTL_CHARACTER_PATTERN.test(body) ? "rtl" : "ltr";

  return `<!doctype html>
<html lang="${bodyDirection === "rtl" ? "fa" : "en"}" dir="${bodyDirection}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${baseUrl ? `<base href="${escapeHtml(baseUrl)}">` : ""}
  <title>${escapeHtml(title)}</title>
  <style>
    @font-face {
      font-family: "Sahel";
      src: url("${fontBaseUrl}Sahel.woff2") format("woff2");
      font-style: normal;
      font-weight: 400;
    }

    @font-face {
      font-family: "Sahel";
      src: url("${fontBaseUrl}Sahel-SemiBold.woff2") format("woff2");
      font-style: normal;
      font-weight: 600;
    }

    @font-face {
      font-family: "Sahel";
      src: url("${fontBaseUrl}Sahel-Bold.woff2") format("woff2");
      font-style: normal;
      font-weight: 700;
    }

    @font-face {
      font-family: "Sahel";
      src: url("${fontBaseUrl}Sahel-Black.woff2") format("woff2");
      font-style: normal;
      font-weight: 900;
    }

    :root {
      color-scheme: light;
      font-family: "Sahel", "DejaVu Sans", sans-serif;
      font-size: 11.5pt;
      line-height: 1.9;
      color: #1f2937;
      background: #ffffff;
    }

    * {
      box-sizing: border-box;
    }

    html,
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
    }

    body {
      font-family: "Sahel", "DejaVu Sans", sans-serif;
      overflow-wrap: anywhere;
      text-rendering: optimizeLegibility;
    }

    main {
      width: 100%;
    }

    .auto-direction {
      text-align: start;
      unicode-bidi: plaintext;
    }

    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      break-after: avoid-page;
      page-break-after: avoid;
      color: #111827;
      line-height: 1.55;
      margin: 1.4em 0 0.55em;
    }

    h1 {
      font-size: 2em;
      font-weight: 900;
      border-bottom: 2px solid #d1d5db;
      padding-bottom: 0.25em;
    }

    h2 {
      font-size: 1.55em;
      font-weight: 700;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 0.2em;
    }

    h3 {
      font-size: 1.28em;
    }

    h4 {
      font-size: 1.12em;
    }

    p {
      margin: 0.65em 0;
      orphans: 3;
      widows: 3;
    }

    strong {
      font-weight: 700;
    }

    a {
      color: #075985;
      text-decoration: none;
      unicode-bidi: isolate;
    }

    ul,
    ol {
      padding-inline-start: 1.8em;
      margin: 0.65em 0;
    }

    li {
      margin: 0.22em 0;
      list-style-position: inside;
      unicode-bidi: plaintext;
    }

    li > p {
      margin: 0.15em 0;
    }

    blockquote {
      margin: 1em 0;
      padding: 0.35em 1em;
      border-inline-start: 4px solid #94a3b8;
      color: #475569;
      background: #f8fafc;
      break-inside: avoid-page;
    }

    blockquote > :first-child {
      margin-top: 0;
    }

    blockquote > :last-child {
      margin-bottom: 0;
    }

    code,
    pre {
      direction: ltr;
      text-align: left;
      unicode-bidi: isolate;
      font-family: "DejaVu Sans Mono", "Liberation Mono", monospace;
    }

    code {
      padding: 0.08em 0.32em;
      border-radius: 4px;
      color: #9f1239;
      background: #f1f5f9;
      font-size: 0.88em;
    }

    pre {
      display: block;
      margin: 1em 0;
      padding: 1em 1.15em;
      border: 1px solid #334155;
      border-radius: 7px;
      color: #e2e8f0;
      background: #0f172a;
      font-size: 9pt;
      line-height: 1.65;
      white-space: pre-wrap;
      overflow-wrap: normal;
      break-inside: avoid-page;
    }

    pre code {
      padding: 0;
      color: inherit;
      background: transparent;
      font-size: inherit;
    }

    .hljs-keyword,
    .hljs-selector-tag,
    .hljs-literal {
      color: #c4b5fd;
    }

    .hljs-string,
    .hljs-attr,
    .hljs-template-tag {
      color: #86efac;
    }

    .hljs-number,
    .hljs-symbol,
    .hljs-bullet {
      color: #fda4af;
    }

    .hljs-title,
    .hljs-section,
    .hljs-function {
      color: #7dd3fc;
    }

    .hljs-comment,
    .hljs-quote {
      color: #94a3b8;
      font-style: italic;
    }

    .table-wrapper {
      width: 100%;
      margin: 1em 0;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.92em;
      break-inside: auto;
    }

    thead {
      display: table-header-group;
    }

    tr {
      break-inside: avoid-page;
    }

    th,
    td {
      padding: 0.55em 0.7em;
      border: 1px solid #cbd5e1;
      text-align: start;
      vertical-align: top;
      unicode-bidi: plaintext;
    }

    th {
      font-weight: 700;
      color: #0f172a;
      background: #e2e8f0;
    }

    tbody tr:nth-child(even) {
      background: #f8fafc;
    }

    img,
    svg {
      display: block;
      max-width: 100%;
      max-height: 235mm;
      height: auto;
      margin: 1em auto;
      break-inside: avoid-page;
    }

    hr {
      height: 1px;
      margin: 1.7em 0;
      border: 0;
      background: #cbd5e1;
    }

    .front-matter {
      margin: 0 0 1.6em;
      padding: 0;
      break-inside: avoid-page;
    }

    .front-matter table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.95em;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
    }

    .front-matter th,
    .front-matter td {
      padding: 0.5em 0.9em;
      border: 0;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      unicode-bidi: plaintext;
    }

    .front-matter tr:last-child th,
    .front-matter tr:last-child td {
      border-bottom: 0;
    }

    .front-matter th {
      width: 12em;
      font-weight: 700;
      color: #0f172a;
      background: #eef2f7;
      text-align: start;
    }

    .front-matter td {
      color: #1f2937;
    }

    @media print {
      a {
        color: inherit;
      }

      h1:first-child {
        margin-top: 0;
      }
    }
  </style>
</head>
<body>
  <main>${frontMatterHtml}${renderer.render(body)}</main>
</body>
</html>`;
}

// 📄 تبدیل مارک‌داون به رشته‌ی HTML.
//
// گزینه‌ها:
//   inputPath   — برای fallback عنوان و محاسبه‌ی baseUrl (اگر baseUrl داده نشد).
//   fontBaseUrl — آدرس پایه‌ی فونت (پیش‌فرض file:///app/fonts/ برای کانتینر).
//   baseUrl     — <base href> صریح؛ undefined یعنی از inputPath محاسبه شود، null یعنی بدون base.
//   title       — عنوان صریح سند.
export function markdownToHtml(markdown, options = {}) {
  const {
    inputPath = null,
    fontBaseUrl = "file:///app/fonts/",
    baseUrl = undefined,
    title = undefined,
  } = options;

  const { metadata, body } = extractFrontMatter(markdown);
  const frontMatterHtml = renderFrontMatter(metadata);

  const resolvedTitle =
    title ?? documentTitle(body, inputPath ?? "document.md");

  let resolvedBaseUrl;

  if (baseUrl !== undefined) {
    resolvedBaseUrl = baseUrl;
  } else if (inputPath) {
    resolvedBaseUrl = pathToFileURL(
      `${path.dirname(inputPath)}${path.sep}`,
    ).href;
  } else {
    resolvedBaseUrl = null;
  }

  return buildHtml(body, resolvedTitle, frontMatterHtml, fontBaseUrl, resolvedBaseUrl);
}

function booleanEnvironmentValue(name) {
  return ["1", "true", "yes", "on"].includes(
    (process.env[name] ?? "").toLowerCase(),
  );
}

async function waitForAssets(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;

    const pendingImages = [...document.images]
      .filter((image) => !image.complete)
      .map(
        (image) =>
          new Promise((resolve) => {
            image.addEventListener("load", resolve, { once: true });
            image.addEventListener("error", resolve, { once: true });
          }),
      );

    await Promise.race([
      Promise.all(pendingImages),
      new Promise((resolve) => setTimeout(resolve, 15_000)),
    ]);
  });
}

// 📑 تبدیل HTML به PDF با puppeteer.
export async function htmlToPdf(html, outputPath, options = {}) {
  const temporaryDirectory = await fs.mkdtemp("/tmp/md2rtlpdf-");
  const htmlPath = path.join(temporaryDirectory, "document.html");

  await fs.writeFile(htmlPath, html, "utf8");
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const browser = await puppeteer.launch({
    executablePath:
      process.env.PUPPETEER_EXECUTABLE_PATH ?? "/usr/bin/chromium",
    headless: true,
    args: [
      "--allow-file-access-from-files",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-sandbox",
    ],
  });

  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(htmlPath).href, {
      waitUntil: "load",
      timeout: 30_000,
    });
    await waitForAssets(page);

    const margin = options.margin ?? process.env.PDF_MARGIN ?? "16mm";
    await page.pdf({
      path: outputPath,
      format: options.format ?? process.env.PDF_FORMAT ?? "A4",
      landscape: options.landscape ?? booleanEnvironmentValue("PDF_LANDSCAPE"),
      printBackground: true,
      preferCSSPageSize: false,
      margin: {
        top: margin,
        right: margin,
        bottom: margin,
        left: margin,
      },
    });
  } finally {
    await browser.close();
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }
}

// 🔒 سریال‌ساز فراخوانی‌های LibreOffice (فقط یک instance هم‌زمان).
let officeQueue = Promise.resolve();

function serializeOffice(task) {
  const run = officeQueue.then(task, task);
  officeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// 🎯 نگاشت هر فرمت آفیس به فیلتر خروجی (+ فیلتر ورودی اختیاری).
//
// نکته‌ها:
//   - سینتکس --convert-to باید «EXTENSION:FilterName» باشد.
//   - برای Word XML از فیلتر ورودی «HTML (StarWriter)» استفاده می‌کنیم تا سندِ
//     Writer واقعی ساخته شود (در غیر این صورت صادرکننده‌ی WordML روی مدلِ
//     «Web» با خطای تبدیل اندازه‌ها می‌شکند).
const OFFICE_TARGETS = {
  fodt: {
    convertFilter: "fodt:OpenDocument Text Flat XML",
    infilter: null,
  },
  wordxml: {
    convertFilter: "xml:MS Word 2003 XML",
    infilter: "HTML (StarWriter)",
  },
};

async function runLibreOffice(html, outputPath, target, options = {}) {
  const work = await fs.mkdtemp("/tmp/md2lo-");

  try {
    // پوشه‌ی تبدیل (html + خروجی) از پروفایل جدا تا تشخیص خروجی دقیق باشد.
    const convertDir = path.join(work, "convert");
    const profileDir = path.join(work, "profile");

    await fs.mkdir(convertDir, { recursive: true });
    const htmlPath = path.join(convertDir, "doc.html");
    await fs.writeFile(htmlPath, html, "utf8");

    // پروفایل موقت با تنظیمات CTL فعال.
    const userDir = path.join(profileDir, "user");
    await fs.mkdir(userDir, { recursive: true });
    await fs
      .copyFile(CTL_SEED_XCU, path.join(userDir, "registrymodifications.xcu"))
      .catch(() => {
      });

    await fs.mkdir(path.dirname(outputPath), { recursive: true });

    const args = [
      "--headless",
      "--norestore",
      "--nolockcheck",
      `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
    ];

    if (target.infilter) {
      args.push(`--infilter=${target.infilter}`);
    }

    args.push("--convert-to", target.convertFilter, "--outdir", convertDir, htmlPath);

    const { stdout, stderr } = await execFileAsync("libreoffice", args, {
      env: { ...process.env, HOME: process.env.HOME ?? "/tmp" },
      maxBuffer: 32 * 1024 * 1024,
    });

    // LibreOffice فقط در صورت هشدار/خطا روی stdout/stderr می‌نویسد؛ چاپ برای دیباگ.
    const noise = (stdout + stderr).trim();

    if (noise) {
      process.stderr.write(`libreoffice: ${noise}\n`);
    }

    // پیدا کردن فایل خروجی در convertDir (هر چیزی جز html ورودی).
    const files = await fs.readdir(convertDir);
    const produced = files.find(
      (file) => file !== "doc.html" && !file.endsWith(".html"),
    );

    if (!produced) {
      throw new Error(
        "LibreOffice هیچ فایل خروجی تولید نکرد (آیا نصب شده؟).",
      );
    }

    const producedPath = path.join(convertDir, produced);

    if (options.format === "wordxml") {
      await finalizeWordXml(producedPath, outputPath, options.rtl);
    } else {
      await fs.copyFile(producedPath, outputPath);
    }
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

// 📝 تا‌بندی نهایی Word XML: تزریق نشانه‌های RTL (چون صادرکننده‌ی WordML این
//    کار را نمی‌کند) و قالب‌بندی برای git diff تمیز (WordML خام یک‌خطی است).
//
// نکته: صفت «xml:space="preserve"» روی عنصر ریشه مانع قالب‌بندی می‌شود (xmllint
//    whitespace را دست‌نخورده نگه می‌دارد). آن را فقط از ریشه حذف می‌کنیم (اولین
//    رخداد) تا xmllint بتواند سند را چندخطی کند. فضاهای معنادار داخل هر <w:t>
//    با «xml:space="preserve"» خودشان محافظت می‌شوند و دست‌نخورده می‌مانند.
async function finalizeWordXml(producedPath, outputPath, rtl) {
  let xml = await fs.readFile(producedPath, "utf8");

  if (rtl) {
    // w:bidi در pPr → پاراگراف راست‌به‌چپ؛ w:bidiVisual در tblPr → جدول RTL.
    xml = xml
      .replace(/<w:pPr(\s[^>]*)?>/gu, "<w:pPr$1><w:bidi/>")
      .replace(/<w:tblPr(\s[^>]*)?>/gu, "<w:tblPr$1><w:bidiVisual/>");
  }

  // حذف «xml:space="preserve"» از عنصر ریشه (اولین رخداد = <w:wordDocument>).
  xml = xml.replace(/ xml:space="preserve"/u, "");

  const intermediate = `${producedPath}.fmt`;

  await fs.writeFile(intermediate, xml, "utf8");

  try {
    await execFileAsync(
      "xmllint",
      ["--format", "--output", outputPath, intermediate],
      { maxBuffer: 64 * 1024 * 1024 },
    );
  } catch {
    // اگر xmllint در دسترس نبود، نسخه‌ی تزریق‌شده را خام می‌نویسیم.
    await fs.copyFile(intermediate, outputPath);
  }
}

// 📝 تبدیل HTML به FODT (LibreOffice Writer) یا Word XML با LibreOffice headless.
export async function htmlToOffice(html, outputPath, format) {
  const target = OFFICE_TARGETS[format];

  if (!target) {
    throw new Error(`فرمت آفیس ناشناخته: ${format}`);
  }

  // راست‌چپ بودن سند از روی dir صفحه تشخیص داده می‌شود.
  const rtl = html.includes('dir="rtl"');

  return serializeOffice(() =>
    runLibreOffice(html, outputPath, target, { format, rtl }),
  );
}

// 🎚️ ارکستراتور: مارک‌داون → HTML → خروجی دلخواه.
//
// گزینه‌ها:
//   format      — "pdf" | "fodt" | "wordxml" (پیش‌فرض "pdf").
//   inputPath   — مسیر ورودی (برای عنوان و baseUrl).
//   fontBaseUrl — آدرس پایه‌ی فونت.
//   baseUrl     — <base href> صریح.
//   title       — عنوان صریح.
//   ...pdfOptions — format(A4)/landscape/margin برای PDF.
export async function convertMarkdown(markdown, outputPath, options = {}) {
  const {
    format = "pdf",
    inputPath = null,
    fontBaseUrl,
    baseUrl,
    title,
    margin,
    landscape,
    pdfFormat,
  } = options;

  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(`فرمت پشتیبانی نمی‌شود: ${format}`);
  }

  const html = markdownToHtml(markdown, {
    inputPath,
    fontBaseUrl,
    baseUrl,
    title,
  });

  if (format === "pdf") {
    return htmlToPdf(html, outputPath, {
      margin,
      landscape,
      format: pdfFormat,
    });
  }

  return htmlToOffice(html, outputPath, format);
}
