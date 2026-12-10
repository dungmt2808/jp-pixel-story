/** The stage as the exporter and lesson_frames.mjs capture it. */

/**
 * Pin `.canvas-viewport` to an exact integer multiple of the 320x200 virtual canvas
 * (960x600 = 3x by default) so every virtual pixel becomes the same number of video pixels.
 */
export async function pinStageSize(page, width) {
  const height = Math.round((width * 200) / 320);
  // Player v2 (cine-player): pin the whole player width; the stage inside keeps 16:10 = exact 3x.
  await page.addStyleTag({
    content:
      `.cine-player{width:${width}px!important;max-width:none!important}` +
      `.canvas-viewport{width:${width}px!important;height:${height}px!important;max-width:none!important;aspect-ratio:auto!important;flex:none!important}`,
  });
  const box = await page.evaluate(() => {
    const r = document.querySelector(".canvas-viewport")?.getBoundingClientRect();
    return r ? { w: r.width, h: r.height } : null;
  });
  if (!box || Math.round(box.w) !== width || Math.round(box.h) !== height) {
    console.warn(`! stage is ${JSON.stringify(box)}, wanted ${width}x${height}`);
  }
}

/**
 * What every app leaves clear of a 9:16 video (fractions of the frame; 1080x1920: x 120-888, y 288-1248): TikTok,
 * Reels and Shorts draw over the top band, the bottom 35 % and a button column on the right. The same numbers as the
 * web player's PORTRAIT_SAFE (web/src/engine/portrait.ts; tests/frames.test.mjs holds them equal).
 */
export const PORTRAIT_SAFE = { left: 120 / 1080, right: 888 / 1080, top: 288 / 1920, bottom: 1248 / 1920 };

/** the player in portrait (9:16), CSS px: the video is this times the device pixel ratio (1080x1920 = 2x) */
export const PORTRAIT_CSS = { w: 540, h: 960 };
export const ASPECTS = ["16:10", "9:16"];

/**
 * How to capture a player at `aspect` for frames `width` px wide: the browser's viewport and device pixel ratio,
 * what to add to the app's URL. 16:10 is the landscape player (the stage pinned to `width`, ratio 1); 9:16 is the
 * phone player (web engine/portrait.ts) of PORTRAIT_CSS at ratio width / 540, so 1080 gives 1080x1920.
 */
export function captureLayout(aspect = "16:10", width = 960) {
  if (!ASPECTS.includes(aspect)) throw new Error(`--aspect ${aspect}: one of ${ASPECTS.join(", ")}`);
  if (aspect === "9:16") {
    return {
      aspect,
      width,
      height: Math.round((width * 16) / 9),
      dpr: width / PORTRAIT_CSS.w,
      viewport: { width: PORTRAIT_CSS.w + 60, height: PORTRAIT_CSS.h + 60 },
      query: "&aspect=9:16",
    };
  }
  return { aspect, width, height: null, dpr: 1, viewport: { width: Math.max(1100, width + 140), height: 1000 }, query: "" };
}

/** pin the player as `captureLayout` says (the stage for 16:10, the whole phone-shaped player for 9:16) */
export async function pinPlayer(page, layout) {
  if (layout.aspect !== "9:16") return pinStageSize(page, layout.width);
  const { w, h } = PORTRAIT_CSS;
  await page.addStyleTag({
    content: `.cine-player.portrait{width:${w}px!important;height:${h}px!important;max-width:none!important;aspect-ratio:auto!important;flex:none!important}`,
  });
  // the frame's size is measured by a ResizeObserver: wait (in real time: the page's clock is paused) until the stage
  // is placed in the pinned frame
  const placed = () =>
    page.evaluate((w) => {
      const frame = document.querySelector(".cine-player.portrait .cine-frame");
      const stage = frame?.querySelector(".cine-stage");
      return !!stage && frame.clientWidth === w && stage.style.width !== "";
    }, w);
  for (let i = 0; i < 50 && !(await placed()); i++) await new Promise((r) => setTimeout(r, 50));
  const box = await page.evaluate(() => {
    const r = document.querySelector(".cine-player.portrait")?.getBoundingClientRect();
    return r ? { w: r.width, h: r.height } : null;
  });
  if (!box || Math.round(box.w) !== w || Math.round(box.h) !== h) {
    console.warn(`! portrait player is ${JSON.stringify(box)}, wanted ${w}x${h} (is the page a cinema lesson?)`);
  }
}

