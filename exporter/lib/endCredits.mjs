/**
 * A video's credits: an end card after the lesson (both aspects) and the text to post with it (<out>.description.txt).
 * Nothing is credited over the lesson itself: the voices (VOICEVOX:<character>, as VOICEVOX's terms ask), the author
 * and the licence come at the end and in the description.
 *
 * The data is what the app shows under the player (`window.__JP_CREDITS__`, web/src/components/StoryCredits.tsx) and,
 * for a lesson package, its manifest's credits. Pure, except `showEndCredits` / `setEndCreditsOpacity` (the page).
 */

const GROUP = { text: "Kịch bản", art: "Hình ảnh", code: "Nhân vật & cảnh vẽ bằng mã", sound: "Âm nhạc & hiệu ứng" };

/** how long the end card stays (s) and how long it takes to fade in */
export const END_CREDITS_SEC = 4;
export const END_CREDITS_FADE_SEC = 0.5;

/**
 * What the end card and the description say: a title, groups of rows (`main`, `detail`), a footer.
 * @param {object|null} shown window.__JP_CREDITS__
 * @param {object|null} pkg a read lesson package (lib/lessonPackage.mjs) or null
 */
export function creditsSpec(shown, pkg = null) {
  const s = shown ?? {};
  const roles = Array.isArray(s.voiceRoles) && s.voiceRoles.length
    ? s.voiceRoles
    : (s.voices ?? []).map((credit) => ({ credit, roles: [] }));
  const groups = [];
  if (roles.length) groups.push({ label: "Giọng đọc", rows: roles.map((v) => ({ main: v.credit, detail: (v.roles ?? []).join(", ") })) });
  for (const c of pkg?.manifest.credits ?? []) {
    if (c.group === "voice") continue;
    const label = GROUP[c.group] ?? c.group;
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, rows: [] }));
    g.rows.push({ main: c.credit, detail: [c.detail, c.license].filter(Boolean).join(" · ") });
  }
  const author = String(s.author ?? "").trim();
  if (author && !groups.some((g) => g.rows.some((r) => r.main === author))) groups.push({ label: "Tác giả", rows: [{ main: author, detail: "" }] });
  const license = String(s.license ?? pkg?.manifest.license?.content ?? "").trim();
  if (license) groups.push({ label: "Giấy phép nội dung", rows: [{ main: license, detail: "" }] });
  return {
    title: String(s.titleJa ?? s.title ?? s.story ?? "").trim(),
    subtitle: [s.titleVi, s.level].filter((x) => typeof x === "string" && x.trim()).join(" · "),
    level: String(s.level ?? ""),
    groups,
    footer: "Làm bằng jp-pixel-story (mã MIT)",
  };
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** the end card's markup and style (sizes in the player's cqw: the same card at any width) */
export function endCreditsMarkup(spec, aspect = "16:10") {
  const portrait = aspect === "9:16";
  const groups = spec.groups
    .map(
      (g) =>
        `<div class="jp-ec-group"><div class="jp-ec-head">${esc(g.label)}</div>` +
        g.rows.map((r) => `<div class="jp-ec-row"><span class="jp-ec-main">${esc(r.main)}</span>${r.detail ? `<span class="jp-ec-detail">${esc(r.detail)}</span>` : ""}</div>`).join("") +
        `</div>`
    )
    .join("");
  const html =
    `<div class="jp-endcredits${portrait ? " portrait" : ""}" data-testid="end-credits" style="opacity:0">` +
    `<div class="jp-ec-inner"><div class="jp-ec-paw">🐾</div><div class="jp-ec-title">${esc(spec.title)}</div>` +
    (spec.subtitle ? `<div class="jp-ec-sub">${esc(spec.subtitle)}</div>` : "") +
    groups +
    `<div class="jp-ec-foot">${esc(spec.footer)}</div></div></div>`;
  // landscape: the player is ~960 px wide (1cqw ≈ 9.6 px); portrait: 540 px (1cqw = 5.4 px)
  const k = portrait ? 2.1 : 1;
  const css = `
.jp-endcredits{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(ellipse at 50% 40%,#151c38 0%,#070a14 70%);color:#f6eed8;text-align:center;
  font-family:var(--font-mono);padding:${4 * k}cqw}
.jp-ec-inner{display:flex;flex-direction:column;align-items:center;gap:${0.9 * k}cqw;max-width:100%}
.jp-ec-paw{font-size:${2.6 * k}cqw;line-height:1}
.jp-ec-title{font-family:var(--font-jp);font-size:${3.4 * k}cqw;color:#ffe38c;letter-spacing:.06em;text-shadow:0 ${0.25 * k}cqw 0 #000}
.jp-ec-sub{font-size:${1.35 * k}cqw;color:#9fb0d4;margin-bottom:${0.8 * k}cqw;text-wrap:balance}
.jp-ec-group{display:flex;flex-direction:column;align-items:center;gap:${0.3 * k}cqw;margin-top:${0.5 * k}cqw}
.jp-ec-head{font-size:${1.05 * k}cqw;color:#ffe38c;letter-spacing:.14em;text-transform:uppercase}
.jp-ec-row{display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:0 ${0.8 * k}cqw;font-size:${1.45 * k}cqw;line-height:1.4}
.jp-ec-main{font-family:var(--font-jp);color:#ffffff}
.jp-ec-detail{color:#9fb0d4;font-size:.86em}
.jp-ec-foot{margin-top:${1.2 * k}cqw;font-size:${1.05 * k}cqw;color:#7d8bb0}` +
    // 9:16: the card is centred in the apps' safe box (lib/stage.mjs PORTRAIT_SAFE: x 120-888, y 288-1248 of
    // 1080x1920), not in the frame, whose bottom 35 % the apps cover with their own caption
    (portrait ? `\n.jp-endcredits.portrait{padding:26.7cqw 17.8cqw 62.3cqw 11.2cqw}` : "");
  return { html, css };
}

