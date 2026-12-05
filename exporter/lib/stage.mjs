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
