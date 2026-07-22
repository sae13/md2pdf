// 🔗 لایه‌ی ذخیره‌سازی اشتراک‌ها: هر مارک‌داون یک لینک با هش طولانی (مثل shasum)
//    می‌گیرد که به‌مدت SHARE_TTL_DAYS روز در دسترس است.
//
// ذخیره‌سازی روی دیسک: هر اشتراک یک فایل JSON در SHARES_DIR با نام <id>.json.
//   id = sha256(markdown) به‌صورت hex (۶۴ کاراکتر) → محتوای تکراری، لینک یکسان.
// این رفتار دقیقاً مثل shasum است: دو بار اشتراکِ یک متن، همان لینک را می‌دهد
// و فقط مدت اعتبارش را تمدید می‌کند.

import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ID_PATTERN = /^[0-9a-f]{64}$/u;

// مدت اعتبار به روز (پیش‌فرض ۷ روز). با SHARE_TTL_DAYS قابل بازنویسی است.
export function ttlDays() {
  const raw = Number(process.env.SHARE_TTL_DAYS);
  return Number.isFinite(raw) && raw > 0 ? raw : 7;
}

// مسیر ذخیره‌سازی. پیش‌فرض: <project>/data/shares. در داکر SHARES_DIR=/data/shares.
export function sharesDir() {
  return process.env.SHARES_DIR || path.join(MODULE_DIR, "..", "data", "shares");
}

// محاسبه‌ی id از روی محتوا (همان «shasum»).
export function shareId(markdown) {
  return createHash("sha256").update(markdown, "utf8").digest("hex");
}

function sharePath(id) {
  return path.join(sharesDir(), `${id}.json`);
}

function isExpired(record, now = Date.now()) {
  return now >= record.expiresAt;
}

async function ensureDir() {
  await fs.mkdir(sharesDir(), { recursive: true });
}

// ساخت یا تمدید یک اشتراک. اگر موجود باشد، فقط expiresAt تمدید می‌شود.
export async function putShare(markdown) {
  await ensureDir();
  const id = shareId(markdown);
  const now = Date.now();
  const record = {
    id,
    markdown,
    createdAt: now,
    expiresAt: now + ttlDays() * MS_PER_DAY,
  };

  await fs.writeFile(sharePath(id), JSON.stringify(record), "utf8");
  return record;
}

// خواندن یک اشتراک. اگر منقضی شده باشد، فایلش را پاک کرده و null برمی‌گرداند.
export async function getShare(id) {
  // id معتبر فقط sha256 hex است؛ هر چیز دیگر بدون خواندن دیسک رد می‌شود.
  if (!ID_PATTERN.test(id)) return null;

  try {
    const record = JSON.parse(await fs.readFile(sharePath(id), "utf8"));
    if (isExpired(record)) {
      await fs.rm(sharePath(id), { force: true });
      return null;
    }
    return record;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

// پاک‌سازی دوره‌ای اشتراک‌های منقضی‌شده. تعداد پاک‌شده‌ها را برمی‌گرداند.
export async function sweepExpired() {
  let entries;
  try {
    entries = await fs.readdir(sharesDir());
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }

  const now = Date.now();
  let removed = 0;

  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;

    const filePath = path.join(sharesDir(), entry);
    try {
      const record = JSON.parse(await fs.readFile(filePath, "utf8"));
      if (isExpired(record, now)) {
        await fs.rm(filePath, { force: true });
        removed += 1;
      }
    } catch {
      // فایل خراب را هم حذف کن تا داده‌ی ناقص جمع نشود.
      await fs.rm(filePath, { force: true });
      removed += 1;
    }
  }

  return removed;
}
