import { useEffect, useMemo } from "react";
import type { StoryData } from "../types/story";
import { VOICEVOX_TERMS_URL, voiceCredits } from "../utils/credits";
import { formatBytes, type OpenedPackage } from "../utils/lessonPackage";

const GROUP: Record<string, string> = {
  text: "Kịch bản",
  voice: "Giọng đọc",
  art: "Hình ảnh",
  code: "Nhân vật & cảnh vẽ bằng mã",
  sound: "Âm nhạc & hiệu ứng",
};

/**
 * Who made what, under the player (outside `.cine-player`, so recorded videos are unchanged): every voice as
 * "VOICEVOX:<character>" as VOICEVOX's terms ask, and for a lesson opened from a package its full credits and rights.
 */
export function StoryCredits({ story, pkg }: { story: StoryData; pkg: OpenedPackage | null }) {
  const voices = useMemo(() => voiceCredits(story), [story]);
  const fromPkg = pkg && pkg.manifest.id === story.id ? pkg : null;
  // what the MP4 exporter writes into the video's metadata and <out>.credits.txt
  useEffect(() => {
    (window as unknown as { __JP_CREDITS__?: unknown }).__JP_CREDITS__ = {
      story: story.id,
      title: `${story.titleJa ?? story.id}${story.titleVi ? ` — ${story.titleVi}` : ""}`,
      voices: voices.map((v) => v.credit),
      // the video's end card and description (exporter/lib/endCredits.mjs): who voices whom, who wrote it, its licence
      voiceRoles: voices.map((v) => ({ credit: v.credit, roles: v.roles })),
      titleJa: story.titleJa ?? story.id,
      titleVi: story.titleVi ?? "",
      level: story.level ?? "",
      author: story.author ?? "",
      license: story.license ?? "",
      package: fromPkg ? fromPkg.name : null,
    };
  }, [story, voices, fromPkg]);
  if (!voices.length && !fromPkg) return null;
  const size = fromPkg ? [...fromPkg.files.values()].reduce((n, f) => n + f.length, 0) : 0;
  return (
    <div className="story-credits" data-testid="story-credits">
      {fromPkg && (
        <span className="story-credits-pkg" title="Bài mở từ gói: chỉ trong tab này, không cần máy chủ">
          📦 {fromPkg.name} · {fromPkg.files.size} file · {formatBytes(size)}
        </span>
      )}
      {voices.length > 0 && (
        <span className="story-credits-voices">
          Giọng đọc:{" "}
          {voices.map((v, i) => (
            <span key={v.credit} title={v.roles.length ? `vai ${v.roles.join(", ")} · ${v.lines} câu` : undefined}>
              {i > 0 && " · "}
              {v.credit}
            </span>
          ))}{" "}
          <a href={VOICEVOX_TERMS_URL} target="_blank" rel="noopener noreferrer">
            (điều khoản)
          </a>
        </span>
      )}
      {fromPkg && (fromPkg.manifest.credits?.length || fromPkg.manifest.license) ? (
        <details className="story-credits-more">
          <summary>Ghi công & quyền sử dụng</summary>
          <ul>
            {(fromPkg.manifest.credits ?? []).map((c, i) => (
              <li key={i}>
                <b>{GROUP[c.group] ?? c.group}:</b> {c.credit}
                {c.roles?.length ? ` — vai ${c.roles.join(", ")}` : ""}
                {c.detail ? ` — ${c.detail}` : ""}
                {c.license ? ` (${c.license})` : ""}
              </li>
            ))}
          </ul>
          {fromPkg.manifest.license && (
            <p>
              Mã: {fromPkg.manifest.license.code} · Nội dung: {fromPkg.manifest.license.content} · Giọng: {fromPkg.manifest.license.voices}
            </p>
          )}
        </details>
      ) : null}
    </div>
  );
}