/** put the end card over the player, transparent (setEndCreditsOpacity fades it in, frame by frame) */
export async function showEndCredits(page, spec, aspect) {
  const { html, css } = endCreditsMarkup(spec, aspect);
  await page.addStyleTag({ content: css });
  const ok = await page.evaluate((h) => {
    const player = document.querySelector(".cine-player") ?? document.querySelector(".canvas-viewport");
    if (!player) return false;
    if (getComputedStyle(player).position === "static") player.style.position = "relative";
    player.insertAdjacentHTML("beforeend", h);
    return true;
  }, html);
  if (!ok) throw new Error("no player to put the end credits on");
}

export async function setEndCreditsOpacity(page, a) {
  await page.evaluate((v) => {
    const el = document.querySelector(".jp-endcredits");
    if (el) el.style.opacity = String(v);
  }, Math.max(0, Math.min(1, a)));
}

/** the end card's opacity at frame k of it: a fade in, then held */
export function endCreditsOpacity(k, fps, fadeSec = END_CREDITS_FADE_SEC) {
  return fadeSec > 0 ? Math.min(1, (k + 1) / Math.max(1, Math.round(fadeSec * fps))) : 1;
}

/** "JLPT N5" → "#JLPTN5"; the hashtags for a post */
export function hashtags(spec) {
  const tags = ["#tiengnhat", "#hoctiengnhat"];
  const lvl = spec.level.replace(/\s+/g, "");
  if (/^JLPTN[1-5]$/i.test(lvl)) tags.push(`#${lvl.toUpperCase()}`);
  if (spec.groups.some((g) => g.rows.some((r) => r.main.startsWith("VOICEVOX")))) tags.push("#VOICEVOX");
  return tags;
}

/**
 * The text to post with the video (TikTok / Reels / Shorts / YouTube): the title, what the lesson is about (the
 * catalogue's description when there is one), the credits — every voice as VOICEVOX:<character> — and hashtags.
 */
export function descriptionText(spec, { about = "" } = {}) {
  const out = [];
  out.push(spec.subtitle ? `${spec.title} — ${spec.subtitle}` : spec.title);
  if (about.trim()) out.push("", about.trim());
  out.push("");
  for (const g of spec.groups) {
    out.push(`${g.label}: ${g.rows.map((r) => (r.detail ? `${r.main} (${r.detail})` : r.main)).join(", ")}`);
  }
  out.push(spec.footer, "", hashtags(spec).join(" "));
  return out.join("\n") + "\n";
}
