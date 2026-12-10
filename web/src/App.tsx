import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { retroAudio } from "./audio/chiptune";
import { StoryCredits } from "./components/StoryCredits";
import { StoryLibrary } from "./components/StoryLibrary";
import type { StoryCatalog, StoryCatalogEntry } from "./types/catalog";
import type { ChoukaiExamData } from "./types/choukai";
import type { DictationItem, DictationPack } from "./types/dictation";
import type { DokkaiExamData } from "./types/dokkai";
import type { GengoExamData } from "./types/gengo";
import type { StoryData } from "./types/story";
import { resolveStageEngine } from "./engine/stageEngines";
import { resolveAssetUrl } from "./utils/assetUrl";
import { nextFuriganaMode, type FuriganaMode } from "./utils/furigana";
import { parseRuby, rubyToKana } from "./utils/ruby";
import { readSharedLesson, sharedLessonParam } from "./utils/sharedLesson";
import { isStudioPreview, waitForStudioStory } from "./utils/studioPreview";
import { mountLessonPackage, openLessonPackage, packageCatalogEntry, type OpenedPackage } from "./utils/lessonPackage";
import { defaultMotionRegistry, makeMascot, setSharedMascotPack } from "./engine/mascot";
import { storyOutline } from "./engine/storyOutline";
import { isEmbedded, notifyEmbed, packageFromParent } from "./utils/embed";

/**
 * Catalog and lesson data (index.json, story.json, exam / dictation JSON): always revalidated with the
 * server, so a story published a minute ago shows up on the next load instead of after the browser's
 * cache expires (an unchanged file costs a 304). Images and audio keep the normal cache.
 */
/**
 * Studio preview only: `window.__JP_MASCOT_PROBE__(action, t)` is the pose the app's motion registry gives `action`
 * at `t` seconds (null when it does not know it), so the Studio E2E can check the preview plays the Studio's motions.
 */
function exposeMascotProbe(): void {
  (window as unknown as { __JP_MASCOT_PROBE__?: unknown }).__JP_MASCOT_PROBE__ = (action: string, t: number) => {
    const fn = defaultMotionRegistry.actions[action];
    return fn ? { ...fn(t, makeMascot("tanu", 0, 0, { action })) } : null;
  };
}

/** what tests and the MP4 exporter read about the opened lesson package */
function exposePackage(pkg: OpenedPackage): void {
  (window as unknown as { __JP_PACKAGE__?: unknown }).__JP_PACKAGE__ = {
    id: pkg.manifest.id,
    name: pkg.name,
    files: pkg.files.size,
    credits: (pkg.manifest.credits ?? []).map((c) => ({ group: c.group, credit: c.credit })),
  };
}

function fetchData(url: string): Promise<Response> {
  return fetch(url, { cache: "no-cache" });
}

function buildDictationPackFromStory(story: StoryData): DictationPack {
  const items: DictationItem[] = [];
  const seen = new Set<string>();

  const pushLine = (ln: {
    id: string;
    speakerLabel?: string;
    jaPlain: string;
    jaRuby: StoryData["scenes"][number]["lines"][number]["jaRuby"];
    vi: string;
    audioUrl?: string;
    durationSec?: number;
    mouth?: string;
    moras?: string;
    lyrics?: unknown[];
  }) => {
    // one item per clip: a reading sentence may reuse a scene line's audio (お月見), counted once; a song (`lyrics`:
    // one clip, many captions) is no sentence to write down
    if (!ln.audioUrl || ln.lyrics?.length || seen.has(ln.id) || seen.has(ln.audioUrl)) return;
    seen.add(ln.id);
    seen.add(ln.audioUrl);
    const jaKana = rubyToKana(ln.jaRuby);
    items.push({
      id: ln.id,
      speakerLabel: ln.speakerLabel,
      jaPlain: ln.jaPlain,
      jaKana,
      jaRuby: parseRuby(ln.jaRuby),
      vi: ln.vi,
      audioUrl: ln.audioUrl,
      durationSec: ln.durationSec,
      ...(ln.mouth ? { mouth: ln.mouth } : {}),
      ...(ln.moras ? { moras: ln.moras } : {}),
    });
  };

  for (const sc of story.scenes) {
    for (const ln of sc.lines ?? []) pushLine(ln);
    if (sc.minigame) {
      for (const ch of sc.minigame.choices) {
        if (ch.responseLine) pushLine(ch.responseLine);
      }
    }
    // what is said around the mini-game: counted steps (ひとつ、ふたつ…) and the lines after it
    const inter = sc.interaction;
    for (const ln of [
      ...(inter?.items ?? []).flatMap((it) => (it.line ? [it.line] : [])),
      ...(inter?.stepLines ?? []),
      ...(inter?.doneLine ? [inter.doneLine] : []),
      ...(inter?.doneLines ?? []),
    ])
      pushLine(ln);
  }
  // a lesson made in タヌ Studio may have no reading part
  for (const sent of story.reading?.sentences ?? []) {
    pushLine({ ...sent, speakerLabel: "ナレーター (Bài đọc)" });
  }

  return {
    id: story.id,
    titleJa: story.titleJa,
    titleVi: story.titleVi,
    level: story.level,
    items,
  };
}

