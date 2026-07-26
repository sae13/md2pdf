// 🌐 سرور وب: paste/آپلود مارک‌داون، پیش‌نمایش زنده، و دانلود PDF/FODT/Word XML.
//
// مسیرها:
//   GET  /                      → صفحه‌ی رابط کاربری
//   GET  /fonts/:file           → فونت‌های Sahel (برای پیش‌نمایش مرورگر)
//   POST /api/render            → { markdown } → { html }   (پیش‌نمایش زنده)
//   POST /api/shorten           → { url, custom_slug? } → پاسخ u.fc5.ir
//   POST /api/download/:format  → { markdown } → فایل باینری (pdf|fodt|wordxml)

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import express from "express";

import {
  convertMarkdown,
  markdownToHtml,
  SUPPORTED_FORMATS,
} from "./convert.js";
import { getShare, putShare, sweepExpired } from "./shares.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(MODULE_DIR, "..", "fonts");
const PUBLIC_DIR = path.join(MODULE_DIR, "public");

// 🔑 نکته‌ی حیاتی: موتور تولید (puppeteer/LibreOffice) HTML را از دیسک
// می‌خواند، پس فونت باید با file:// اشاره کند؛ ولی پیش‌نمایش مرورگر
// فونت را از همین سرور (/fonts/) می‌گیرد.
const FONT_URL_RENDER = "/fonts/";
const FONT_URL_PRODUCE = "file:///app/fonts/";

const DOWNLOAD_EXTENSIONS = { pdf: "pdf", fodt: "fodt", wordxml: "xml" };
const SHORTENER_BASE_URL = (
  process.env.SHORTENER_BASE_URL || "https://u.fc5.ir"
).replace(/\/+$/u, "");

const MIME_TYPES = {
  pdf: "application/pdf",
  fodt: "application/vnd.oasis.opendocument.text",
  wordxml: "application/xml",
};

// پاک‌سازی نام فایل برای دانلود (حروف فارسی و انگلیسی و خط تیره مجاز).
function sanitizeName(name) {
  const cleaned = (name ?? "")
    .replace(/[^\p{L}\p{N} _.-]/gu, "")
    .trim()
    .replace(/\s+/gu, "-")
    .slice(0, 80);

  return cleaned || "document";
}

