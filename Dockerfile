# syntax=docker/dockerfile:1.7
#
# The render image: a lesson's MP4 made the same way on any machine (exporter/export_video.mjs). Everything that
# decides a frame is pinned:
#   - Chromium: the browser of the exporter's Playwright (1.65.2, exporter/package.json), the image pinned by digest;
#   - ffmpeg: from a dated Ubuntu snapshot (snapshot.ubuntu.com), at a fixed version;
#   - fonts: the app's (web/index.html asks Google Fonts for them) as files checked by sha256 (docker/fonts.txt), used
#     instead of the network ones (JP_LOCAL_FONTS=1 = the exporter's --local-fonts);
#   - the app: built once here from the checkout (JP_EXPORT_PREBUILT=1), with the lessons of web/public.
# Each MP4's report (<out>.timeline.json → `renderer`) names the Chromium, ffmpeg and fonts it was made with.
#
#   docker build -t jp-pixel-story-render .
#   docker run --rm -v "$PWD/out:/out" jp-pixel-story-render --story tsukimi --out /out/tsukimi.mp4
#   docker run --rm -v "$PWD:/work" jp-pixel-story-render --package /work/my-lesson.lesson.zip --out /work/my-lesson.mp4
#   docker run --rm jp-pixel-story-render --story tsukimi --check        (the timeline check, no video)
# exporter/tests/docker.test.mjs keeps this file, docker/fonts.txt and exporter/package.json in step.

ARG BASE=mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5
FROM ${BASE}

# ffmpeg (encoding, loudness, the mux) from the Ubuntu archive as it was on that day; no other repository
ARG UBUNTU_SNAPSHOT=20261201T000000Z
ARG FFMPEG_VERSION=7:6.1.1-3ubuntu5
RUN set -eux; \
    rm -f /etc/apt/sources.list.d/nodesource*; \
    sed -i -E "s#http://([a-z]+\.)?(archive|security)\.ubuntu\.com/ubuntu/?#https://snapshot.ubuntu.com/ubuntu/${UBUNTU_SNAPSHOT}/#" \
        /etc/apt/sources.list.d/ubuntu.sources; \
    apt-get update; \
    apt-get install -y --no-install-recommends "ffmpeg=${FFMPEG_VERSION}"; \
    rm -rf /var/lib/apt/lists/*

# the app's fonts as files: the same letters offline and in every build
COPY docker/fonts.txt /tmp/fonts.txt
RUN set -eu; \
    dir=/usr/share/fonts/truetype/jp-pixel-story; mkdir -p "$dir"; \
    grep -v '^#' /tmp/fonts.txt | while read -r sum url name; do \
      [ -n "$sum" ] || continue; \
      curl -fsSL --retry 3 "$url" -o "$dir/$name"; \
      echo "$sum  $dir/$name" | sha256sum -c --quiet -; \
    done; \
    fc-cache -f; \
    rm /tmp/fonts.txt

WORKDIR /app
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY exporter/package.json exporter/package-lock.json exporter/
RUN cd exporter && npm ci --no-audit --no-fund
COPY . .
RUN cd web && npm run build
# what a run writes besides its --out: Vite's bundled config (vite preview) and the default out/ (--check reports)
RUN mkdir -p web/node_modules/.vite-temp exporter/out && chmod 1777 web/node_modules/.vite-temp exporter/out

# any user can run it (`docker run --user "$(id -u):$(id -g)"` writes files you own): npm's cache under /tmp
ENV JP_LOCAL_FONTS=1 \
    JP_EXPORT_PREBUILT=1 \
    npm_config_cache=/tmp/.npm \
    npm_config_update_notifier=false
WORKDIR /app/exporter
ENTRYPOINT ["node", "export_video.mjs"]
CMD ["--help"]