function buildDictationPackFromDokkai(dokkai: DokkaiExamData): DictationPack {
  const items: DictationItem[] = [];
  const seen = new Set<string>();
  for (const passage of dokkai.passages) {
    for (const sent of passage.sentences) {
      if (!sent.audioUrl || seen.has(sent.id)) continue;
      seen.add(sent.id);
      items.push({
        id: sent.id,
        speakerLabel: passage.tabLabel,
        jaPlain: sent.jaPlain,
        jaKana: rubyToKana(sent.jaRuby),
        jaRuby: parseRuby(sent.jaRuby),
        vi: sent.vi,
        audioUrl: sent.audioUrl,
        durationSec: sent.durationSec,
      });
    }
  }
  return {
    id: dokkai.id,
    titleJa: dokkai.titleJa,
    titleVi: dokkai.titleVi,
    level: dokkai.level,
    items,
  };
}

// The library is the first screen; every lesson view (and the stage engine with the mascot core) is its own chunk,
// loaded when a lesson opens, so the first load no longer downloads all of them.
const CinemaStage = lazy(() => import("./components/CinemaStage").then((m) => ({ default: m.CinemaStage })));
const DictationView = lazy(() => import("./components/DictationView").then((m) => ({ default: m.DictationView })));
const JlptChoukaiView = lazy(() => import("./components/JlptChoukaiView").then((m) => ({ default: m.JlptChoukaiView })));
const JlptDokkaiView = lazy(() => import("./components/JlptDokkaiView").then((m) => ({ default: m.JlptDokkaiView })));
const JlptGengoView = lazy(() => import("./components/JlptGengoView").then((m) => ({ default: m.JlptGengoView })));
const ReadingView = lazy(() => import("./components/ReadingView").then((m) => ({ default: m.ReadingView })));

function LoadingCard() {
  return (
    <div className="app-shell app-shell-washi">
      <div className="study-status-card">
        <div className="study-status-ja">読み込み中... (Đang tải...)</div>
      </div>
    </div>
  );
}

const LazyMascotStudio = import.meta.env.DEV
  ? lazy(() => import("./components/MascotStudioView").then((m) => ({ default: m.MascotStudioView })))
  : null;

type AppMode = "stage" | "reading" | "dictation" | "choukai" | "dokkai" | "gengo" | "studio";

function parseAppMode(m: string | null): AppMode {
  if (m === "studio" && import.meta.env.DEV) return "studio";
  if (m === "choukai") return "choukai";
  if (m === "dokkai") return "dokkai";
  if (m === "gengo") return "gengo";
  if (m === "dictation") return "dictation";
  if (m === "reading") return "reading";
  return "stage";
}

/** The app: routes inside one Suspense boundary, which shows a loading card while a lesson view's chunk arrives. */
export function App() {
  return (
    <Suspense fallback={<LoadingCard />}>
      <AppRoutes />
    </Suspense>
  );
}

