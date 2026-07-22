# 🐳 ایمیج بومیِ md2rtlpdf
#
# نکته: ایمیج رسمی puppeteer (ghcr.io/puppeteer/puppeteer) فقط linux/amd64 می‌سازد
# و روی Raspberry Pi (arm64) با «exec format error» شکست می‌خورد. به‌جایش از
# node:22-bookworm-slim استفاده می‌کنیم که هر دو معماری arm64 و amd64 را دارد و
# chromium/libreoffice را از apt (بومی برای هر معماری) نصب می‌کنیم. نتیجه: همان
# Dockerfile هم روی rpi و هم روی سیستم x86 بدون emulation کند کار می‌کند.

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    HOME=/tmp

USER root
WORKDIR /app

# 🌐 نصب chromium (برای puppeteer/PDF) + LibreOffice (برای خروجی FODT و Word XML)
#    + فونت‌های پایه و ابزارها. همه از apt و بومی برای معماری میزبان نصب می‌شوند.
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        chromium \
        libreoffice-core libreoffice-writer \
        fonts-dejavu-core fontconfig \
        libxml2-utils \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && test -x /usr/bin/chromium && echo "chromium OK"

# 🩹 پَچ باگِ صادرکننده‌ی WordML: اگر یک custom property نام خالی داشته باشد،
#    concat('o:', '') یعنی QName نامعتبر «o:» و خروجی Word XML شکست می‌خورد.
#    با پیشوند «o:Custom» نام همیشه معتبر می‌ماند.
RUN F=/usr/lib/libreoffice/share/xslt/export/common/ooo2ms_docpr.xsl \
    && sed -i "s|concat( 'o:', translate(@meta:name,string([$]foo),'_'))|concat( 'o:Custom', translate(@meta:name,string(\$foo),'_'))|" "$F" \
    && grep -q "concat( 'o:Custom', translate(@meta:name,string(\$foo)" "$F" \
    && echo "Patched WordML export XSLT"

# 🔤 نصب فونت Sahel (TTF) به‌صورت سیستم‌وار تا LibreOffice/fontconfig آن را بشناسند.
#    woff2 فقط مرورگر/puppeteer می‌خوانند؛ LibreOffice فقط TTF می‌خواند.
COPY fonts ./fonts
RUN mkdir -p /usr/share/fonts/truetype/sahel \
    && cp /app/fonts/Sahel.ttf /app/fonts/Sahel-SemiBold.ttf \
          /app/fonts/Sahel-Bold.ttf /app/fonts/Sahel-Black.ttf \
          /usr/share/fonts/truetype/sahel/ \
    && fc-cache -fv >/dev/null 2>&1 \
    && fc-list | grep -i sahel && echo "Sahel registered in fontconfig"

# 🔗 حجم اشتراک‌ها: هر سند اشتراک‌گذاری‌شده یک هفته در /data/shares می‌ماند.
ENV SHARES_DIR=/data/shares
RUN mkdir -p /data/shares && chown -R node:node /data /app

COPY --chown=node:node package.json package-lock.json ./

USER node
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force

COPY --chown=node:node src ./src

# 🚦 Dispatcher: arg اول یا «serve» (سرور وب) یا مسیر ورودی (CLI).
ENTRYPOINT ["node", "src/index.js"]

EXPOSE 3000