// پیشنهاد نام دانلود از روی اولین تیتر یا title فرانت‌متر.
function suggestName(markdown) {
  const heading = markdown.match(/^#\s+(.+)$/mu)?.[1];
  const frontMatterTitle = markdown.match(/^title:\s*(.+)$/mu)?.[1];

  return sanitizeName(
    (heading || frontMatterTitle || "").replace(/[*_`[\]]/gu, "").trim(),
  );
}

export function startServer(port) {
  const app = express();

  app.use(express.json({ limit: "15mb" }));

  app.get("/", (_request, response) => {
    response.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });

  app.get("/forllm.txt", (_request, response) => {
    response.sendFile(path.join(PUBLIC_DIR, "forllm.txt"));
  });

  app.use("/fonts", express.static(FONTS_DIR));

  // 🔗 اشتراک‌گذاری: مارک‌داون → یک لینک با هش sha256 (مثل shasum) برای یک هفته.
  //   POST /api/share       → { markdown }            → { id, path, expiresAt }
  //   GET  /s/:id           → صفحه‌ی عمومی فقط‌خواندنی (پیش‌نمایش + دانلود)
  //   GET  /api/shared/:id  → { markdown, expiresAt }  (برای JS صفحه‌ی اشتراک)
  //   GET  /api/raw/:id     → مارک‌داون خام (text/markdown)

  app.post("/api/share", async (request, response) => {
    const markdown = request.body?.markdown ?? "";

    if (!markdown.trim()) {
      response.status(400).json({ error: "مارک‌داون خالی است" });
      return;
    }

    try {
      const record = await putShare(markdown);
      response.json({
        id: record.id,
        path: `/s/${record.id}`,
        expiresAt: record.expiresAt,
      });
    } catch (error) {
      console.error("❌ share failed:", error.message);
      response.status(500).json({ error: error.message });
    }
  });

  app.get("/s/:id", (_request, response) => {
    response.sendFile(path.join(PUBLIC_DIR, "share.html"));
  });

  app.get("/api/shared/:id", async (request, response) => {
    try {
      const record = await getShare(request.params.id);
      if (!record) {
        response
          .status(404)
          .json({ error: "یافت نشد یا منقضی شده است", expired: true });
        return;
      }
      response.json({
        id: record.id,
        markdown: record.markdown,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
      });
    } catch (error) {
      console.error("❌ shared read failed:", error.message);
      response.status(500).json({ error: error.message });
    }
  });

  app.get("/api/raw/:id", async (request, response) => {
    try {
      const record = await getShare(request.params.id);
      if (!record) {
        response.status(404).send("یافت نشد یا منقضی شده است");
        return;
      }
      response.setHeader("Content-Type", "text/markdown; charset=utf-8");
      response.send(record.markdown);
    } catch (error) {
      console.error("❌ raw read failed:", error.message);
      response.status(500).json({ error: error.message });
    }
  });

  // پیش‌نمایش زنده: مارک‌داون → HTML (با فونت سرو‌شده از /fonts/).
  app.post("/api/render", async (request, response) => {
    const markdown = request.body?.markdown ?? "";

    try {
      const html = markdownToHtml(markdown, {
        fontBaseUrl: FONT_URL_RENDER,
        baseUrl: null,
      });

      response.json({ html });
    } catch (error) {
      response.status(500).json({ error: error.message });
    }
  });

  // لینک کوتاه: واسط same-origin برای u.fc5.ir، چون سرویس مقصد CORS ندارد.
  app.post("/api/shorten", async (request, response) => {
    const url = request.body?.url;
    const customSlug = request.body?.custom_slug;

    try {
      const parsedUrl = new URL(url);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("پروتکل URL باید http یا https باشد");
      }
    } catch {
      response.status(400).json({ error: "URL معتبر نیست" });
      return;
    }

    if (
      customSlug !== undefined &&
      customSlug !== null &&
      typeof customSlug !== "string"
    ) {
      response.status(400).json({ error: "custom_slug باید رشته یا null باشد" });
      return;
    }

    const body = { url };
    if (customSlug !== undefined) {
      body.custom_slug = customSlug;
    }

    try {
      const upstreamResponse = await fetch(`${SHORTENER_BASE_URL}/shorten`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const result = await upstreamResponse.json();
      response.status(upstreamResponse.status).json(result);
    } catch (error) {
      console.error("❌ shortener failed:", error.message);
      response.status(502).json({ error: "سرویس کوتاه‌کننده در دسترس نیست" });
    }
  });

  // دانلود در یکی از سه فرمت.
  app.post("/api/download/:format", async (request, response) => {
    const format = request.params.format;
    const markdown = request.body?.markdown ?? "";

    if (!SUPPORTED_FORMATS.includes(format)) {
      response.status(400).json({ error: `فرمت نامعتبر: ${format}` });
      return;
    }

    const temporaryDirectory = await fs.mkdtemp("/tmp/md2dl-");
    const outputFile = path.join(
      temporaryDirectory,
      `${randomUUID()}.${DOWNLOAD_EXTENSIONS[format]}`,
    );

    try {
      await convertMarkdown(markdown, outputFile, {
        format,
        fontBaseUrl: FONT_URL_PRODUCE,
        baseUrl: null,
      });

      const data = await fs.readFile(outputFile);
      const baseName = suggestName(markdown);
      const fileName = `${baseName}.${DOWNLOAD_EXTENSIONS[format]}`;
      const encoded = encodeURIComponent(fileName);

      response.setHeader("Content-Type", MIME_TYPES[format]);
      response.setHeader(
        "Content-Disposition",
        `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`,
      );
      response.send(data);
    } catch (error) {
      console.error(`❌ download ${format} failed:`, error.message);
      response.status(500).json({ error: error.message });
    } finally {
      await fs.rm(temporaryDirectory, { recursive: true, force: true });
    }
  });

  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.log(`🌐 md2rtlpdf server: http://localhost:${port}`);
      resolve(server);
    });

    // 🧹 هر ساعت اشتراک‌های منقضی‌شده را پاک می‌کند (همراه با یک بار در استارت).
    //    unref تا این تایمر به‌تنهایی فرآیند را زنده نگه ندارد.
    const sweep = async () => {
      try {
        const removed = await sweepExpired();
        if (removed) {
          console.log(`🧹 ${removed} اشتراک منقضی‌شده پاک شد`);
        }
      } catch (error) {
        console.error("❌ sweep failed:", error.message);
      }
    };
    const timer = setInterval(sweep, 60 * 60 * 1000);
    timer.unref?.();
    sweep();
  });
}