/**
 * What a viewer of the video would miss, at this frame: a caption whose text does not fit its box even shrunk
 * (CaptionBar's fitCaption sets `data-fits` / `data-fit`), a button or a reveal note outside the picture (in portrait
 * the frame shows a window of the stage and cuts its edges), and in portrait any of them (the caption's speaker,
 * Japanese, Vietnamese and hint lines too) outside the SAFE box the apps leave clear (`safe`: PORTRAIT_SAFE). On-stage
 * text that runs out of the safe box (name tags, telops, choices, the title card) is listed in `unsafe`, not failed:
 * the sky of the stage may sit under the apps' top band. Also whether the story is done.
 * @returns {{done: boolean, fit: number|null, text: string, cut: string[], unsafe: string[]}}
 */
export async function probeFrame(page, safe = null) {
  return page.evaluate((safe) => {
    const cap = document.querySelector(".cine-caption");
    const text = cap ? cap.innerText.replace(/\s+/g, " ").trim() : "";
    const cut = [];
    const unsafe = [];
    if (cap && cap.dataset.fits === "0") cut.push(`caption cut at ×${cap.dataset.fit}: "${text.slice(0, 90)}"`);
    const view = document.querySelector(".cine-player.portrait .cine-frame") ?? document.querySelector(".cine-stage");
    const name = (el) =>
      el.classList.contains("cine-note") ? "note" : el.classList.contains("cine-btn") ? `button "${el.textContent.trim()}"` : `${[...el.classList][0]} "${el.textContent.replace(/\s+/g, " ").trim().slice(0, 40)}"`;
    if (view) {
      const f = view.getBoundingClientRect();
      for (const el of document.querySelectorAll(".cine-stage-actions .cine-btn, .cine-note")) {
        const b = el.getBoundingClientRect();
        if (b.width && (b.left < f.left - 1 || b.right > f.right + 1 || b.top < f.top - 1 || b.bottom > f.bottom + 1)) {
          cut.push(`${name(el)} out of the picture`);
        }
      }
    }
    const player = document.querySelector(".cine-player.portrait");
    if (safe && player) {
      const p = player.getBoundingClientRect();
      const box = { left: p.left + safe.left * p.width, right: p.left + safe.right * p.width, top: p.top + safe.top * p.height, bottom: p.top + safe.bottom * p.height };
      const outside = (b) => b.left < box.left - 1 || b.right > box.right + 1 || b.top < box.top - 1 || b.bottom > box.bottom + 1;
      // a telop pops in at x1.6 (cine-telop-pop): measure it where it settles, not mid-pop
      const popping = (el) => {
        for (let n = el, k = 0; n && k < 3; n = n.parentElement, k++) {
          if (n.getAnimations?.().some((a) => a.playState === "running")) return true;
        }
        return false;
      };
      const must = ".cine-cap-speaker, .cine-cap-ja, .cine-cap-vi, .cine-cap-hint, .cine-stage-actions .cine-btn, .cine-note";
      for (const el of document.querySelectorAll(must)) {
        const b = el.getBoundingClientRect();
        if (b.width && b.height && el.textContent.trim() && !popping(el) && outside(b)) cut.push(`${name(el)} outside the apps' safe box`);
      }
      for (const el of document.querySelectorAll(".cine-tag, .cine-telop-t, .cine-telop-s, .cine-choice, .cine-titlecard")) {
        const b = el.getBoundingClientRect();
        // only what is in the picture at all (the frame cuts the stage's edges)
        const f = document.querySelector(".cine-player.portrait .cine-frame")?.getBoundingClientRect();
        const seen = f && b.right > f.left && b.left < f.right && b.bottom > f.top && b.top < f.bottom;
        if (b.width && b.height && seen && getComputedStyle(el).visibility !== "hidden" && !popping(el) && outside(b)) unsafe.push(name(el));
      }
    }
    return { done: window.__JP_STORY_DONE__ === true, fit: cap && cap.dataset.fit ? Number(cap.dataset.fit) : null, text, cut, unsafe };
  }, safe);
}
