/**
 * The page's web fonts, loaded for a text before a frame is taken. Google Fonts serves a Japanese family as ~100
 * unicode-range slices, and the browser fetches a slice the first time one of its glyphs is drawn — in real time,
 * while the recording's virtual clock waits. Which slices a page already had then depended on what it had drawn
 * before: a part of a parallel render (its first scenes stepped without pictures) fetched a slice later than one page
 * did, and its frames showed a caption or a label in the fallback font until the slice came (CI: 27 frames of tsukimi
 * differed between one page and three parts). Loading every slice the lesson's text needs before frame 0 makes a
 * frame the same whatever was drawn before it, and whatever the network took.
 */

/**
 * Load, for `text`, every face of every family the page declares (each family, weight and style once; only the
 * slices whose unicode-range meets the text are fetched). Returns the faces still not loaded for it — a slice that
 * failed — as their CSS font shorthand; [] when every one is (and with the machine's fonts: no web face at all).
 */
export async function loadWebFonts(page, text) {
  return page.evaluate(async (t) => {
    const keys = new Set();
    document.fonts.forEach((f) => {
      const family = f.family.replace(/^["']|["']$/g, "");
      keys.add(`${f.style} ${String(f.weight).split(" ")[0]} 16px "${family}"`);
    });
    await Promise.all([...keys].map((k) => document.fonts.load(k, t).catch(() => [])));
    return [...keys].filter((k) => !document.fonts.check(k, t)).sort();
  }, text);
}

/** what the player can show: the lesson's characters (the page's outline, engine/storyOutline.ts) and the page's own */
export async function lessonText(page) {
  return page.evaluate(() => `${window.__JP_OUTLINE__?.glyphs ?? ""}${document.body.innerText}`);
}
