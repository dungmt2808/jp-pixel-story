/**
 * Resolve public asset paths safely across localhost ("/"), GitHub Pages ("/jp-pixel-story/"),
 * and optional external CDN media hosting (`VITE_MEDIA_BASE_URL`) for heavy story MP3/PNG/MP4 assets.
 */
const HEAVY_MEDIA_RE = /^stories\/.+\.(mp3|wav|ogg|m4a|webp|png|jpg|jpeg|mp4)$/i;

function joinBase(base: string, cleanPath: string): string {
  if (!base) return cleanPath;
  return base.endsWith("/") ? `${base}${cleanPath}` : `${base}/${cleanPath}`;
}

export function resolveAssetUrlWithBase(
  rawPath: string,
  baseUrl: string,
  mediaBaseUrl = ""
): string {
  if (/^https?:\/\//i.test(rawPath)) {
    return rawPath;
  }
  const clean = rawPath.replace(/^\/+/, "");
  const media = mediaBaseUrl.trim();
  if (media && HEAVY_MEDIA_RE.test(clean)) {
    return joinBase(media, clean);
  }
  return joinBase(baseUrl || "./", clean);
}

/** a lesson package's files (utils/lessonPackage.ts): site path without the leading slash -> blob URL */
let overrides: ReadonlyMap<string, string> | null = null;

export function setAssetOverrides(map: ReadonlyMap<string, string> | null): void {
  overrides = map && map.size ? map : null;
}

export function resolveAssetUrl(rawPath: string): string {
  if (overrides) {
    const hit = overrides.get(rawPath.replace(/^\.?\/+/, ""));
    if (hit) return hit;
  }
  const env = (typeof import.meta !== "undefined" ? import.meta.env : undefined) as
    | { BASE_URL?: string; VITE_MEDIA_BASE_URL?: string }
    | undefined;
  return resolveAssetUrlWithBase(rawPath, env?.BASE_URL || "./", env?.VITE_MEDIA_BASE_URL || "");
}
