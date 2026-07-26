# تبدیل Markdown فارسی به PDF / FODT / Word XML

این پروژه فایل Markdown دارای متن ترکیبی فارسی و انگلیسی را با کمک Docker به
سه نوع خروجی تبدیل می‌کند:

- **PDF** — با Chromium و فونت ساحل، راست‌به‌چپ بی‌نقص.
- **FODT** — فایل تختِ
  LibreOffice Writer
  (Flat ODF)، قابل ویرایش و
  git diff.
- **Word XML** — فایل تختِ
  Microsoft Word
  (WordML 2003 با پسوند `.xml`)، قابل باز شدن در
  Word
  و
  git diff.

فونت متن **ساحل** (نسخه‌ی ۳.۴.۰) است و جهت هر پاراگراف، عنوان، سلول جدول و
آیتم فهرست به‌صورت خودکار تشخیص داده می‌شود. بلوک‌ها و عبارت‌های کد همیشه
چپ‌به‌راست باقی می‌مانند.

فایل‌های فونت ساحل همراه پروژه و تحت مجوز موجود در
`fonts/LICENSE` نگهداری می‌شوند؛ بنابراین build برای دریافت فونت به اینترنت
جداگانه نیاز ندارد.

## معماری

یک **موتور تبدیل واحد** ابتدا Markdown را به HTML می‌برد (با فونت ساحل و RTL)
و سپس از همین HTML به سه خروجی شاخه می‌زند:

```
markdown ─▶ HTML
              ├─▶ PDF      (puppeteer / Chromium)
              ├─▶ FODT     (LibreOffice headless)
              └─▶ Word XML (LibreOffice headless)
```

همین موتور هم در **CLI** و هم در **سرور وب** استفاده می‌شود و همه‌چیز در یک
image داکر قرار دارد.

## پیش‌نیاز

فقط Docker لازم است. در اولین اجرا image ساخته می‌شود و دفعات بعد از همان
image استفاده خواهد شد.

ابتدا فایل اجرا را executable کنید:

```bash
chmod +x md2pdf
```

## استفاده از CLI

فرمت خروجی از روی **پسوند** فایل خروجی تشخیص داده می‌شود:

| پسوند | خروجی |
|-------|-------|
| `.pdf` | PDF |
| `.fodt` | LibreOffice Writer (Flat XML) |
| `.xml` / `.docx` | Microsoft Word (Word XML) |

```bash
./md2pdf document.md                 # → document.pdf (پیش‌فرض)
./md2pdf document.md result.fodt     # → خروجی FODT
./md2pdf document.md result.xml      # → خروجی Word XML
```

می‌توان فرمت را با `--format` نیز به‌صورت صریح گفت:

```bash
./md2pdf document.md result.dat --format wordxml
```

نام فایل و مسیر می‌تواند شامل فاصله یا حروف فارسی باشد. تصاویر با مسیر نسبی
نیز نسبت به محل فایل Markdown خوانده می‌شوند:

```markdown
![نمودار](images/chart.png)
```

### تنظیمات اختیاری PDF

اندازه کاغذ، حاشیه و حالت افقی با متغیر محیطی قابل تنظیم است (فقط برای PDF):

```bash
PDF_FORMAT=Letter PDF_MARGIN=20mm ./md2pdf document.md
PDF_LANDSCAPE=1 ./md2pdf document.md table.pdf
```

مقادیر پیش‌فرض:

- `PDF_FORMAT=A4`
- `PDF_MARGIN=16mm`
- `PDF_LANDSCAPE=0`

برای ساخت دوباره‌ی image پس از تغییر کد یا استایل:

```bash
./md2pdf --rebuild document.md
```

## استفاده از رابط تحت مرورگر

یک سرور وب سبک همراه است که مارک‌داون را به‌صورت زنده پیش‌نمایش می‌دهد و دکمه‌ی
دانلود برای هر سه فرمت دارد:

```bash
./md2pdf serve          # پورت پیش‌فرض 3000
./md2pdf serve 8080     # پورت دلخواه
```

سپس مرورگر را روی
`http://localhost:3000`
باز کنید: مارک‌داون را paste یا آپلود کنید، پیش‌نمایش زنده را ببینید و با
دکمه‌ها فایل
PDF
/
FODT
/
Word XML
را دانلود کنید.

> 💡 این حالت برای ویرایش تعاملی و امتحان سریع خروجی مناسب است.

## 🔗 اشتراک‌گذاری با لینک هش (یک هفته‌ای)

در رابط تحت مرورگر دکمه‌ی
**🔗 اشتراک‌گذاری**
وجود دارد. با زدن آن، از روی مارک‌داونِ فعلی یک **لینک عمومی** ساخته می‌شود:

- هش لینک دقیقاً
  `sha256`
  محتوای مارک‌داون است (مثل
  `sha256sum`)؛ بنابراین محتوای یکسان همیشه **همان لینک** را می‌دهد و فقط
  مدت اعتبارش تمدید می‌شود.
- لینک به‌مدت **یک هفته** معتبر است و سپس به‌صورت خودکار پاک می‌شود
  (هم هنگام خواندن، هم با یک پاک‌سازی ساعتی).