function AppRoutes() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialStoryId = initialParams.get("story");
  // the player of <jp-lesson> on another page (utils/embed.ts): no way out to the site's library
  const embedded = isEmbedded(window.location.search);
  const initialAutoplay = initialParams.get("autoplay") === "true";
  const initialMode: AppMode = parseAppMode(initialParams.get("mode"));

  const [catalog, setCatalog] = useState<StoryCatalogEntry[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    initialStoryId
  );
  const [autoplay, setAutoplay] = useState<boolean>(initialAutoplay);
  const [mode, setMode] = useState<AppMode>(initialMode);
  const initialScene = Math.max(0, Number.parseInt(initialParams.get("scene") ?? "0", 10) || 0);
  const [stageStartScene, setStageStartScene] = useState(initialScene);
  // `&line=K`: start the first scene at its K-th line (タヌ Studio's "listen from this line")
  const [stageStartLine, setStageStartLine] = useState(() => Math.max(0, Number.parseInt(initialParams.get("line") ?? "0", 10) || 0));
  const [story, setStory] = useState<StoryData | null>(null);
  const [dictationPack, setDictationPack] = useState<DictationPack | null>(null);
  const [choukaiExam, setChoukaiExam] = useState<ChoukaiExamData | null>(null);
  const [dokkaiExam, setDokkaiExam] = useState<DokkaiExamData | null>(null);
  const [gengoExam, setGengoExam] = useState<GengoExamData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>("all");
  const showFurigana = furiganaMode !== "off";
  const toggleSimpleFurigana = useCallback(
    () => setFuriganaMode((m) => (m === "off" ? "all" : "off")),
    []
  );
  const cycleFuriganaMode = useCallback(() => setFuriganaMode((m) => nextFuriganaMode(m)), []);
  const [showVi, setShowVi] = useState(true);
  const [showGengoVi, setShowGengoVi] = useState(false);
  const [muted, setMuted] = useState(false);
  // a lesson package (📦 Mở gói bài, or `?package=<url>`): its story and media replace the site's for this tab
  const [pkg, setPkg] = useState<OpenedPackage | null>(null);
  const [pkgNote, setPkgNote] = useState<string | null>(null);
  const [pkgLoading, setPkgLoading] = useState(() => initialParams.has("package"));
  const libraryStories = useMemo(
    () => (pkg ? [packageCatalogEntry(pkg), ...catalog.filter((c) => c.id !== pkg.manifest.id)] : catalog),
    [pkg, catalog]
  );

  // the lesson's scenes, lines and games as the exporter's timeline reads them (engine/storyOutline.ts)
  useEffect(() => {
    if (story) (window as unknown as { __JP_OUTLINE__?: unknown }).__JP_OUTLINE__ = storyOutline(story);
  }, [story]);

  // `?package=<url>`: open the package first (the MP4 exporter's `--package`, a link to a package on the web)
  useEffect(() => {
    const src = new URLSearchParams(window.location.search).get("package");
    if (!src) return;
    let cancelled = false;
    (async () => {
      try {
        // `?package=message`: the page round <jp-lesson> sends it (utils/embed.ts)
        let bytes: ArrayBuffer;
        let name: string;
        if (src === "message") {
          ({ bytes, name } = await packageFromParent());
        } else {
          const res = await fetch(src, { cache: "no-cache" });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          bytes = await res.arrayBuffer();
          name = decodeURIComponent(src.split(/[/?#]/).filter(Boolean).pop() ?? "lesson.zip");
        }
        const opened = await openLessonPackage(bytes, name);
        if (cancelled) return;
        mountLessonPackage(opened);
        exposePackage(opened);
        setPkg(opened);
        setSelectedStoryId((cur) => cur ?? opened.manifest.id);
        notifyEmbed({ type: "loaded", id: opened.manifest.id, title: opened.story.titleJa });
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = `Không mở được gói ${src === "message" ? "từ trang nhúng" : src}: ${err instanceof Error ? err.message : String(err)}`;
        setPkgNote(msg);
        setError(msg);
        notifyEmbed({ type: "error", message: msg });
      } finally {
        if (!cancelled) setPkgLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load story catalog for the Library screen
  useEffect(() => {
    let cancelled = false;
    fetchData(resolveAssetUrl("stories/index.json"))
      .then((res) => {
        if (!res.ok) throw new Error("Không tải được danh sách truyện.");
        return res.json() as Promise<StoryCatalog>;
      })
      .then((data) => {
        if (!cancelled) setCatalog(data.stories || []);
      })
      .catch(() => {
        if (!cancelled) {
          setCatalog([
            {
              id: "konbini-onigiri",
              category: "situation",
              kind: "engine",
              thumbStyle: "konbini",
              titleJa: "夜のコンビニ",
              titleVi: "Lần đầu mua cơm nắm lúc nửa đêm",
              level: "JLPT N5–N4",
              description: "Tình huống mua cơm nắm ở cửa hàng tiện lợi Nhật Bản.",
              sceneCount: 6,
              vocabCount: 6,
            },
          ]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load active story or dictation pack whenever selectedStoryId / mode changes
  useEffect(() => {
    if (!selectedStoryId || mode === "studio") {
      setStory(null);
      setDictationPack(null);
      setChoukaiExam(null);
      setDokkaiExam(null);
      setGengoExam(null);
      setError(null);
      retroAudio.stopBgm();
      return;
    }

    if (pkgLoading) return; // a `?package=` link: its story comes from the package
    let cancelled = false;
    setError(null);

    const loadData = async () => {
      if (mode === "choukai" || (selectedStoryId.endsWith("-choukai") && mode !== "dictation")) {
        setChoukaiExam(null);
        try {
          const cRes = await fetchData(
            resolveAssetUrl(`stories/${selectedStoryId}/choukai.json`)
          );
          if (!cRes.ok) {
            throw new Error(`Không tìm thấy đề nghe JLPT "${selectedStoryId}"`);
          }
          const cData = (await cRes.json()) as ChoukaiExamData;
          if (!cancelled) {
            setChoukaiExam(cData);
            if (mode !== "choukai") setMode("choukai");
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      if (mode === "dokkai" || (selectedStoryId.endsWith("-dokkai") && mode !== "dictation")) {
        setDokkaiExam(null);
        try {
          const dRes = await fetchData(
            resolveAssetUrl(`stories/${selectedStoryId}/dokkai.json`)
          );
          if (!dRes.ok) {
            throw new Error(`Không tìm thấy đề đọc JLPT "${selectedStoryId}"`);
          }
          const dData = (await dRes.json()) as DokkaiExamData;
          if (!cancelled) {
            setDokkaiExam(dData);
            if (mode !== "dokkai") setMode("dokkai");
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      if (mode === "gengo" || selectedStoryId.endsWith("-gengo")) {
        setGengoExam(null);
        try {
          const gRes = await fetchData(
            resolveAssetUrl(`stories/${selectedStoryId}/gengo.json`)
          );
          if (!gRes.ok) {
            throw new Error(`Không tìm thấy đề Từ vựng & Ngữ pháp "${selectedStoryId}"`);
          }
          const gData = (await gRes.json()) as GengoExamData;
          if (!cancelled) {
            setGengoExam(gData);
            if (mode !== "gengo") setMode("gengo");
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      if (mode === "dictation") {
        setDictationPack(null);
        // 0. A lesson of its own — opened from a package or sent as a link — is practised as IT is: the site's
        //    dictation.json / story.json of a lesson with the same id is another text (a Hachiko opened from a package
        //    used to grade the website's sentences, under the package's voices)
        try {
          const own =
            pkg && pkg.manifest.id === selectedStoryId
              ? pkg.story
              : sharedLessonParam(window.location.hash)
                ? await readSharedLesson(window.location.hash, selectedStoryId)
                : null;
          if (cancelled) return;
          if (own) {
            setStory(own);
            setDictationPack(buildDictationPackFromStory(own));
            return;
          }
          if (sharedLessonParam(window.location.hash)) {
            throw new Error("Link bài học bị hỏng hoặc không đầy đủ — nhờ người gửi chép lại link.");
          }
        } catch (err: unknown) {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
          return;
        }
        // 1. Prefer dedicated dictation.json (used by standalone stories & JLPT choukai)
        try {
          const dRes = await fetchData(
            resolveAssetUrl(`stories/${selectedStoryId}/dictation.json`)
          );
          if (dRes.ok) {
            const pack = (await dRes.json()) as DictationPack;
            const catItem = catalog.find((c) => c.id === selectedStoryId);
            if (catItem?.kind === "standalone" && catItem.href) {
              pack.backHref = catItem.href;
            }
            if (!cancelled) setDictationPack(pack);
            return;
          }
        } catch {
          // fallback
        }

        // 2. If it's a JLPT Dokkai pack, auto-build DictationPack from dokkai.json
        if (selectedStoryId.endsWith("-dokkai")) {
          try {
            const dkRes = await fetchData(
              resolveAssetUrl(`stories/${selectedStoryId}/dokkai.json`)
            );
            if (!dkRes.ok) {
              throw new Error(`Không tìm thấy dữ liệu đọc hiểu cho "${selectedStoryId}"`);
            }
            const dkData = (await dkRes.json()) as DokkaiExamData;
            if (!cancelled) {
              setDokkaiExam(dkData);
              setDictationPack(buildDictationPackFromDokkai(dkData));
            }
          } catch (err: unknown) {
            if (!cancelled) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }
          return;
        }

        // 3. Otherwise build DictationPack automatically from story.json
        try {
          const sRes = await fetchData(resolveAssetUrl(`stories/${selectedStoryId}/story.json`));
          if (!sRes.ok) {
            throw new Error(`Không tìm thấy dữ liệu luyện nghe cho "${selectedStoryId}"`);
          }
          const sData = (await sRes.json()) as StoryData;
          if (!cancelled) {
            setStory(sData);
            setDictationPack(buildDictationPackFromStory(sData));
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }
        return;
      }

      // Stage or Reading mode: load story.json
      setStory(null);
      try {
        // a lesson opened from a package plays the package's story (its media resolve to the package's blob URLs)
        if (pkg && pkg.manifest.id === selectedStoryId) {
          if (!cancelled) setStory(pkg.story);
          return;
        }
        // タヌ Studio's lesson tab: play its unsaved edit (falls back to the saved file)
        if (isStudioPreview(window.location.search, window.parent !== window)) {
          const edited = await waitForStudioStory(selectedStoryId);
          if (edited) {
            if (!cancelled) {
              // the studio's unsaved motions / characters stand in for the bundled ones (before the stage installs)
              setSharedMascotPack(edited.motions, edited.characters);
              exposeMascotProbe();
              setStory(edited.story as unknown as StoryData);
            }
            return;
          }
        }
        // a lesson sent as a link (タヌ Studio "Chia sẻ"): the story is in the URL fragment
        if (sharedLessonParam(window.location.hash)) {
          const shared = await readSharedLesson(window.location.hash, selectedStoryId);
          if (cancelled) return;
          if (!shared) throw new Error("Link bài học bị hỏng hoặc không đầy đủ — nhờ người gửi chép lại link.");
          setStory(shared);
          return;
        }
        const res = await fetchData(
          resolveAssetUrl(`stories/${selectedStoryId}/story.json`)
        );
        if (!res.ok) throw new Error(`Không tìm thấy story "${selectedStoryId}"`);
        const data = (await res.json()) as StoryData;
        if (!cancelled) setStory(data);
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [selectedStoryId, mode, catalog, pkg, pkgLoading]);

  // Support browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const p = new URLSearchParams(window.location.search);
      setSelectedStoryId(p.get("story"));
      setAutoplay(p.get("autoplay") === "true");
      setMode(parseAppMode(p.get("mode")));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const updateUrl = (
    storyId: string | null,
    nextMode: AppMode,
    isAutoplay = false
  ) => {
    const url = new URL(window.location.href);
    // a shared lesson (#lesson=…) belongs to its story only
    if (url.searchParams.get("story") !== storyId) url.hash = "";
    if (storyId) {
      url.searchParams.set("story", storyId);
    } else {
      url.searchParams.delete("story");
    }
    if (
      nextMode === "dictation" ||
      nextMode === "reading" ||
      nextMode === "choukai" ||
      nextMode === "dokkai" ||
      nextMode === "gengo"
    ) {
      url.searchParams.set("mode", nextMode);
    } else {
      url.searchParams.delete("mode");
    }
    if (isAutoplay) {
      url.searchParams.set("autoplay", "true");
    } else {
      url.searchParams.delete("autoplay");
    }
    window.history.pushState({}, "", url.toString());
  };

  const handleSelectStory = useCallback((storyId: string, isAutoplay: boolean) => {
    updateUrl(storyId, "stage", isAutoplay);
    setAutoplay(isAutoplay);
    setMode("stage");
    setStageStartScene(0);
    setStageStartLine(0);
    setSelectedStoryId(storyId);
  }, []);

  const handleOpenPackageFile = useCallback(
    async (file: File) => {
      setPkgNote(`Đang mở ${file.name}…`);
      try {
        const opened = await openLessonPackage(await file.arrayBuffer(), file.name);
        mountLessonPackage(opened);
        exposePackage(opened);
        setPkg(opened);
        setPkgNote(null);
        handleSelectStory(opened.manifest.id, false);
      } catch (err: unknown) {
        setPkgNote(`Không mở được ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [handleSelectStory]
  );

  const handleOpenDictation = useCallback((storyId: string) => {
    retroAudio.stopBgm();
    updateUrl(storyId, "dictation", false);
    setAutoplay(false);
    setMode("dictation");
    setSelectedStoryId(storyId);
  }, []);

  const handleOpenChoukai = useCallback((examId: string) => {
    retroAudio.stopBgm();
    updateUrl(examId, "choukai", false);
    setAutoplay(false);
    setMode("choukai");
    setSelectedStoryId(examId);
  }, []);

  const handleOpenDokkai = useCallback((examId: string) => {
    retroAudio.stopBgm();
    updateUrl(examId, "dokkai", false);
    setAutoplay(false);
    setMode("dokkai");
    setSelectedStoryId(examId);
  }, []);

  const handleOpenGengo = useCallback((examId: string) => {
    retroAudio.stopBgm();
    updateUrl(examId, "gengo", false);
    setAutoplay(false);
    setMode("gengo");
    setSelectedStoryId(examId);
  }, []);

  const handleOpenLibrary = useCallback(() => {
    retroAudio.stopBgm();
    updateUrl(null, "stage", false);
    setSelectedStoryId(null);
    setAutoplay(false);
    setMode("stage");
  }, []);

  if (import.meta.env.DEV && mode === "studio" && LazyMascotStudio) {
    return (
      <div className="app-shell app-shell-washi">
        <Suspense fallback={<div className="study-status-card"><div className="study-status-ja">読み込み中...</div></div>}>
          <LazyMascotStudio onBack={handleOpenLibrary} />
        </Suspense>
      </div>
    );
  }

  if (!selectedStoryId) {
    return (
      <div className="app-shell app-shell-washi">
        <StoryLibrary
          stories={libraryStories}
          onOpenPackage={handleOpenPackageFile}
          packageNote={pkgNote}
          onSelectStory={handleSelectStory}
          onSelectDictation={handleOpenDictation}
          onSelectChoukai={handleOpenChoukai}
          onSelectDokkai={handleOpenDokkai}
          onSelectGengo={handleOpenGengo}
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="app-shell app-shell-washi">
        <div className="study-status-card">
          <div className="study-status-ja">Lỗi tải dữ liệu: {error}</div>
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="washi-btn-play"
              onClick={handleOpenLibrary}
            >
              ← Quay về thư viện
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "choukai") {
    if (!choukaiExam) {
      return (
        <div className="app-shell app-shell-washi">
          <div className="study-status-card">
            <div className="study-status-ja">読み込み中... (Đang tải đề luyện nghe JLPT...)</div>
          </div>
        </div>
      );
    }
    return (
      <div className="app-shell app-shell-washi">
        <JlptChoukaiView
          exam={choukaiExam}
          showFurigana={showFurigana}
          onToggleFurigana={toggleSimpleFurigana}
          onOpenLibrary={handleOpenLibrary}
          onOpenDictation={() => handleOpenDictation(choukaiExam.id)}
        />
      </div>
    );
  }

  if (mode === "dokkai") {
    if (!dokkaiExam) {
      return (
        <div className="app-shell app-shell-washi">
          <div className="study-status-card">
            <div className="study-status-ja">読み込み中... (Đang tải đề đọc hiểu JLPT...)</div>
          </div>
        </div>
      );
    }
    return (
      <div className="app-shell app-shell-washi">
        <JlptDokkaiView
          exam={dokkaiExam}
          showFurigana={showFurigana}
          onToggleFurigana={toggleSimpleFurigana}
          onOpenLibrary={handleOpenLibrary}
          onOpenDictation={() => handleOpenDictation(dokkaiExam.id)}
          onOpenMondai5={(storyId) => handleSelectStory(storyId, false)}
        />
      </div>
    );
  }

  if (mode === "gengo") {
    if (!gengoExam) {
      return (
        <div className="app-shell app-shell-washi">
          <div className="study-status-card">
            <div className="study-status-ja">読み込み中... (Đang tải đề Từ vựng &amp; Ngữ pháp JLPT...)</div>
          </div>
        </div>
      );
    }
    return (
      <div className="app-shell app-shell-washi">
        <JlptGengoView
          exam={gengoExam}
          showFurigana={showFurigana}
          showVi={showGengoVi}
          onToggleFurigana={toggleSimpleFurigana}
          onToggleVi={() => setShowGengoVi((v) => !v)}
          onOpenLibrary={handleOpenLibrary}
          onOpenDokkai={handleOpenDokkai}
          onOpenChoukai={handleOpenChoukai}
        />
      </div>
    );
  }

  if (mode === "dictation") {
    if (!dictationPack) {
      return (
        <div className="app-shell app-shell-washi">
          <div className="study-status-card">
            <div className="study-status-ja">読み込み中... (Đang tải bài luyện nghe...)</div>
          </div>
        </div>
      );
    }

    const catEntry = catalog.find((c) => c.id === selectedStoryId);
    const isChoukaiPack = catEntry?.kind === "jlpt-choukai" || selectedStoryId.endsWith("-choukai");
    const isDokkaiPack = catEntry?.kind === "jlpt-dokkai" || selectedStoryId.endsWith("-dokkai");
    const isEngineStory =
      !catEntry || (catEntry.kind !== "standalone" && !isChoukaiPack && !isDokkaiPack);

    return (
      <div className="app-shell app-shell-washi">
        <DictationView
          pack={dictationPack}
          showFurigana={showFurigana}
          onToggleFurigana={toggleSimpleFurigana}
          onOpenLibrary={handleOpenLibrary}
          onBackToStory={
            isChoukaiPack
              ? () => handleOpenChoukai(selectedStoryId)
              : isDokkaiPack
                ? () => handleOpenDokkai(selectedStoryId)
                : isEngineStory
                  ? () => {
                      updateUrl(selectedStoryId, "stage", false);
                      setMode("stage");
                    }
                  : undefined
          }
        />
      </div>
    );
  }

  if (!story) {
    return (
      <div className="app-shell app-shell-washi">
        <div className="study-status-card">
          <div className="study-status-ja">読み込み中... (Đang tải...)</div>
        </div>
      </div>
    );
  }

  return (
    <div className={`app-shell ${mode === "reading" ? "app-shell-washi app-shell-reading" : ""}`}>
      {mode === "stage" && resolveStageEngine(story) === "cinema" ? (
        <>
        <CinemaStage
          key={`${story.id}-${autoplay ? "auto" : "play"}-${stageStartScene}-${stageStartLine}`}
          story={story}
          startScene={stageStartScene}
          startLine={stageStartLine}
          furiganaMode={furiganaMode}
          showVi={showVi}
          muted={muted}
          autoplay={autoplay}
          onCycleFurigana={cycleFuriganaMode}
          onToggleVi={() => setShowVi((v) => !v)}
          onToggleMute={() => setMuted((m) => !m)}
          onClose={embedded ? undefined : handleOpenLibrary}
          onOpenReading={() => {
            updateUrl(story.id, "reading", false);
            setMode("reading");
          }}
          onOpenDictation={() => handleOpenDictation(story.id)}
        />
        <StoryCredits story={story} pkg={pkg} />
        </>
      ) : mode === "stage" ? (
        <div className="subtitle-box">
          <div className="subtitle-ja">
            「{story.engine ?? "?"}」ステージはもうサポートされていません。
          </div>
          <div className="subtitle-vi">
            Truyện này dùng stage cũ đã bị gỡ — chuyển story.json sang engine "cinema" (xem story-schema.md).
          </div>
        </div>
      ) : (
        <ReadingView
          story={story}
          showFurigana={furiganaMode}
          showVi={showVi}
          onToggleFurigana={cycleFuriganaMode}
          onToggleVi={() => setShowVi((v) => !v)}
          onBackToStory={(sceneIdx) => {
            setStageStartScene(sceneIdx ?? 0);
            setStageStartLine(0);
            updateUrl(story.id, "stage", false);
            setMode("stage");
          }}
          onOpenLibrary={handleOpenLibrary}
          onOpenDictation={() => handleOpenDictation(story.id)}
        />
      )}
    </div>
  );
}

export default App;
