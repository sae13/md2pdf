FROM ghcr.io/puppeteer/puppeteer:24.16.0

ENV NODE_ENV=production \
    PUPPETEER_EXECUTABLE_PATH=/usr/local/bin/chrome

USER root
WORKDIR /app

# 🔗 سیم‌لینک chromium برای puppeteer + نصب LibreOffice (فقط Writer/Core برای حجم کمتر)
#    و فونت‌های پایه. LibreOffice برای خروجی FODT و Word XML استفاده می‌شود.
RUN chrome_path="$(find /home/pptruser/.cache/puppeteer/chrome -type f -path '*/chrome-linux64/chrome' | head -n 1)" \
    && test -n "$chrome_path" \
    && ln -s "$chrome_path" /usr/local/bin/chrome \
    && chown pptruser:pptruser /app \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        libreoffice-core libreoffice-writer \
        fonts-dejavu-core fontconfig \
        libxml2-utils \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# 🩹 پَچ باگِ صادرکننده‌ی WordML: اگر یک custom property نام خالی داشته باشد،
#    concat('o:', '') یعنی QName نامعتبر «o:» و خروجی Word XML شکست می‌خورد.
#    با پیشوند «o:Custom» نام همیشه معتبر می‌ماند.
RUN F=/usr/lib/libreoffice/share/xslt/export/common/ooo2ms_docpr.xsl \
    && sed -i "s|concat( 'o:', translate(@meta:name,string([$]foo),'_'))|concat( 'o:Custom', translate(@meta:name,string(\$foo),'_'))|" "$F" \
    && grep -q "concat( 'o:Custom', translate(@meta:name,string(\$foo)" "$F" \
    && echo "Patched WordML export XSLT"

# 🔤 نصب فونت Sahel (TTF) به‌صورت سیستم‌وار تا LibreOffice/fontconfig آن را بشناسند.
#    woff2 فقط مرورگر/puppeteer می‌خوانند؛ LibreOffice فقط TTF می‌خواند.
COPY --chown=pptruser:pptruser fonts ./fonts
RUN mkdir -p /usr/share/fonts/truetype/sahel \
    && cp /app/fonts/Sahel.ttf /app/fonts/Sahel-SemiBold.ttf \
          /app/fonts/Sahel-Bold.ttf /app/fonts/Sahel-Black.ttf \
          /usr/share/fonts/truetype/sahel/ \
    && fc-cache -fv >/dev/null 2>&1 \
    && fc-list | grep -i sahel && echo "Sahel registered in fontconfig"

# 🔗 حجم اشتراک‌ها: هر سند اشتراک‌گذاری‌شده یک هفته در /data/shares می‌ماند.
#    مالکیت pptruser تا volume خالی اولیه هم همین مالکیت را بگیرد.
#    (ENV این‌جا گذاشته شد تا cache لایه‌های سنگین apt/fc-cache حفظ شود.)
ENV SHARES_DIR=/data/shares
RUN mkdir -p /data/shares && chown -R pptruser:pptruser /data

COPY --chown=pptruser:pptruser package.json package-lock.json ./

USER pptruser
RUN npm ci --omit=dev --ignore-scripts \
    && npm cache clean --force

COPY --chown=pptruser:pptruser src ./src

# 🚦 Dispatcher: arg اول یا «serve» (سرور وب) یا مسیر ورودی (CLI).
ENTRYPOINT ["node", "src/index.js"]

EXPOSE 3000