- هر کس لینک را داشته باشد می‌تواند سند را در یک صفحه‌ی فقط‌خواندنی ببیند و
  آن را به
  PDF
  /
  FODT
  /
  Word XML
  دانلود کند.

نمونه‌ی یک لینک:

```
https://example.com/s/baa17b4b5f028a54771cfe4ee36d0e9bac76f9820705452eca896b54400b46a6
```

همچنین از طریق
`?src=<هش>`
می‌توان یک سندِ اشتراک‌گذاری‌شده را مستقیماً در ویرایشگر باز کرد:

```
https://example.com/?src=baa17b4b5f028a54771cfe4ee36d0e9bac76f9820705452eca896b54400b46a6
```

### متغیرهای محیطی

- `SHARE_TTL_DAYS` — مدت اعتبار لینک به روز (پیش‌فرض
  `7`).
- `SHARES_DIR` — مسیر ذخیره‌سازی اشتراک‌ها (پیش‌فرض
  `data/shares`؛ در image داکر
  `/data/shares`).

### پایداری داده‌ها در داکر

اشتراک‌ها روی دیسک نگهداری می‌شوند تا با ری‌استارت از بین نروند. برای پایداری،
یک volume را به
`/data`
بیندازید (در
`docker-compose`
با
`volumes`):

```yaml
volumes:
  - md2rtlpdf_data:/data
```

### API

| متد | مسیر | کاربرد |
|-----|------|--------|
| `POST` | `/api/share` | `{ markdown }` → `{ id, path, expiresAt }` |
| `GET` | `/s/:id` | صفحه‌ی عمومی سند (پیش‌نمایش + دانلود) |
| `GET` | `/api/shared/:id` | `{ markdown, expiresAt }` |
| `GET` | `/api/raw/:id` | مارک‌داون خام (`text/markdown`) |
| `POST` | `/api/shorten` | `{ url, custom_slug? }` → پاسخ کوتاه‌کننده `u.fc5.ir` |

برای ارسال مستقیم یک فایل Markdown، از `jq -Rs` استفاده کنید تا کل فایل با
newlineها و کاراکترهای فارسی به‌درستی به یک رشته JSON تبدیل شود:

```bash
jq -Rs '{markdown: .}' document.md |
  curl -sS https://md.fc5.ir/api/render \
    -H 'Content-Type: application/json' \
    --data-binary @-
```

ساخت مستقیم PDF از فایل:

```bash
jq -Rs '{markdown: .}' document.md |
  curl -sS https://md.fc5.ir/api/download/pdf \
    -H 'Content-Type: application/json' \
    --data-binary @- \
    --output document.pdf
```

برای اشتراک‌گذاری فایل، همین فرمان را با مسیر `/api/share` اجرا کنید. راهنمای
کامل APIهای این سرویس و `u.fc5.ir` نیز در
`https://md.fc5.ir/forllm.txt`
قرار دارد.

> ⚠️ لینک‌ها عمومی‌اند و غیرقابل‌حدس‌بودنشان فقط به‌اندازه‌ی هش
> `sha256`
> است؛ چون هش از روی محتوا ساخته می‌شود، هر کس متنِ دقیق سند را بداند می‌تواند
> لینک را بازتولید کند. برای اسناد حساس از این قابلیت استفاده نکنید.

## آزمایش نمونه

```bash
./md2pdf examples/mixed.md examples/mixed.pdf
./md2pdf examples/mixed.md examples/mixed.fodt
./md2pdf examples/mixed.md examples/mixed.xml
```

## نکات راست‌به‌چپ و محدودیت‌ها

- جهت پایه سند با توجه به وجود متن فارسی انتخاب می‌شود.
- جهت بلوک‌های متنی با `dir="auto"` مستقل از هم تشخیص داده می‌شود.
- الگوریتم Unicode BiDi مرورگر ترتیب متن ترکیبی فارسی و انگلیسی را حفظ می‌کند.
- YAML front matter ابتدای فایل به‌عنوان metadata در نظر گرفته و چاپ نمی‌شود.
- `inline code`، بلوک‌های کد و syntax highlighting همیشه LTR هستند.
- جدول، نقل‌قول، فهرست، تصویر، لینک و Markdown استاندارد پشتیبانی می‌شوند.

### تفاوت PDF با فرمت‌های آفیس

- **PDF** راست‌به‌چپ را با Chrome به‌طور کامل و بی‌نقص رندر می‌کند.
- **FODT** و **Word XML** متن، تیترها، جداول، فهرست‌ها و کد را حفظ می‌کنند و
  نشانه‌های راست‌به‌چپ (`w:bidi` / `w:bidiVisual` در Word و `writing-mode` در
  FODT) به آن‌ها تزریق می‌شود، ولی به‌اندازه‌ی PDF تضمین‌شده نیست؛ این محدودیتِ
  ذاتیِ importerِ HTMLِ
  LibreOffice
  است.
- خروجی‌های آفیس به‌صورت **تخت و چندخطی** قالب‌بندی می‌شوند تا
  git diff
  روی متن تمیز باشد. هنگام ذخیره‌ی مجدد در
  Word
  /
  LibreOffice
  استایل‌بلاک‌ها بازنویسی می‌شوند و diff پُرسروصدا می‌شود؛ ولی diff روی
  متن/محتوای اصلی تمیز است.
