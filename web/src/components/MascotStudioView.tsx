import { useEffect, useRef, useState } from "react";
import {
  BUILTIN_ACTIONS,
  BUILTIN_MASCOT_KEYS,
  MASCOT_COSTUME_KEYS,
  defaultMascotCast,
  defaultMotionRegistry,
  groundShadow,
  lipTimeline,
  mouthAtMascot,
  stepSprings,
  type RasterCacheStats,
} from "../engine/mascot";
import { VIRTUAL_H, VIRTUAL_W } from "../engine/pixelRenderer";

interface MascotStudioViewProps {
  onBack: () => void;
}

const ACTION_KEYS = Object.keys(BUILTIN_ACTIONS);

/**
 * Dev-only TypeScript Mascot Studio workbench (?mode=studio in Vite dev server).
 * Completely tree-shaken out of production builds via import.meta.env.DEV in App.tsx.
 */
export function MascotStudioView({ onBack }: MascotStudioViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [who, setWho] = useState<string>("tanu");
  const [costume, setCostume] = useState<string>("");
  const [action, setAction] = useState<string>("idle");
  const [scale, setScale] = useState<number>(3);
  const [facing, setFacing] = useState<1 | -1>(1);
  const [springsOn, setSpringsOn] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [kana, setKana] = useState<string>("");
  const [cacheStats, setCacheStats] = useState<RasterCacheStats>(() => defaultMascotCast.rasterCacheStats());

  const stateRef = useRef({ who, costume, action, scale, facing, springsOn, showGrid, kana });
  stateRef.current = { who, costume, action, scale, facing, springsOn, showGrid, kana };

  useEffect(() => {
    const hi = canvasRef.current;
    if (!hi) return;
    const lo = loCanvasRef.current ?? document.createElement("canvas");
    lo.width = VIRTUAL_W;
    lo.height = VIRTUAL_H;
    loCanvasRef.current = lo;

    const lctx = lo.getContext("2d");
    const hctx = hi.getContext("2d");
    if (!lctx || !hctx) return;

    let raf = 0;
    let last = performance.now();
    let t0 = last;
    let inst = defaultMascotCast.makeMascot(stateRef.current.who, VIRTUAL_W / 2, VIRTUAL_H - 22, {
      s: stateRef.current.scale,
      facing: stateRef.current.facing,
      action: stateRef.current.action,
    });
    let frameCounter = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const elapsed = (now - t0) / 1000;
      const cur = stateRef.current;

      if (inst.key !== cur.who) {
        inst = defaultMascotCast.makeMascot(cur.who, VIRTUAL_W / 2, VIRTUAL_H - 22, {
          s: cur.scale,
          facing: cur.facing,
          action: cur.action,
        });
      }
      const [cosName, extra] = cur.costume.split("+");
      inst.s = cur.scale;
      inst.facing = cur.facing;
      inst.costume = cosName || undefined;
      inst.costumeOpts = extra === "kasa" ? { kasa: true } : {};
      defaultMascotCast.setAction(inst, cur.action, elapsed);
      if (cur.action === "walk" || cur.action === "run" || cur.action === "roll") {
        inst.dist = elapsed * (cur.action === "run" ? 48 : 30);
      }

      defaultMascotCast.updatePose(inst, elapsed, defaultMotionRegistry);
      if (cur.kana.trim()) {
        const tl = lipTimeline(cur.kana.trim());
        const mShape = mouthAtMascot(tl, elapsed % Math.max(0.2, tl.duration));
        if (mShape) inst.pose.mouth = mShape;
      }
      if (cur.springsOn) stepSprings(inst, dt);

      lctx.fillStyle = "#d7ebd9";
      lctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      lctx.fillStyle = "#b9d6a8";
      lctx.fillRect(0, VIRTUAL_H - 24, VIRTUAL_W, 24);
      groundShadow(lctx, inst.x, inst.y, inst.def.height * inst.s, inst.pose.hop || 0);
      defaultMascotCast.drawMascot(lctx, inst);

      hctx.imageSmoothingEnabled = false;
      hctx.clearRect(0, 0, hi.width, hi.height);
      hctx.drawImage(lo, 0, 0, VIRTUAL_W, VIRTUAL_H, 0, 0, hi.width, hi.height);

      if (cur.showGrid) {
        const sx = hi.width / VIRTUAL_W;
        hctx.save();
        hctx.lineWidth = 1;
        for (let x = 0; x <= VIRTUAL_W; x += 20) {
          hctx.strokeStyle = x % 100 === 0 ? "rgba(20,30,25,0.4)" : "rgba(20,30,25,0.16)";
          hctx.beginPath();
          hctx.moveTo(x * sx + 0.5, 0);
          hctx.lineTo(x * sx + 0.5, hi.height);
          hctx.stroke();
        }
        for (let y = 0; y <= VIRTUAL_H; y += 20) {
          hctx.strokeStyle = y % 100 === 0 ? "rgba(20,30,25,0.4)" : "rgba(20,30,25,0.16)";
          hctx.beginPath();
          hctx.moveTo(0, y * sx + 0.5);
          hctx.lineTo(hi.width, y * sx + 0.5);
          hctx.stroke();
        }
        hctx.restore();
      }

      if (++frameCounter % 15 === 0) {
        setCacheStats(defaultMascotCast.rasterCacheStats());
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div style={{ maxWidth: 1020, margin: "0 auto", padding: 20, fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <button type="button" className="washi-btn-play" onClick={onBack}>
          ← Quay về thư viện
        </button>
        <h2 style={{ margin: 0, fontSize: 18 }}>タヌ Studio Dev Mode (TypeScript Engine)</h2>
        <span style={{ marginLeft: "auto", fontSize: 12, opacity: 0.75 }}>
          Raster cache: {cacheStats.size} entries · {cacheStats.hits} hits / {cacheStats.misses} misses
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 290px", gap: 16, alignItems: "start" }}>
        <canvas
          ref={canvasRef}
          width={VIRTUAL_W * 3}
          height={VIRTUAL_H * 3}
          style={{
            width: "100%",
            height: "auto",
            imageRendering: "pixelated",
            borderRadius: 10,
            border: "2px solid #2b2d3b",
            background: "#151823",
          }}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, background: "#f7f3e9", borderRadius: 10, border: "1px solid #d9cdb4" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            Nhân vật
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              {BUILTIN_MASCOT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k} ({defaultMascotCast.get(k)?.name ?? k})
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            Trang phục
            <select value={costume} onChange={(e) => setCostume(e.target.value)}>
              <option value="">(mặc định)</option>
              {MASCOT_COSTUME_KEYS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            Động tác
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              {ACTION_KEYS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            Tỉ lệ ({scale}×)
            <input type="range" min={1} max={4} step={0.5} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
          </label>

          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <button type="button" onClick={() => setFacing((f) => (f === 1 ? -1 : 1))}>
              Hướng: {facing === 1 ? "Phải →" : "← Trái"}
            </button>
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={springsOn} onChange={(e) => setSpringsOn(e.target.checked)} />
              Lò xo
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
              Lưới 320×200
            </label>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
            Thử nhép môi (kana)
            <input
              type="text"
              value={kana}
              onChange={(e) => setKana(e.target.value)}
              placeholder="あいうえお・こんにちは！"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
