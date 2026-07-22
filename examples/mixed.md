# راهنمای نصب سرویس Example API

این سند یک نمونهٔ **فارسی و انگلیسی ترکیبی** است. برای اجرای پروژه، دستور
`docker compose up -d` را در مسیر `/opt/example` اجرا کنید.

An English paragraph must remain left-to-right, even when the rest of the
document is written in Persian.

## تنظیمات Configuration

- مقدار `APP_ENV` را روی `production` قرار دهید.
- Run `npm ci` before starting the application.
- آدرس سرویس برابر است با <https://example.com/api/v1/users>.

> نکته: عبارت‌های فنی مثل JWT token، HTTP status code و PostgreSQL باید در
> همان خط فارسی خوانا باقی بمانند.

| گزینه | Default value | توضیح |
| --- | --- | --- |
| `PORT` | `3000` | پورت اجرای برنامه |
| `LOG_LEVEL` | `info` | سطح گزارش‌گیری |
| `CACHE_TTL` | `60 seconds` | مدت نگهداری cache |

```javascript
export async function getUser(userId) {
  const response = await fetch(`/api/users/${userId}`);
  return response.json();
}
```

## نتیجه

شماره نسخه `v2.4.1` در تاریخ ۱۴۰۵/۰۴/۲۹ منتشر شده است.
