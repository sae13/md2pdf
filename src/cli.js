// 🖥️ ورودی CLI: مارک‌داون → یکی از خروجی‌های pdf/fodt/wordxml.
//
// فرمت خروجی از روی پسوند فایل خروجی تشخیص داده می‌شود
// (.pdf → pdf، .fodt → fodt، .xml/.docx → wordxml) و با --format قابل بازنویسی است.

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import { convertMarkdown, detectFormat, SUPPORTED_FORMATS } from "./convert.js";

function usage() {
  console.error(
    [
      "Usage:",
      "  node src/cli.js INPUT.md OUTPUT.{pdf|fodt|xml} [--format pdf|fodt|wordxml]",
      "",
      "فرمت از روی پسوند OUTPUT تشخیص داده می‌شود.",
      "",
      "Environment variables (فقط برای PDF):",
      "  PDF_FORMAT       Paper format (default: A4)",
      "  PDF_LANDSCAPE    Set to 1 for landscape output",
      "  PDF_MARGIN       Page margin, e.g. 18mm (default: 16mm)",
    ].join("\n"),
  );
}

const args = process.argv.slice(2);
const positional = [];
let explicitFormat = null;

// پارس ساده‌ی آرگ‌ها: --format X یا --format=X.
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];

  if (arg === "--format") {
    explicitFormat = args[index + 1] ?? explicitFormat;
    index += 1;
    continue;
  }

  if (arg.startsWith("--format=")) {
    explicitFormat = arg.slice("--format=".length);
    continue;
  }

  positional.push(arg);
}

const [inputArgument, outputArgument] = positional;

if (!inputArgument || !outputArgument) {
  usage();
  process.exit(2);
}

const format = explicitFormat ?? detectFormat(outputArgument);

if (!SUPPORTED_FORMATS.includes(format)) {
  console.error(`❌ فرمت پشتیبانی نمی‌شود: ${format}`);
  usage();
  process.exit(2);
}

const inputPath = path.resolve(inputArgument);
const outputPath = path.resolve(outputArgument);

if (inputPath === outputPath) {
  console.error("❌ ورودی و خروجی نباید یکسان باشند.");
  process.exit(2);
}

try {
  const markdown = await fs.readFile(inputPath, "utf8");
  await convertMarkdown(markdown, outputPath, { format, inputPath });
  console.log(`${format} created: ${outputPath}`);
} catch (error) {
  console.error(`❌ Conversion failed: ${error.message}`);
  process.exitCode = 1;
}
