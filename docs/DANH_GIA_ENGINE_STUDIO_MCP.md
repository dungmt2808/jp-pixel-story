# Đánh giá jp-pixel-story — engine, タヌ Studio và MCP (12/2026)

Tôi đánh giá trên `main` @ `dd284ad` (sau PR #16). Tôi đọc mã, chạy test, đo thực tế và đối chiếu với
Remotion, HyperFrames, PixelLab, Motion Canvas/Revideo. Các trang tài liệu của Remotion và PixelLab bị chặn mạng trong
phiên này, nên phần so sánh dựa trên kết quả tìm kiếm (nguồn ở cuối) và README của HyperFrames.

---

## 0. Tóm tắt

**Nhận định chung:** Đây là một hệ "soạn bài học → video" do AI agent điều khiển, đã chín hơn hầu hết dự án cùng
loại về **kỷ luật kiểm thử, tính tất định khi xuất video và độ an toàn khi agent sửa dữ liệu**. Điểm làm tốt nhất
của MCP là cho Studio và agent dùng chung một mã: `lesson_edit` chạy chính `lesson.js` của nút bấm, nên bấm nút hay
gọi lệnh đều ra cùng một bài học. Kèm theo đó là kiểm tra version, batch "tất cả hoặc không", dry-run có diff và
validator chặn trước khi lưu.

Ba điểm yếu lớn đều thuộc kiến trúc, không phải lỗi vặt:

1. **Player không tua được (not seekable).** Bài học chạy như một máy trạng thái thời gian thực (timer +
   `performance.now()` + React state), không phải `frame = f(t)` như Remotion/HyperFrames. Hệ quả: tab Bài học không
   có timeline để kéo, không render song song được, muốn xem "câu l05" phải phát lại từ đầu cảnh. Xuất video đo
   được **~3× chậm hơn thời gian thực**.
2. **Định dạng `story.json` không có nguồn chuẩn duy nhất.** Có 4 nơi cùng mô tả nó: `web/src/types/story.ts`,
   `content_validator.py`, `lesson.js` `quickCheck`, `story-schema.md`. Không có JSON Schema. Chẩn đoán là chuỗi
   văn bản mà MCP phải tách bằng regex.
3. **Bề mặt MCP lớn và còn "kiểu cũ".** 53 tool, ~18k token định nghĩa. Không dùng resources, prompts, ảnh trả
   trực tiếp, `structuredContent`, `isError` hay progress notification, dù SDK `mcp 2.3` đang dùng có sẵn tất cả
   (kể cả MCP Apps).

**10 việc nên làm trước** (chi tiết ở §9):

| # | Việc | Loại | Công |
|---|------|------|------|
| 1 | Kiểm `Host` cho mọi request GET của `studio_server.py` (hiện chỉ PUT/POST) | bảo mật | 0,5 ngày |
| 2 | Khoá file liên tiến trình + file tạm tên riêng khi ghi `story.json` / `index.json` (MCP và Studio ghi chung) | đúng đắn | 1 ngày |
| 3 | Tool có tham số đường dẫn: neo đường dẫn tương đối vào gốc repo, chặn ghi ra ngoài repo / `exporter/out` | an toàn, UX | 1 ngày |
| 4 | Lỗi MCP trả `isError`; preview / export trả kèm **ảnh thu nhỏ inline**; pin `mcp>=2.3,<3` | MCP | 1–2 ngày |
| 5 | Chia toolset (`JP_STUDIO_TOOLSETS`), chuyển tài liệu dài sang **MCP resources + prompts** | MCP | 3–4 ngày |
| 6 | Chẩn đoán có cấu trúc `{code, severity, path, message, fix}` dùng chung cho 3 validator | kiến trúc | 1 tuần |
| 7 | JSON Schema sinh từ `story.ts` (như `mascot/schema.json`), dùng cho validator, form Studio và MCP | kiến trúc | 1 tuần |
| 8 | Exporter render song song theo đoạn (N tiến trình, ghép bằng concat) + phụ đề SRT/VTT | hiệu năng | 1 tuần |
| 9 | Studio "một lệnh": `studio_server.py` tự phục vụ `web/dist` cho khung xem thử | UX | 1–2 ngày |
| 10 | **Timeline biên dịch** (`planLesson → Timeline`, `renderAt(t)`) → player tua được, timeline trong Studio | kiến trúc | 4–6 tuần |

---

## 1. Phạm vi và những gì đã chạy

| Hạng mục | Kết quả |
|---|---|
| `cd mcp-server && PYTHONPATH=. uv run pytest` | **260 passed** (88 s) |
| `cd web && npm test` (utils, engine, direction, 30 test Studio, 5 test parity mascot) | **qua hết** |
| `cd web && npm run build:site` | qua (CinemaStage chunk 128 kB, index 312 kB) |
| `cd exporter && npm test` (timeline, credits, package, frames, encode) | **qua hết** |
| `cd exporter && npm run test:mcp` (server.py qua stdio → bài → gói → MP4) | **8/8 qua**; giọng lệch tối đa 0 ms |
| Xuất thật `aisatsu-ichinichi` 16:10 | 76,8 s video / 2.304 khung trong **234 s** (4 vCPU) → **~3,05× thời gian thực, ~9,8 fps**; −16,1 LUFS / −1,8 dBTP |
| `tools/list` của MCP | 53 tool, 62.688 ký tự (~18k token); dài nhất: `song_check` 1.747, `lesson_edit` 1.504 ký tự mô tả |
| `lesson_get` bài dài (`gongitsune`) | ~17,5k ký tự (~5k token), vừa sức một câu trả lời MCP |
| Chụp màn hình タヌ Studio (4 tab) | không lỗi trang; khung xem thử tab Bài học cần app chạy riêng (xem §5) |

Chưa chạy (để dành CI): `check:all`, `test:e2e`, `test:input`, `test:studio`, `test:authoring`, `test:drafts`,
`test:props`, `test:media`, `test:package`, `test:site`.

---

## 2. Kiến trúc hiện tại (tóm lược)

```
            ┌──────────── タヌ Studio (labs/mascot-motion/studio.html + studio.js, JS thuần) ─────────────┐
 người  ──▶ │ tab Chuyển động · Nhân vật · Cảnh · Bài học  ──HTTP──▶ studio_server.py (127.0.0.1:8765)      │
            └───────────────┬────────────────────────────────────────────┬────────────────────────────────┘
                            │ cùng lesson.js (MM.Lesson)                 │ save / validate / voice / package / mp4
 agent ──MCP stdio──▶ server.py ─▶ lesson_tools.py ─▶ node lesson_cli.mjs (import mm.js: lõi, world*.js, lesson.js …)
                            │                         └▶ studio_server.py (import như module)
                            ▼
                 web/public/stories/<id>/story.json  ◀── art-src/<id>/build_story.py (bài sinh từ script, rule 14)
                            │
        validator: lesson.js quickCheck (JS) · content_validator.py · direction.py (Python) · story.ts (TS)
                            │
                 React player (CinemaStage + web/src/engine; mascot core TS = bản port của labs JS, parity test)
                            │
   exporter: Playwright clock.pauseAt → mỗi khung el.screenshot(PNG) → ffmpeg H.264 BT.709 → mix âm −16 LUFS → đọc lại
                            │
                 <id>.lesson.zip (manifest + sha256 + credits)  ·  MP4 16:10 / 9:16 + description + credits
```

---

## 3. Điểm mạnh (nên giữ)

- **Test như sản phẩm thương mại.** 260 pytest, test pixel-parity giữa hai lõi mascot, 12 bộ E2E. Có cả một E2E
  mà "agent" chỉ nói giao thức MCP, làm bài học tới MP4, rồi đo độ lệch tiếng–hình ≤ 50 ms. Hiếm repo nào có.
- **MCP "cùng mã với nút bấm".** `lesson_tools.cli()` chạy `lesson.js` qua `lesson_cli.mjs` (lúc đánh giá: trong `vm`; nay
  `import` ES module, P2-11 bước 4), nên không có bản sao logic nào bị lệch. Thêm vào đó:
  - batch op "tất cả hoặc không", `save=False` trả `changes` (đường dẫn JSON, trước/sau);
  - kiểm `base_version` (sha256 của file), validator chặn trước khi lưu;
  - chặn sửa bài sinh từ script (rule 14), `needs_voice` gộp một danh sách.
- **Tác vụ dài làm thành job.** `lesson_preview` và `lesson_export_mp4` chờ tối đa 50 s, gọi lại cùng tham số thì nối
  vào job đang chạy. Kết quả có khung hình theo cảnh/câu để agent tự xem. Đây là thiết kế thực dụng cho giới hạn
  thời gian của client MCP.
- **Annotations đầy đủ** (`readOnlyHint` / `destructiveHint` / `idempotentHint`) và có test.
- **Xuất video tất định và "chuẩn phát sóng".** `page.clock.pauseAt` trước khi app chạy (có ghi chú vì sao không
  dùng `install()`), gắn tag BT.709, chuẩn hoá −16 LUFS có limiter, `+faststart`. Sau khi xuất còn đọc lại MP4 để
  kiểm số khung, tag và độ lớn. Kiểm bố cục từng khung: phụ đề bị cắt, nút ngoài vùng an toàn 9:16.
- **Direction kit dạng dữ liệu** (`directions.json` dùng chung cho player, validator và MCP). Có luật dựng phim
  `[Jump Cut]`, `[180 Rule]`, `[Establishing]`, có `interpolate` / `spring` kiểu Remotion. Hướng này giống
  HyperFrames "skills + lint".
- **Gói bài `.lesson.zip`.** Manifest kèm sha256, cấm đường dẫn lạ, cấm media http, ghi công VOICEVOX theo từng nhân
  vật, có giấy phép. Gói chỉ chứa dữ liệu (không có JS), nên mở gói lạ an toàn.
- **`song_maker.py`.** Agent viết bản nhạc dạng JSON (nốt, hợp âm, bè), VOICEVOX hát, công cụ đo cao độ từng nốt.
  Chưa thấy công cụ mã nguồn mở nào khác làm được.
- **Bảo mật khung xem thử:** `postMessage` kiểm `origin` (`studioPreview.ts`). Studio chỉ bind `127.0.0.1`; PUT/POST
  kiểm `Host`, `Origin` và `Sec-Fetch-Site`.

---

## 4. MCP server — chi tiết

### 4.1 Vấn đề và rủi ro

| Mức | Vấn đề | Chỗ | Đề xuất |
|---|---|---|---|
| Trung bình | Tool cũ nhận đường dẫn tự do: đường dẫn tương đối tính từ CWD `mcp-server/` (do `.mcp.json` chạy `--directory mcp-server`), nên `web/public/...` thành `mcp-server/web/public/...`. Tool cũng ghi được ra bất kỳ đâu tiến trình có quyền | `pixel_tools.py:18,35`, `voicevox_client.py:142`, `pixel_processor.py:390…` | Một hàm `resolve_in_repo(p, write=True)`: neo vào `REPO_ROOT`, chỉ cho ghi trong repo / `exporter/out` (hoặc theo MCP *roots* client gửi) |
| Trung bình | Lỗi trả về như kết quả bình thường `{"error": …}`, không có `isError`, nên client không đánh dấu thất bại | `server.py:669` `_studio_call` | `raise ToolError(json…)` hoặc trả `CallToolResult(isError=True)`; giữ thân JSON |
| Trung bình | 53 tool (~18k token) nạp vào mọi phiên, kể cả khi chỉ soạn bài | `server.py` | `JP_STUDIO_TOOLSETS=studio,voice,pixel,mascot,qa,jlpt` (mặc định `studio,qa`), hoặc tách 2–3 server |
| Trung bình | Tài liệu dài nằm trong docstring (`song_check` 1,7k ký tự). Không có **resources** (`jp://schema/story`, `jp://direction`, `jp://song-format`) hay **prompts** (`make_lesson`, `add_song`, `review_lesson`) | `server.py` | Rút gọn docstring, chuyển nội dung sang resources/prompts |
| Trung bình | Preview / export chỉ trả **đường dẫn PNG**. Claude Code tự `Read` ảnh được, các client khác thì không | `lesson_tools.py` `_preview_wait`, `_export_mp4_run` | Trả 1–3 `Image` thu nhỏ (ảnh grid, contact sheet) cùng đường dẫn |
| Thấp | Job lưu trong RAM (`_JOBS`, `_PREVIEWS`): MCP server khởi động lại (mỗi phiên client mới) thì mất job, dù MP4 vẫn đang được ghi | `lesson_tools.py:896` | Ghi `exporter/out/jobs/<id>.json`; `lesson_export_status` đọc lại được |
| Thấp | Không có progress notification; agent phải tự gọi lại `*_status` | — | `ctx.report_progress()` (đã có trong `mcp 2.3`); sau này dùng extension *Tasks* khi client hỗ trợ |
| Thấp | `lesson_edit(save=True)` không có `base_version` vẫn lưu lên bản mới nhất. Docstring nói "chỉ lưu lên base_version" nhưng tham số là tuỳ chọn | `lesson_tools.py:275` | Thiếu `base_version` thì kèm cảnh báo trong kết quả (hoặc bắt buộc khi `save=True`) |
| Thấp | `pyproject.toml` ghi `mcp>=1.2.0` nhưng mã dùng `mcp.server.mcpserver` (bản 2.x); lock là 2.3.0. Ở 1.x, tool đồng bộ chạy thẳng trên event loop, nên `lesson_export_mp4` chờ 40 s sẽ chặn server | `pyproject.toml:7`, `server.py:16-19` | `mcp>=2.3,<3` |
| Thấp | MCP lọc thông báo validator bằng regex trên chuỗi (`AUDIO_LATER`): đổi câu chữ là hỏng | `lesson_tools.py:43-45` | Dùng chẩn đoán có cấu trúc (§6.2) |
| Thấp | Mỗi lần gọi `cli()` sinh một `node` và nạp ~10 module JS | `lesson_tools.py` `_run_node` | Đủ nhanh lúc này; khi cần thì giữ một worker node sống, giao tiếp JSON-lines |
| Ý tưởng | Kết quả là JSON trong text. `outputSchema` hiện chỉ là `{result: string}` | — | Trả `dict` / pydantic để SDK sinh `structuredContent` + schema thật cho `lesson_get`, `lesson_check`, `lesson_export_status` |

### 4.2 Cơ hội mới từ SDK đang dùng (`mcp 2.3.0`, đã có trong `.venv`)

- **MCP Apps** (`mcp.server.apps`): một tool `lesson_play` trỏ tới `ui://jp/player.html`, nhúng player (bản rút gọn
  của `web/dist` + gói bài dạng blob) để người dùng **xem và chơi bài ngay trong khung chat** (Claude, ChatGPT…).
  Client không hỗ trợ thì vẫn nhận text + ảnh.
- **Elicitation:** khi `lesson_voice` gặp `readings` (VOICEVOX đọc sai furigana), hỏi người dùng kana đúng ngay tại
  chỗ thay vì trả lỗi.
- **`report_progress`** cho export, voice và song.

---

## 5. タヌ Studio — chi tiết

### 5.1 Ưu điểm
- Tab Chuyển động có **dope sheet / keyframe timeline** thật (kéo key, đường cong easing, xương, lò xo, sự kiện) và
  thẻ động tác để trao đổi với AI khác (`tanu-motion/1`).
- Tab Bài học: danh sách cảnh, form thoại có ruby xem trực tiếp, trò kéo/chạm, sân khấu ✎ đặt toạ độ, ghi công,
  bản nháp từng tab (có test chống mất bản sửa), 🔊 giọng câu đã đổi, 📦 gói, 🎬 video, ♪ bài hát.

### 5.2 Vấn đề

| Mức | Vấn đề | Bằng chứng | Đề xuất |
|---|---|---|---|
| Thấp–TB | **GET không kiểm `Host`**: trang độc dùng DNS-rebinding đọc được `/api/story`, `/api/stories`, file MP4 | `studio_server.py:741` (`do_GET` không gọi `is_local_request`). `curl -H "Host: evil.example:8765" /api/story?id=…` → **200**, PUT cùng Host → 403 | Gọi `is_local_request` (phần kiểm Host) ở đầu `do_GET` |
| Trung bình | Ghi liên tiến trình không an toàn. `_SAVE_LOCK` chỉ khoá trong một tiến trình, nhưng MCP server và Studio là **hai tiến trình** cùng ghi `story.json` và `index.json`. File tạm tên cố định `.json.tmp` có thể bị hai bên ghi đè lẫn nhau. `index.json` được đọc-sửa-ghi mà không kiểm version, nên có thể mất cập nhật | `studio_server.py:549,565,391,610` | Dùng `write_json` (đã có, `mkstemp`) cho mọi chỗ, thêm `fcntl.flock` trên `story.json.lock` / `index.json.lock` quanh đoạn đọc–kiểm–ghi |
| Trung bình | Xem thử cần **2–3 tiến trình**: `studio_server.py`, app (`npm run dev` ở 5173) và VOICEVOX. App chưa chạy thì khung xem thử chỉ hiện biểu tượng lỗi của trình duyệt | ảnh chụp tab Bài học | `studio_server.py` phục vụ `web/dist` dưới `/app/` (logic `_serve_app` đã có trong `lesson_tools`) và để App URL mặc định trỏ vào đó; khung xem thử báo lỗi rõ khi app không với tới |
| Trung bình | Tab Bài học **không có timeline**: chỉ có form, danh sách và JSON thô. Không thấy câu nào dài bao lâu, cue rơi vào đâu, cảnh nào dài nhất | ảnh chụp | Track view theo cảnh: câu thoại (độ dài clip), cue theo người, shot, transition, BGM/SFX; bấm vào thì nhảy xem thử. Làm trọn vẹn cần §6.1 |
| Thấp | `studio.js` 3.468 dòng JS thuần, không kiểm kiểu, không lint | — | `// @ts-check` + JSDoc từng file, `tsc --noEmit` trong CI (không cần build) |

---

## 6. Engine và exporter — chi tiết

### 6.1 Player không tua được — hạn chế kiến trúc lớn nhất
- `useScenePlayback.ts`, `useInteractionController.ts`, `useStageRuntime.ts` dùng `performance.now()`, timer và
  React state. Trạng thái tại giây *t* chỉ có được bằng cách phát từ đầu cảnh.
- Phần lớn mảnh ghép đã ở dạng hàm thuần: `personAt` theo scene clock, `cueMoves` / `setStateAt` / `actorsAt`,
  `sceneSnapshot.ts` tính trạng thái cuối, `world*.js` là hàm của (thời gian, trạng thái), `planShots` của direction.
- **Đề xuất:**
  1. `planLesson(story, clipDurations, autoplayScript) → Timeline`, gồm mốc cảnh / câu / cue / shot / transition /
     BGM, tương tác ở record mode thành đoạn có độ dài tất định.
  2. `renderAt(ctx, timeline, t)` dùng chung cho live (đồng hồ thật, tương tác tạm dừng timeline), exporter (seek
     từng khung), Studio (scrubber) và MCP (`lesson_preview(line="l05", at="mid")`).
  3. Giữ máy trạng thái hiện tại cho chế độ chơi; timeline chỉ là nguồn thời gian. Chuyển dần theo loại cảnh.

### 6.2 Định dạng và chẩn đoán
- 4 nguồn mô tả `story.json`; chỉ mascot có schema sinh tự động (`gen_mascot_schema.mjs --check`). Nên làm tương tự
  cho story: sinh `story.schema.json` từ `story.ts` (ví dụ `ts-json-schema-generator`), CI kiểm "đã sinh lại chưa".
  Schema này dùng cho:
  - `content_validator.py` (thư viện `jsonschema` đã có trong `.venv`);
  - phần cấu trúc của `lesson.js`;
  - form tự sinh trong Studio, kiểu props editor + zod của Remotion;
  - `inputSchema` của op `put_scene`;
  - gợi ý trong VS Code qua `$schema`.
- Chẩn đoán: thêm dạng có cấu trúc `{code: "MISSING_AUDIO", severity, path: "/scenes/3/lines/2", message, fix:
  {op…}}`, vẫn giữ dạng chuỗi `[Tag] …` cho tương thích ngược. `fix` là một op `lesson_edit`, để agent và nút "Sửa"
  trong Studio dùng chung.

### 6.3 Hai lõi mascot
- `labs/mascot-motion/*.js` (IIFE, `window.MM`) là nguồn gốc. `web/src/engine/mascot/cast.ts` (2.486 dòng) là bản
  port, giữ bằng nhau nhờ test parity từng pixel. Các file world thì TS import kiểu side-effect qua `window`
  (`labsWorlds.ts`, `labsWindow.ts`).
- Lâu dài nên dùng **một mã nguồn ES module**: Studio nạp bằng `<script type="module">` (vẫn không cần build), app
  import trực tiếp; bỏ global `MM`. Test parity khi đó trở thành test hồi quy ảnh.
  (12/2026: đã làm cả 4 bước — một lõi, `mm_core.js` sinh từ lõi TS thành ES module, ảnh chuẩn trong
  `mascot_golden.test.mjs`, lab là ES module không còn `window.MM`: xem mục P2-11 của §9.)

### 6.4 Exporter
- Đo được ~3× thời gian thực: từng khung `el.screenshot({type:"png"})` tuần tự, Chrome mã hoá PNG, ffmpeg giải mã.
- **Song song theo đoạn** (làm được ngay, chưa cần §6.1): N worker = số nhân − 1. Mỗi worker phát chế độ `--check`
  (không chụp, rất nhanh) tới đầu đoạn rồi chụp đoạn [a, b), cùng tham số encoder; ghép bằng concat demuxer; kiểm tổng
  số khung. Thêm test so hash khung giữa bản tuần tự và bản song song. Kỳ vọng ×2,5–3,5 trên 4 nhân.
- Có thể chụp nhanh hơn: ở record mode vẽ phụ đề vào canvas rồi đọc `getImageData`/`toBlob` gửi ffmpeg
  `-f rawvideo`; giữ đường DOM làm tham chiếu.
- **Thiếu phụ đề sidecar:** chưa có SRT/VTT (`ja`, `vi`, `ja` kèm furigana trong ngoặc), dù `timeline.json` đã có đủ
  mốc thời gian. Cần cho YouTube/TikTok và trợ năng.
- **Karaoke theo mora:** VOICEVOX đã cho thời điểm từng mora (đang dùng cho khẩu hình). Tô sáng chữ/ruby theo mora
  trên phụ đề và trong Daily Dictation có giá trị sư phạm rất lớn cho người học tiếng Nhật.
- Không có Docker / devcontainer: chưa xuất video tái lập được trên máy khác (khác bản Chromium, font, ffmpeg). Ngay
  trong môi trường đánh giá này, Playwright 1.65.2 không có Chromium của nó và `lib/browser.mjs` phải rơi về
  Chromium-1243 có sẵn trên máy. Fallback chạy được, nhưng hai máy có thể cho ra khung hình khác nhau.

---

## 7. So sánh với các dự án cùng ý tưởng

| Khả năng | Remotion | HyperFrames (HeyGen) | PixelLab | jp-pixel-story | Khoảng trống → đề xuất |
|---|---|---|---|---|---|
| Mô hình render | Frame thuần (`useCurrentFrame`), React DOM | HTML + data-attributes, animation "seekable" (adapter GSAP/CSS/Lottie/Three) | — (sinh ảnh) | Canvas 320×200 + DOM, **máy trạng thái thời gian thực** + đồng hồ ảo | §6.1 timeline biên dịch |
| Song song / phân tán | `concurrency`, Lambda chia đoạn (`framesPerLambda`, tối đa 200 hàm) | Lambda, cloud render, Docker | — | Một tiến trình, ~3× realtime | §6.4 chia đoạn cục bộ |
| Studio / timeline | Timeline theo Sequence, props editor từ zod schema lưu ngược vào code | Studio (web + desktop), preview CLI | Web editor | Timeline keyframe cho *động tác*; bài học dùng form + JSON | Timeline bài học, form sinh từ schema |
| Player nhúng | `@remotion/player` (seek, controls) | `@hyperframes/player` (web component) | — | Player trong app + `?package=` | Web component `<jp-lesson src=…zip>` cho LMS/blog |
| Agent | Agent Skills (`npx skills add remotion-dev/skills`); MCP được ghi là experimental, tình trạng không rõ | 9 skills, plugin Claude Code/Codex, connector MCP, linter | MCP hosted + npm, job bất đồng bộ (`get_character`) | 53 tool MCP + skill + AGENTS.md (mạnh hơn về **sửa an toàn**) | toolsets, resources/prompts, MCP Apps |
| Thư viện khối | `@remotion/transitions` (TransitionSeries, presentations) | ~450 block (`hyperframes add`) cài dưới dạng mã sửa được | — | Direction kit 5 preset, `scenes.json` cảnh dựng sẵn | **Danh mục mẫu bài** (chào hỏi, mua hàng, đếm, hỏi đường, bài hát…) có ảnh xem trước + `insert_block` |
| Phụ đề | `@remotion/captions` (kiểu TikTok) | danh mục captions | — | Phụ đề có furigana, chia trang, kiểm vừa khung | SRT/VTT, karaoke mora |
| Đồ hoạ pixel | — | — | Sinh nhân vật 4/8 hướng, animation (walk/run/idle), tileset Wang/isometric, inpaint, rotate | **Hậu xử lý** ảnh AI: dò lưới, depixelize, khoá bảng màu, slice, rig, provenance phát lại từng byte | Adapter PixelLab tuỳ chọn (cần key): sinh → đưa thẳng vào pipeline sạch hoá + provenance; giữ đường 0đ làm mặc định |
| Giấy phép | Source-available, công ty cần mua license | Apache 2.0 | Thương mại | MIT (mã); media riêng | — |

**Bài học rút ra:**
- Từ Remotion/HyperFrames: *frame = hàm thuần* là điều kiện cho cả scrubbing, render song song lẫn kiểm thử theo
  khung. Một "registry" khối mẫu cài dưới dạng mã sửa được giúp agent tạo nội dung đẹp mà vẫn hợp lệ.
- Từ HyperFrames: linter là một lệnh duy nhất cho agent (ở đây đã có `lesson_check`). Nên có Docker image để render
  tái lập.
- Từ PixelLab: job bất đồng bộ có ID và trạng thái giống `lesson_export_status` ở đây, nên hướng đi là đúng.
  PixelLab bổ sung chứ không thay thế Mini-PixelLab.

---

## 8. Rủi ro ngoài mã

- **Bản quyền JLPT:** `CREDITS.md` đã ghi rõ đề và audio 聴解 thuộc JEES / The Japan Foundation, việc phát hành lại
  "cần chủ repo tự xác nhận quyền". Hiện các file này vẫn đang trên GitHub Pages công khai (~150 MB audio). Đây là
  rủi ro lớn nhất cho tính bền vững của trang. Nên quyết sớm: gỡ khỏi bản công khai, thay bằng đề tự soạn + giọng
  VOICEVOX (như `LĐ-01`), hoặc chỉ để link.
- **Kích thước repo:** `.git` ~420 MB (README). Đã có ngân sách media trong CI; nên chuyển `art-src/` raw và
  `labs/mascot-motion/videos/` sang LFS trước khi lịch sử còn lớn hơn.
- **CI:** một job tuần tự rất dài, không lưu artifact khi lỗi (không có `upload-artifact` cho timeline, khung hình,
  log), không lint (Ruff/ESLint), không kiểm kiểu Python. Skill bị nhân đôi (`.agents/...` và `.claude/skills/...`),
  hiện giống hệt nhau nhưng không có test giữ cho chúng khớp.

---

## 9. Lộ trình đề xuất

### P0 — sửa nhanh (≤ 1 tuần)
1. `studio_server.py`: kiểm Host cho mọi request; khoá file + file tạm riêng cho `story.json` / `index.json`; kiểm
   version cho `index.json`.
2. MCP: `resolve_in_repo()` cho tham số đường dẫn; lỗi trả `isError`; `mcp>=2.3,<3`; thiếu `base_version` thì cảnh
   báo; trả ảnh thu nhỏ inline.
3. CI: `actions/upload-artifact` khi `failure()` (`exporter/out/**/*.json`, `*.frames/`, log); Ruff + ESLint mức nhẹ;
   test so `.agents/.../skills` với `.claude/skills` (hoặc sinh một bản từ bản kia); tách job (python / web /
   e2e-player / e2e-studio) chạy song song.
4. Studio phục vụ `web/dist` tại `/app/`; khung xem thử báo lỗi rõ ràng.

**Trạng thái P0 (đã làm, nhánh `claude/lucid-galileo-4wr286`):**
- (1) `studio_server.py` từ chối mọi request (GET, HEAD) có `Host` không phải máy mình. `story.json` và `index.json`
  được ghi qua `mcp-server/safe_write.py`: khoá giữa các tiến trình (flock trên thư mục; Windows dùng file khoá trong
  thư mục tạm), file tạm riêng (`mkstemp`) rồi `os.replace`. Việc đọc, kiểm version và ghi danh mục làm trong cùng một
  khoá. Các chỗ ghi bài khác cũng qua khoá này: `voicevox_generate_story_audio` (bài được lưu trong lúc tạo giọng thì
  giọng gắn vào bản mới, câu đã đổi chữ thì để lại: `changed_meanwhile`), `lipsync`, `art_manifest`, `repalette`,
  `story_build_guard`.
- (2) MCP: `paths.py` (`resolve_in_repo`) gắn trong `tool()` cho mọi tham số đường dẫn. Lỗi trả `isError` kèm lý do:
  exception thành `ToolError`, câu trả lời `{"error"}` thành kết quả lỗi. `mcp>=2.3,<3`. Lưu mà thiếu `base_version`
  thì trả `warning`. `lesson_preview` / `lesson_export_mp4` / `lesson_export_status` trả thêm ảnh ghép các khung hình
  (`pictures`). Bỏ `outputSchema {result: string}` vô nghĩa, nên `tools/list` giảm từ ≈ 62,7k xuống ≈ 51,4k ký tự.
- (3) CI tách 3 job song song (`checks`, `e2e-player`, `e2e-studio`; `deploy` cần cả ba). Job nào hỏng thì upload
  artifact log, JSON, khung hình. Lint nhẹ: Ruff (`E9, F63, F7, F82`) và oxlint (nhóm correctness, `.oxlintrc.json`).
  `tsc --noEmit`. Thêm test hai bản skill phải giống nhau.
- (4) `/app/` lấy `stories/` và `shared/` từ thư mục bài, nên giọng vừa tạo nghe được ngay. Ô App để trống thì dùng
  `/app/`. Trước khi mở, khung xem thử thử kết nối tới app: không được thì hiện lý do và cách mở. Sau 15 giây app vẫn
  chưa nhận bài thì cũng báo.

### P1 — nâng chất lượng agent và xuất bản (2–4 tuần)
5. Toolsets + resources (`jp://schema/story`, `jp://direction`, `jp://song`, `jp://lesson/<id>`) + prompts
   (`make_lesson`, `add_song`, `review_lesson`); rút docstring còn ≤ 400 ký tự.
6. `story.schema.json` sinh từ TS; chẩn đoán có cấu trúc kèm `fix` (một op `lesson_edit`); bỏ regex trong `lesson_tools`.
7. Exporter song song theo đoạn; SRT/VTT; progress notification; job registry ghi ra đĩa.
8. Karaoke mora trên phụ đề và Dictation (dữ liệu đã có từ VOICEVOX).
9. Dockerfile cho render (Chromium + font Nhật + ffmpeg cố định phiên bản).

**Trạng thái P1 (đã làm, nhánh `claude/lucid-galileo-4wr286`):**
- (5) Mô tả mỗi tool ≤ 400 ký tự (`tools/list` từ ≈ 51k xuống ≈ 42k ký tự). Phần dài chuyển sang resource
  `jp://guide/<chủ đề>` (`mcp-server/guides/`, `guides.py`; client không đọc resource thì dùng tool `jp_guide`), kèm
  `jp://lessons`, `jp://lesson/{id}`, `jp://direction`, `jp://schema/story`, `jp://schema/mascot`. Có 3 prompt
  `make_lesson`, `add_song`, `review_lesson`. `JP_STUDIO_TOOLSETS=studio,voice,…` chỉ đăng ký các nhóm đó.
- (6) `web/src/types/story.schema.json` sinh từ `story.ts` (`ts-json-schema-generator`, `npm run gen:story-schema`).
  `npm test` hỏng khi file cũ. Validator kiểm bằng `jsonschema`: trường lạ thành cảnh báo `[Schema]` kèm tên gần đúng
  (`did you mean`). Mọi bài trong danh mục phải qua schema. Trong lúc làm, tìm ra các trường Studio ghi mà type thiếu
  (`interaction.mode`, `ttsFor`, `voices.name`…), và một lỗi player: tap `mode: "one"` chưa bao giờ được đọc
  (`interactionTotal`). Chẩn đoán có cấu trúc (`diagnostics.py`): `{code, severity, message, path, line, fix}`.
  `fix` là một op `lesson_edit` (dời thẻ kéo chồng nhau, bỏ ruby khỏi ô chữ thường) hoặc tool cần chạy (`lesson_voice`).
  `lesson_tools` bỏ hai regex, dùng `code`.
- (7) Exporter `--workers N|auto`: quét timeline một lần, rồi render các đoạn trên các trang riêng, mỗi trang tua
  đồng hồ ảo tới khung đầu của đoạn mình, sau đó nối bằng concat demuxer, không encode lại. `npm run test:parallel`
  so md5 từng khung với bản render một trang: 986/986 khung giống nhau, 3 đoạn nhanh hơn ≈ 17%. Phụ đề
  `.ja.srt`, `.ja-kana.srt`, `.ja.vtt` (ruby, `<v người nói>`), `.vi.srt`, `.vi.vtt` lấy từ chính caption player đã
  hiện. Exporter in `PROGRESS n/total`, MCP chuyển thành `notifications/progress`. Job ghi ra
  `exporter/out/jobs/<job>.json`: server khởi động lại vẫn trả lời, server đã chết giữa chừng thì báo rõ.
- (8) Karaoke theo mora (`web/src/engine/karaoke.ts` + `karaokeDom.ts`). Công cụ VOICEVOX (`voicevox_client`,
  `studio_server`, `lesson_voice`) ghi `moras` cùng `mouth` (`lipsync.mora_string`: thời điểm bắt đầu từng mora,
  cùng thang thời gian với miệng). Clip cũ được bổ sung bằng một `audio_query`, không đọc lại. Bài hát lấy từ âm vị
  đã hát (`song_maker.sung_moras`). Đếm mora của caption (kana + furigana): khớp số thì mỗi mora sáng đúng lúc bắt
  đầu, lệch thì chia theo tỉ lệ. Chưa có `moras` thì rải theo lúc miệng mở (`mouth`, bỏ quãng nghỉ). Highlight bằng
  CSS Custom Highlight API: không thêm span, không render lại React mỗi khung. Sân khấu chạy theo đồng hồ của miệng
  (đồng hồ ảo khi xuất MP4 nên khung nào cũng đúng); đáp án 🎧 Nghe chép sáng khi đang phát. `.ja.vtt` có mốc
  WebVTT từng mora; `?karaoke=off` để tắt. Test: 7 unit test (kể cả quét mọi câu có giọng của mọi bài: thứ tự
  không lùi, nằm trong clip) và `npm run test:karaoke` (từng khung trên đồng hồ ảo, đếm pixel màu hổ phách,
  Nghe chép).
- (9) `Dockerfile` + `docker/fonts.txt` + `.dockerignore`. Image gốc `mcr.microsoft.com/playwright:v1.65.2-noble`
  ghim digest, cùng Chromium với `exporter/package.json`. ffmpeg `7:6.1.1-3ubuntu5` lấy từ `snapshot.ubuntu.com`
  theo ngày. 18 file font của app (Noto Sans JP, DotGothic16, Be Vietnam Pro…) kiểm sha256. Exporter có
  `--local-fonts` (`JP_LOCAL_FONTS=1`): stylesheet Google Fonts trả rỗng, nên chữ lấy từ font đã cài, giống nhau cả
  khi offline. `JP_EXPORT_PREBUILT=1` dùng `web/dist` đã build. Báo cáo ghi `renderer` (Chromium, ffmpeg, font).
  `exporter/tests/docker.test.mjs` giữ Dockerfile, danh sách font (đủ mọi họ / độ đậm `index.html` gọi) và phiên
  bản Playwright khớp nhau, và các thư mục một lần chạy phải ghi được với mọi user. Đã build image và chạy thử:
  `--check`, rồi một MP4 đầy đủ với `--user 1000:1000`. Kết quả ra đủ MP4, phụ đề, credits; `renderer` ghi
  Chromium 159.0.8154.6, ffmpeg 6.1.1-3ubuntu5, font `local`. Lần chạy đầu cho thấy `vite preview` không ghi được
  `node_modules/.vite-temp` khi chạy bằng user khác root. Đã sửa, và exporter giờ in lý do preview không khởi động
  được thay vì chỉ báo hết thời gian chờ.

### P2 — kiến trúc (1–3 tháng)
10. Timeline biên dịch + `renderAt(t)`; timeline bài học trong Studio; `lesson_preview(line=…)`.
11. Một lõi mascot ES module dùng chung (bỏ `window.MM`, bỏ bản port TS).
12. Danh mục mẫu bài / khối cảnh có ảnh xem trước, op `insert_block`, thư viện trong Studio.
13. MCP App: player tương tác trong khung chat; elicitation khi furigana bị đọc sai.
14. Web component `<jp-lesson>` để nhúng gói bài vào LMS/blog.
15. Adapter PixelLab tuỳ chọn (sinh nhân vật / animation / tile), đi qua pipeline sạch hoá + provenance sẵn có.

**Trạng thái P2 (nhánh `claude/lucid-galileo-4wr286`): 6/6 mục đã làm, mục 11 đủ cả 4 bước của kế hoạch.**
- (10) **Timeline + tua tới một câu: đã làm, nhưng không phải `renderAt(t)` thuần.** `exporter/lib/lessonTimeline.mjs`
  dựng timeline từ chính sự kiện player phát ra (`scene`, `voice`, `phase`, `bgm`…) khi chạy gói bài trên đồng hồ ảo
  (`export_video.mjs --check --timeline`): mỗi cảnh, câu, trò chơi, nhạc nền bắt đầu lúc nào, dài bao lâu, câu nào
  không bao giờ phát. Có ở tool `lesson_timeline`, ở ⏱ Timeline của Studio (bấm một câu là xem câu đó) và
  `/api/story/timeline`. `lesson_preview(line=…, at=start|mid|end|giây)` chụp đúng lúc một câu bắt đầu, giữa, cuối.
  Tua làm bằng `?scene=&line=` cộng đồng hồ ảo chạy từ đầu cảnh. Trạng thái tại giây *t* vẫn phải phát lại từ đầu
  cảnh, vì player vẫn là React state theo thời gian thực (§6.1). Một `renderAt(t)` thuần (trạng thái là hàm của *t*)
  cần tách logic cảnh khỏi component: việc lớn, chưa làm. Timeline này *đo* chứ không *biên dịch* từ dữ liệu, nên
  luôn khớp MP4 (đã kiểm: giọng lệch ≤ 50 ms trong `test:media`).
- (11) **Một lõi mascot ES module: đã làm (bước 1–4).** Trước đó có hai lõi (`labs/mascot-motion/mascots.js` +
  `keyframes.js` cho Studio / các tập / công cụ Node, và `web/src/engine/mascot/` cho bài học), giữ bằng nhau bởi test
  parity. Nay chỉ còn lõi TS:
  1. *Ảnh chuẩn trước khi đổi* — `web/tests/mascot_golden.test.mjs` + `mascot_golden.json`, ghi từ lõi lab cũ: 255 nhóm
     khung (mọi động tác viết bằng mã × 5 nhân vật × 3 cỡ × 5 thời điểm, có lật hướng; trang phục trên 6 động tác), 31
     motion / duet của `motions.json` khoá theo hash của spec (motion bị sửa hay mới thì bỏ qua và ghi chú, không báo
     lỗi, vì Studio sửa file này hằng ngày), và 23 phép thử API trên dữ liệu cố định: thông báo của mọi phép kiểm,
     `packOrder`, khẩu hình, trộn tư thế, với tay, lò xo, chạm và thứ tự lớp của duet, nạp dàn nhân vật, cache raster,
     `loadData`, cả hình dạng của `MM`. Thử đột biến: đổi chu kỳ chớp mắt thì 34 nhóm khung báo lệch (ban đầu không
     mốc thời gian nào rơi vào lúc chớp mắt, đã thêm mốc 2,95 s và 5,3 s); bật cảnh báo động tác lạ thì phép thử API
     báo lệch.
  2. *Lõi TS là nguồn duy nhất* — `web/src/engine/mascot/labsMM.ts` dựng `window.MM` trên `MascotCastRegistry` /
     `MotionRegistry` với đúng ngữ nghĩa của lab (`MM.DEFS` / `ACT` / `MOTIONS` / `DUETS` / `COLORS` là chính các
     registry nên mã đang ghi thẳng vào chúng vẫn chạy; `makeMascot` kiểu lab; động tác lạ thì đứng yên lặng lẽ;
     `defineMotion` / `loadCharacters` báo lỗi ra console như cũ; duet với tay qua `MM.applyReach` tra lúc gọi).
     `web/scripts/build_labs_core.mjs` (`npm run gen:labs-core`) build ra `labs/mascot-motion/mm_core.js` (IIFE, ghi
     "GENERATED"), `npm test` báo khi file cũ. Registry mặc định của web app (nạp sẵn `motions.json`) tách sang
     `defaults.ts`, nên `mm_core.js` không mang bản sao dữ liệu của Studio. 11 trang lab, `lesson_cli.mjs`,
     `motion_card.mjs` và test Studio nạp `mm_core.js`; một test kiểm mọi trang nạp lõi trước tiên và không còn gì
     nhắc tới hai file cũ, rồi xoá chúng. Lõi TS sửa cho khớp lab ở 4 chỗ golden bắt được: thứ tự khoá của anchor
     (`feet` cuối, thẻ động tác in theo thứ tự này), thông báo `checkDuet` (sep, ±40, kiểm cả track thừa như `C`),
     thông báo tai / đuôi của `checkCharacter` (kèm danh sách chọn), và `stepSprings(null)` (TS đọc `m.pose` của null
     rồi ném lỗi).
  3. *Kiểm* — golden 27/27 trên `mm_core.js`; `mascot_parity.test.mjs` nay so registry mặc định của web app với
     `mm_core.js` + `motions.json`; `npm test` của web (gồm studio.test, blocks.test); pytest 328; `test:studio` (21),
     `test:authoring` (16), `test:drafts` (16), `test:props` (6), `test:media` (9), `test:mcp` (10), `test:mcpapp` (3);
     `check:all` (16 bài × 16:9 và 9:16, chạy thời gian thực 16/16).
     Sáu tập phim chụp mỗi giây (`record.cjs --sample`) bằng lõi cũ (commit trước) và lõi mới: 408 khung giống nhau
     từng byte. `crafts` và `matane` có hạt (rơm, mưa) dùng `Math.random`, nên chính lõi cũ chạy hai lần cũng ra khung
     khác ở các hạt đó; khi cố định `Math.random` bằng một PRNG có hạt giống thì hai lõi giống nhau từng byte. Đã xem khung
     mới của ころころ村 cạnh ảnh mẫu `videos/korokoro_mura_sheet.jpg`: khớp.
  4. *Bỏ `window.MM`: lab là ES module.* `mm_core.js` nay là ES module (esbuild `format: "esm"`) xuất từng tên của API
     lab (`labsMM.ts` hết ghi vào `window`); registry là của module, mọi nơi `import` cùng một URL dùng chung. `world.js`,
     `world2.js`, `world3.js`, `props.js`, `gif.js`, `motioncard.js`, `lesson.js` thành module có `import` / `export` thật
     (`world2/3.js` và `props.js` lấy `R` / `disc` / `mix` / `hash` từ `world.js`; `lesson.js` lấy `FEET` / `SNOW_GROUND`
     từ chính thế giới thay vì đọc `MM` lúc nạp). `mm.js` gom cả API (`export * from` 8 module): `studio.js`, `demo.js`,
     5 tập phim (`build_theater.py` sinh lại) và các trang `faces` / `sets` / `sheet*` viết `import * as MM from
     "./mm.js"`, giữ nguyên mọi chỗ `MM.x`. Mọi `<script>` của trang lab là `type="module"`. Hai chỗ đổi API: cờ
     `MM.WORLD_LAYERS = false` (gán từ ngoài, module không cho) thành `setWorldLayers(false)`; `drawKaki` nội bộ đổi tên
     `paintKaki` để tên xuất `drawKaki(c, x, y, tod, big)` giữ nguyên. Tập tên của `mm.js` = 128 thành viên `window.MM`
     cũ + `setWorldLayers`, cùng kiểu.
     *Web app:* `labsWorlds.ts` `import * as` bốn file thế giới / đạo cụ, bỏ `labsWindow.ts` (cho mượn `window` giả) và
     `labsOutline.ts`. `props.js` cần màu viền của dàn nhân vật: màu này tách ra `outline.ts`, build thành
     `mm_outline.js` (một hằng số), nên bundle của app không kéo theo bản lõi thứ hai (kích thước bundle như cũ);
     `tsconfig` bật `allowJs` để TS đọc kiểu của các module lab.
     *Node:* `labs/mascot-motion/package.json` (`"type": "module"`); `lesson_cli.mjs`, `motion_card.mjs`,
     `character_card.mjs`, test Studio, `utils.test.mjs`, test Python `test_studio_server.py` `import` module thay cho
     `vm` + `window` giả. Một tiến trình nay có một instance, nên `loadStudio()` / `loadCore()` nạp lại dữ liệu vào
     registry mỗi lần gọi (xoá motion, thay khách / bảng màu), đúng như một trang Studio mới mở. Test golden lấy instance
     mới bằng URL có query (`mm_core.js?fresh=n`) và đổi `console` / `fetch` toàn cục trong từng phép thử. Test ôm của
     parity không còn vá được `applyReach` trên namespace: chạy trên một `MotionRegistry` TS có hook ghi lại (kèm khẳng
     định hook có được gọi — lần đầu viết nó chưa được gọi, khẳng định này bắt được). E2E (`studio.e2e`, `drafts.e2e`)
     lấy đúng instance của trang bằng `await import(new URL("mm.js", location.href))` trong `page.evaluate`. Trang
     module không chạy từ `file://`: `shoot*.cjs` (trước mở `file://`) và `record.cjs` dùng chung `serve.cjs`.
     *Kiểm:* golden 29/29 (cả "hình dạng" API: tên + kiểu y hệt) và 3 test mới: không file lab / test nào còn
     `window.MM` hay `vm.runInContext`, mọi script trang lab là module và trang vẽ thì import `mm.js`, `mm.js` không
     đánh rơi tên nào (hai module trùng tên thì `export *` bỏ tên đó trong im lặng). `info` của `lesson_cli`, thẻ motion
     (`hug_duet`, `sob`: JSON, prompt, PNG khung) và thẻ nhân vật (`neko`: PNG bảng) ra giống hệt từng byte so với bản
     trước. Sáu tập phim chụp mỗi giây trên cây bước 3 và cây ES module, `Math.random` cố định: 408/408 khung giống
     hệt từng byte (index 71, theater 98, crafts 30, matane 114, tsukimi 85, hug 10), cùng số khung. `web npm test`,
     lint, `tsc`, pytest (328), exporter `npm test`, `build:site` rồi `test:studio` / `authoring` / `drafts` / `props` /
     `media` / `mcp` / `mcpapp` / `site` / `package` / `embed` / `karaoke`, `check:all`, `test:e2e`, `test:input`:
     tất cả qua.
- (12) **Khối cảnh làm sẵn: đã làm.** `labs/mascot-motion/blocks.json` có 6 khối (chào buổi sáng, tự giới thiệu, mua
  hàng, đếm, hỏi đường, tạm biệt), mỗi khối có ảnh (`gen_blocks.mjs` vẽ bằng chính player). Op `insert_block
  {block, after, cast}` đổi được vai. Studio có 📚 Thư viện (`POST /api/story/ops`, chạy đúng engine thao tác của MCP).
  Test: `blocks.test.mjs`, mọi khối qua validator (pytest), bước 12 của `test:authoring` (chèn sau cảnh đang chọn,
  đổi vai, từ chối hai vai cùng một nhân vật, khối không có thì trả 400 kèm lý do).
- (13) **MCP App + elicitation: đã làm.** `lesson_play` gắn với View `ui://jp-pixel-studio/lesson-player.html`. View bắt
  tay `ui/initialize`, nhúng player của site (`JP_STUDIO_PLAYER_URL`; CSP chỉ cho nhúng đúng origin đó), đưa gói bài
  qua postMessage, vẽ kịch bản có furigana và đánh dấu cảnh đang phát. Gói (≤ 6 MB) nằm trong `_meta` của kết quả:
  host đưa cho View, không đưa vào ngữ cảnh mô hình. Giới hạn của SDK `mcp` 2.3.0: SDK chỉ giữ
  `capabilities.extensions` ở giao thức 2026-07-28; các bản bắt tay cũ hơn bỏ trường đó, nên server không biết client
  có hỗ trợ Apps hay không. Vì vậy tool không phân nhánh theo khả năng của client: client nào cũng nhận tóm tắt +
  link, host có Apps thì vẽ thêm View. `lesson_voice` hỏi người dùng (elicitation, form có ô kana điền sẵn từ
  furigana) cho từng câu VOICEVOX đọc khác furigana, tối đa 6 câu một lần gọi. **Có** thì lưu cách đọc và tạo giọng
  lại, **Không** thì giữ clip; kết quả có `asked`. Test: `test:mcpapp` dùng một host thử tự viết (JSON-RPC theo
  `@modelcontextprotocol/ext-apps` 2.0.4) và một client trả lời elicitation. Chưa chạy trong một host Apps thật.
- (14) **`<jp-lesson>`: đã làm.** Gồm `web/public/embed/jp-lesson.js` (một thẻ script, không cần build) và
  `?embed=1` / `?package=message` của player. Gói ở site khác được thẻ tự tải rồi gửi qua postMessage, không cần
  CORS. Có các sự kiện loaded / scene / done / error. Test: `test:embed`, trang ở một origin khác.
- (15) **Adapter PixelLab: đã làm, chưa thử với API thật.** `mcp-server/pixellab_api.py` gửi request đúng hình dạng
  của SDK Python chính thức `pixellab` 1.0.5 (API v1): pixflux, bitforge khi có ảnh phong cách, animate-with-text,
  balance. Bảng màu của bài đi kèm làm `color_image`. Ảnh về thành raw kèm `<key>.source.json` (prompt, seed, chi
  phí, sha ảnh đã gửi), vào `art.json` (item, hoặc nhân vật kiểu `frames` mới), rồi đi đúng pipeline: khoá bảng
  màu, provenance có thêm `raw_source`, nên `pixellab_reprocess` dựng lại từng byte mà không gọi API lần hai. Raw
  đã có thì bị từ chối *trước* khi gọi API, để không mất tiền vô ích; test đã bắt được lỗi này ở bản đầu. Hai tool
  thuộc toolset `paid` (`openWorldHint`, destructive, không idempotent) và chỉ hiện khi có `PIXELLAB_SECRET`, nên
  danh sách tool mặc định vẫn dưới ngân sách 45k ký tự. Test chạy với một server giả kiểm từng trường SDK gửi. Chưa
  gọi API thật: host `api.pixellab.ai` bị chặn trong môi trường này, và API cần key trả phí. Trường nào PixelLab đổi
  tên sau này sẽ trả về `detail` của lỗi HTTP 422.
- Sửa thêm trong lúc làm: exporter tự khởi động `vite preview` rồi không thoát được (treo cả `docker run`). Nay
  preview chạy trong process group riêng (`exporter/lib/preview.mjs`), có `tests/preview.test.mjs`.

---

## 10. Chạy thử một bài dài (12/2026)

Sau P0–P2, tôi soạn một bài dài **chỉ bằng tool MCP**, như một agent sẽ làm: `ころころ{村|むら}の{日曜日|にちようび}`,
11 cảnh, 49 câu, 3:18.6. Bài dùng: 5 khối cảnh có sẵn (`insert_block`, có đổi vai), một cảnh dàn dựng
(`insert_staged_scene`), một trò kéo thẻ chữ, hai trò chạm, một bài hát 6 câu (`song_check` → `lesson_song`, nhún
theo nhịp), preset dựng phim `storybook`, `lesson_voice` (một câu bị đọc sai đã sửa bằng cách đọc), `lesson_check`,
`lesson_timeline`, `lesson_preview` theo cảnh / theo câu / 9:16 / lưới, `lesson_export_mp4` (16:10, phụ đề, thẻ ghi
công), `lesson_package` + `verify --validate`, `lesson_play`.

Container không có VOICEVOX (Docker Hub giới hạn tải, không có daemon), nên tôi dựng một engine giả nói đúng API
VOICEVOX: mora lấy từ front-end OpenJTalk (cùng kana VOICEVOX dùng), tiếng từ HTS. Nhờ vậy cả đường đi chạy thật (độ
dài clip, khẩu hình, karaoke, MP4), chỉ có giọng là không phải VOICEVOX. Bài này **không commit** (ghi công
`VOICEVOX:<nhân vật>` sẽ sai). Giọng thật, cách đọc thật của VOICEVOX cần kiểm lại trên máy có engine.

Sau đó (khi Docker Hub cho tải lại) tôi chạy VOICEVOX thật trong container: tải các layer của image
`voicevox/voicevox_engine:cpu-latest` (engine 0.26.2) qua registry API, kiểm sha256, giải nén và chạy thẳng
`/opt/voicevox_engine/run` trên cổng 50021, không cần Docker. Lồng tiếng lại cả 48 câu (`lesson_voice`) và hát lại bài
hát (`lesson_song`, cao độ lệch tối đa 37 cent), `lesson_check` không báo câu nào đọc khác furigana, rồi xuất lại MP4
(203.5 s, −16.3 LUFS, không chồng giọng). Giọng giờ giống các bài khác (cùng `speakerId`). Bài vẫn chưa commit.

Lỗi tìm được và đã sửa (mỗi lỗi có test hỏng khi bỏ bản sửa):

| # | Lỗi | Sửa | Test |
|---|-----|-----|------|
| F1 | `song_check` cảnh báo sai khi trường âm viết bằng chính nguyên âm (とお, おかあさん, おおきい) được ngân trên nốt trước | `compare_reading`: nguyên âm lặp lại trong cùng một từ là trường âm (không tính qua dấu cách) | `test_song_maker.py` |
| F2 | Câu VOICEVOX đọc khác furigana chỉ được báo một lần (`lesson_voice` → `readings`); `lesson_check` sau đó im lặng | validator so furigana với kana trong `moras` của câu → cảnh báo `reading`, `fix` là `set_line reading` | `test_lesson_tools.py` |
| F3 | Ba điểm chạm r=4 cách nhau 7 px (khối `kazoe`): bấm vào giữa luôn trúng điểm đầu danh sách, nhãn ひとつ/ふたつ chồng lên nhau, mục tiêu 5 px trên điện thoại | `hitTapSpot` chọn điểm **gần nhất** chưa tìm, tầm với ≥ 8 px; `shownTapTags` ẩn nhãn bị nhãn tìm sau che | `engine.test.mjs` |
| F4 | Khối `kaimono`: ネコ đứng trước quầy kẹo bông, điểm chạm sát tai nó | ネコ x 210 → 186, `{百|ひゃく}{円|えん}`; kiểm tra "mục tiêu không che mặt" nay tính cả đầu mascot, cho cả bài lẫn các khối có sẵn | `engine.test.mjs` |
| F7 | Nhạc nền của cảnh (koto) vẫn chơi dưới clip hát có ban nhạc riêng (cả `natsu-matsuri` cũng bị) | player và MP4: câu hát cho nhạc cảnh nghỉ, hết bài thì trở lại (`bgmAroundLine`); câu hát có `bgm` riêng thì giữ | `engine.test.mjs`; timeline bài thử: koto 0→128.4 s, im, koto 158.0 s→ |
| F8 | `lesson_preview(line=…)` **lần nào cũng hỏng** (`'start'.toFixed`); test cũ chỉ kiểm phần đọc tham số | `lesson_frames.mjs` đặt mốc của câu sau khi câu phát | `mcp.e2e.mjs` chụp thật 3 khung của một câu |
| F9 | `lesson_preview(line=…)` từ chối câu của điểm chạm / thẻ kéo ("no line") | `_scene_line_ids` lấy mọi câu có giọng của cảnh (`iter_story_lines`) | `test_lesson_tools.py` |
| F10 | Sau trò kéo thẻ chữ, thẻ vẫn vẽ ở đích nhưng chữ biến mất (thẻ trắng) | `dragTagShown`: thẻ chữ đã đặt giữ chữ sau trò chơi, trừ khi camera đang zoom | `engine.test.mjs` |
| F11 | Kịch bản của `lesson_play` thiếu câu của điểm chạm / thẻ kéo / chạm người | `script_of` thêm các câu đó (`game`, `tap`) | `test_lesson_tools.py` |
| F12 | `lesson_timeline` gắn câu đếm của điểm chạm là `other` | `storyOutline`: câu của điểm chạm / thẻ kéo là câu của trò chơi | `engine.test.mjs` |

Đã chạy đúng, không thấy lỗi: dựng bài bằng ops (dry-run bắt được một op tôi gõ nhầm), khối cảnh + đổi vai, bài hát
(cao độ đo khớp nốt), phụ đề `.ja.vtt` có ruby và mốc từng mora, thẻ ghi công, mô tả video, âm lượng −16.2 LUFS,
gói bài qua `verify --validate`, preview 9:16.

Hai mục còn để ngỏ sau lần chạy thử, nay đã sửa:

| # | Vấn đề | Sửa | Test |
|---|---|---|---|
| F13 | MP4 không có tiếng của sân khấu (bíp khi chạm, click khi cầm thẻ, fanfare, chuyển cảnh, chuông kết) vì `retroAudio` phát thẳng, không ghi sự kiện `sfx` | Bảng nốt `UI_SOUNDS` (`themes.ts`) là nguồn duy nhất: `retroAudio.playUi` phát nó trực tiếp, `npm run render:audio` render ra `audio/sfx/ui_<tên>.wav`; sân khấu phát qua `playStageSound`, ghi `sfx` `ui:<tên>` nên exporter trộn vào MP4 | `audio.test.mjs` (WAV = bản render, sân khấu không gọi tiếng không ghi), `package.e2e.mjs` (click → scan → fanfare trong cảnh có trò chơi, một tiếng ở mỗi lần chuyển cảnh, cùng ms ở MP4 từ gói và từ thư mục) |
| F14 | `lesson_play` đưa link tới site công khai, nơi bài chưa xuất bản thì chưa có | `site` cho biết site có gì (so `web/public/stories/<id>/story.json` của `origin/main` với bài đã lưu): `published` → link của site; `not published` / `older version` → link tới server タヌ Studio trên máy này (`/app/?story=<id>`, kèm `site_link`), `how` nói server đang chạy chưa và cách mở gói `.lesson.zip` trên site bằng 📦 Mở gói bài; `not checked` khi là player khác hoặc không có git | `test_lesson_tools.py` |
| F15 | youbi-uta vẽ 2.5–2.7 ms/khung khi chơi trực tiếp, vượt ngân sách 2.5 ms của `check:all` | Thế giới vẽ bằng mã (`set:`) vốn được vẽ lại 20–30 lần/giây và dùng lại ở các khung giữa, nhưng cơ chế này tắt với mọi cảnh có overlay — mọi cảnh của youbi-uta có tia nắng hoặc cánh hoa. Giờ overlay dưới nhân vật là một phần của ảnh cache (`worldCacheable`, `overlayPass` trong `stageRuntime.ts`); ở khung dùng lại nó không được vẽ lần nữa; overlay phủ trên (đom đóm, pháo hoa) vẫn vẽ mỗi khung. Video không đổi (khi ghi hình vẫn vẽ mọi khung). Còn ~2.0 ms/khung | `engine.test.mjs`, `input.e2e.mjs` (độ sáng không nhấp nháy khung chẵn/lẻ: vẽ overlay hai lần cho 51 lần nhảy trong 90 khung) |

Sau đó bài thử được commit vào site (giọng VOICEVOX thật, có phần đọc + từ vựng + ngữ pháp + quiz), cùng một bài N4
mới soạn bằng các ops của タヌ Studio: `夏祭りで迷子` (9 cảnh, tình huống lạc nhau ở lễ hội, trò giữ micro phát loa và
trò tìm ピヨ). Hai lỗi tìm thấy khi soạn bài này:

| # | Lỗi | Sửa | Test |
|---|---|---|---|
| F16 | `set_story` với `titleJa` có furigana (`{朝|あさ}のあいさつ`, như `lesson_create` nhận) lưu cả ngoặc vào `titleJa` và vào catalog, thẻ tựa của cảnh đầu vẫn tựa cũ | `titleJa` nhận chữ thường, thẻ tựa đang hiện tựa cũ hiện tựa mới có furigana; kanji thiếu furigana bị từ chối | `test_lesson_tools.py` |
| F17 | Bài chỉ có `people` (mọi bài của タヌ Studio): biểu cảm (`emote`) của câu không có `emoteWho` vẽ ở giữa trời phía trên sân khấu, cảnh cận thì bị cắt mất | `emotePerson`: không có bust trên sân khấu thì biểu cảm đặt trên đầu người nói (`voice` là một người của cảnh). Ba câu của kasa-jizo (ông lão nói) cũng đổi theo | `engine.test.mjs` |

Ba lỗi CI tìm thấy sau khi merge (cả ba không lộ ra ở máy soạn):

| # | Lỗi | Sửa | Test |
|---|---|---|---|
| F18 | CI (Python 3.11) báo 3 tool có mô tả dài hơn 400 ký tự, máy soạn (3.13) thì không: Python < 3.13 giữ thụt đầu dòng của docstring, nên client nhận một chuỗi khác (thêm 4 dấu cách mỗi dòng) | `tool()` đăng ký mô tả bằng `inspect.cleandoc(fn.__doc__)`: cùng một chuỗi ở mọi bản Python | `test_mcp_guides.py` (docstring thụt dòng kiểu 3.11 → mô tả không thụt); pytest chạy lại trên 3.11 |
| F19 | Nghe chép: phát lại (Ctrl+Space) khi clip trước chưa kịp phát → `play()` của clip cũ bị huỷ (AbortError) **sau khi** clip mới bắt đầu, và lỗi muộn đó tắt `isPlaying` của clip mới: nút báo "Nghe câu", đáp án tắt karaoke trong khi giọng vẫn đọc (CI: "the answer lit while it played (0)", trang tự phát sau 180 ms đua với Ctrl+Space). Đọc hiểu (`JlptDokkaiView`) cùng lỗi khi bấm câu này rồi câu khác | Chỉ clip đang phát được báo "đã dừng" (`audioRef.current === audio`) | `karaoke.e2e.mjs`: hai lần phát lại liền nhau → đáp án vẫn sáng, nút "Đang phát..." |
| F20 | Render song song đôi khi khác render một trang (CI: 27 khung của tsukimi): Google Fonts chia font Nhật thành ~120 mảnh theo unicode-range, trình duyệt tải một mảnh lần đầu nó vẽ một chữ của mảnh đó — theo thời gian thật, trong khi đồng hồ ảo đứng chờ. Phần render tua qua các cảnh đầu không chụp ảnh nên tải mảnh ở khung khác, và chữ hiện bằng font thay thế vài khung | Outline của bài có `glyphs` (mọi ký tự bài có thể hiện); mỗi trang render (cả preview) tải mọi mảnh font cho các ký tự đó trước khung 0 (`lib/webFonts.mjs`), thẻ ghi công cũng vậy; báo cáo có `renderer.fontsMissing`, MCP liệt kê font không tải được vào `problems` | `parallel.e2e.mjs` (15 mặt font bài cần chưa tải khi mở trang → đủ trước khung 0; `fontsMissing` rỗng ở cả hai bản render), `engine.test.mjs` (`glyphs`) |

---

## 11. Hai bài N4 mới — một bằng タヌ Studio, một chỉ bằng MCP (12/2026)

Mục tiêu: soạn hai bài N4 thật, dùng càng nhiều công cụ càng tốt, để tìm chỗ thiếu và chỗ sai. VOICEVOX thật
(engine 0.26.2, giải nén từ các layer của image, chạy trên cổng 50021 như mục 10).

| | Bài A — `yuki-omimai` | Bài B — `ike-tsuri-taikai` |
|---|---|---|
| Tên | 雪の日のおみまい — Đi thăm bạn ốm ngày tuyết | 池の釣り大会 — Hội thi câu cá ở ao |
| Cách soạn | タヌ Studio (giao diện, Playwright bấm như người) | chỉ tool MCP `jp-pixel-studio` |
| Nội dung | 7 cảnh, 37 câu, 3:23; ngữ pháp 〜たほうがいい, 〜てもいい, 〜かもしれない, 〜そうだ, 〜ように | 7 cảnh, 24 câu + 21 câu đọc, 2:12; 〜てもいい・〜てはいけない・〜なければならない |
| Trò chơi | kéo đồ chăm bạn ốm, chạm tìm đồ giữ ấm | kéo luật ○/×, chạm vào phao câu (cue cá khi chạm) |
| Nhân vật khách | うさぎ先生 (tạo bằng AI của Studio), động tác `cough` (AI của Studio) | ケロ (`mascot_register_guest`), giọng ちび式じい |
| Bài hát | ru ngủ (♪ Bài hát của Studio) | bài hát luật lệ (`song_check` → `lesson_song`, nhún theo nhịp) |
| Bài đọc | 36 câu, 7 chương, 10 từ, 5 ngữ pháp, 3 quiz | 21 câu, 6 chương, 8 từ, 5 ngữ pháp, 3 quiz |
| Kiểm tra | quick check + validator sạch; ⏱ Timeline; 📦 Xuất gói (39 tệp) + `verify --validate`; 🎬 MP4 3:27 | `lesson_check`, `lesson_timeline`, `lesson_preview` (cảnh, câu, lưới, 9:16), `lesson_package`, `lesson_play`, `lesson_export_mp4` 2:16 |

Công cụ MCP đã dùng thêm: `voicevox_health` / `list_speakers` / `synthesize_line` / `generate_story_audio` (bỏ qua 45
câu đã có, đúng), `audio_mouth_timeline`, `mascot_validate_data` / `upsert_motion` / `export_motion` /
`import_motion` (bắt được thẻ động tác bị sửa sai `lean > 0.3`), `character_export_card` / `import_card`,
`pixellab_detect_grid` / `clean_background` / `clean_sprite` / `slice_spritesheet` / `build_rig` /
`sprite_quality` / `list_palettes`, `direction_list`, `story_validate_content`, `story_validate_catalog` (59 bài, 0
lỗi, 0 cảnh báo). Hai MP4 không có vấn đề (`problems: []`), thẻ ghi công đủ `VOICEVOX:<nhân vật>`.

### 11.1 Lỗi và chỗ thiếu đã sửa (có test)

| # | Vấn đề | Sửa | Test |
|---|---|---|---|
| F21 | Studio không có ô sửa **tên bài và trình độ**: bài tạo ra luôn là N5, thẻ tựa ghi `タヌ劇場 · N5`. `set_story level` của MCP đổi `level` nhưng thẻ tựa vẫn N5 | Hộp **Thông tin bài** (tên Nhật có furigana, tên Việt, trình độ) + chọn trình độ khi tạo bài; một hàm chung `setStoryInfo` cho Studio và `set_story`: thẻ tựa, phụ đề thẻ, tiêu đề phần đọc đi theo nếu đang hiện giá trị cũ; nhận `"N4"` hay `"JLPT N4"` | `studio.test.mjs`, `test_lesson_tools.py` |
| F22 | Nhân vật khách trong Studio **không nói được** (danh sách giọng chỉ có dàn chính) | Khách chưa có giọng được đánh dấu, nút "giọng…" chọn một giọng VOICEVOX (`/api/voices` liệt kê các kiểu nói), dùng `addVoice` chung với op `add_voice` | `studio.test.mjs` |
| F23 | "+ cảnh" / `add_scene` chép vị trí **lúc đầu** cảnh trước: khách vừa đi vào lại đứng ngoài sân khấu, người đã đi khỏi lại xuất hiện | `peopleAtEnd`: cảnh mới bắt đầu ở chỗ mọi người **kết thúc** (`walkTo`, `then`, ai đã `exit`) | `studio.test.mjs` |
| F24 | Ô **cách đọc** (`ttsText`) bị ẩn, câu VOICEVOX đọc sai không biết sửa ở đâu | Nút "+ cách đọc", câu đọc khác furigana được tô đỏ | — (giao diện) |
| F25 | Câu gõ bằng JSON (lời của điểm chạm, `doneLine`) thiếu `jaPlain` / `speakerLabel` → mỗi câu một cảnh báo `[Schema]` | `confirmEditedReadings` điền `jaPlain` và tên người nói như câu tạo bằng form | `studio.test.mjs` |
| F26 | `add_cue` chỉ gắn được vào **câu thoại**: không thể cho cá hiện ra khi chạm phao, hay ai đó nhảy khi xong trò chơi (phải `put_scene` cả cảnh) | `add_cue {scene, done: true \| spot: id \| step: n, who, action \| walkTo}`; kiểm tra cảnh có trò chơi, spot tồn tại, step trong khoảng | `test_lesson_tools.py` |
| F27 | **Không có cách nào tạo phần Bài đọc** (câu, chương, từ vựng, ngữ pháp, quiz): bài của Studio có phần đọc rỗng, agent phải chép tay audio / khẩu hình / mora của từng câu | Op `build_reading` (MCP) và nút **📖 Tạo** trong Thông tin bài (Studio): mỗi câu có giọng thành một câu đọc kèm clip, mỗi cảnh một chương, tự tô từ vựng, điền `exampleJa` của ngữ pháp; phần không đưa vào được giữ; `unvoiced` liệt kê **id câu thoại** cần lồng tiếng | `studio.test.mjs`, `test_lesson_tools.py` |
| F28 | `doneLine` của nhân vật khách có `speakerLabel: "kero"` (id giọng) thay vì ケロ | `newLine` lấy tên người nói qua `speakerName` | `test_lesson_tools.py` |
| F29 | Agent phải **đoán tên** nhạc nền / ánh sáng / overlay (đoán `bgm: "village"` → `[Unknown BGM]`; `village` là tên bối cảnh) | `lesson_list` trả thêm `vibe`: `bgm`, `light`, `overlays`, `emote`, `sfx` lấy từ chính danh sách của validator | `test_lesson_tools.py` |
| F30 | Mã chẩn đoán của thẻ tiếng Việt bị hỏng: `[No Hán Việt]` → `no-h-n-vi-t` | `code_of` bỏ dấu (NFKD, đ→d): `no-han-viet` | `test_diagnostics.py` |
| F31 | Test "quick check passes the real lessons" không nạp khách của `characters.json` (app thì có, qua `sharedPack.ts`), nên mọi bài có khách bị báo `[Unknown Mascot]` | Test nạp khách như app | `studio.test.mjs` |
| F32 | Lưu một cảnh ở tab Cảnh ghi lại **cả** `scenes.json` theo indent 1 (mỗi diễn viên thành 7 dòng): diff 130 dòng cho một cảnh mới | `write_json` ghi `scenes.json` như tệp vẫn được giữ: `params` và mỗi diễn viên một dòng (`leaf_compact_json`, tệp hiện có ra giống hệt) | `test_studio_server.py` |
| F33 | Mục catalog của bài Studio chỉ có `vocabCount`: thẻ bài trong thư viện hiện 0 ngữ pháp, 0 quiz | `catalogEntry` và lần lưu (`sync_catalog_entry`) ghi cả `grammarCount`, `quizCount` | `test_lesson_tools.py` |

### 11.2 Còn để ngỏ (chưa sửa)

**タヌ Studio**
- Form cảnh không có núm của bối cảnh: cảnh `house` buổi trưa vẫn thấy trăng ngoài cửa sổ, không có `tod` cho nhà.
- Form không tạo được **đi vào / đi ra** (`walkTo`, `then: exit`) — chỉ gõ JSON; MCP thì có.
- Form trò chơi không có ô `doneLine` và câu nói của từng điểm chạm / thẻ — chỉ gõ JSON.
- Từ vựng / ngữ pháp / quiz của Bài đọc chưa có chỗ nhập (nút 📖 Tạo mới làm phần câu và chương); bài A dùng
  `build_reading` của MCP cho phần này.
- AI của Studio tạo động tác `cough` không kèm âm thanh (sự kiện không có `sfx`).
- Thư viện cảnh có sẵn (📚) toàn N5; nên có vài khối N4 (xin phép, khuyên bảo, hẹn).
- Vòng của điểm chạm được kiểm không đè mặt, nhưng **nhãn** của điểm chạm thì chưa.
- Link chia sẻ dài ~16 KB (bài 37 câu): một số ứng dụng chat cắt URL.
- Xuất video: thanh tiến độ vài phút không có số khung.
- Không có cách tạo **ảnh đại diện** (`thumb.png`) cho bài: bài Studio hiện hình konbini chung chung trong thư viện.
  Hai bài mới lấy ảnh 320×200 từ canvas sân khấu bằng tay (Playwright); nên có nút / op chụp một khung làm thumbnail.
- Lồng tiếng lại một câu nhiều lần trước khi lưu để lại clip mồ côi (bản sửa chỉ xoá clip của bản đã lưu, cố ý), và
  validator không cảnh báo tệp audio không câu nào dùng (bài A còn một tệp, đã xoá tay).

**MCP**
- `lesson_preview(line=…)` bắt đầu cảnh **tại câu đó**: các cue trước (quăng cần, đi vào) chưa chạy nên khung hình sai
  trạng thái; dùng `scene` + `at` giây thì đúng.
- Bối cảnh `pond`: mặt đất (`feet` 151) chỉ là cầu gỗ (x ≤ 128); người đặt bên phải đứng trên mặt nước mà không có cảnh
  báo (ケロ trong bài B).
- Câu cá trong bài: `show_fish` không cầm cá (cá chỉ vẽ trong tập lab `crafts.js`); vị trí phao sau `reel` (~x 250)
  không đoán trước được, đặt điểm chạm phải thử.
- Khách chỉ có `bowtie` làm phụ kiện: không làm được kappa (mai, mỏ, đĩa trên đầu).
- `mascot_upsert_motion` không chạy `checks` của động tác (`mascot_import_motion` thì chạy).
- `lesson_edit(save=False)` chỉ chạy quick check: cảnh báo của validator (`[No Hán Việt]`) chỉ hiện khi lưu thật.
- `lesson_get(scene=…)` trả cả tóm tắt bài lẫn JSON cảnh (dài); `story_validate_catalog` trả kết quả của cả 59 bài kể
  cả bài sạch; `pixellab_list_palettes` in mọi màu của mọi bảng (~1000 dòng) — nên có bản gọn (tên + số màu).
- `pixellab_clean_sprite` với ảnh gốc nhỏ (bình tưới 28×20 → 32×32): tỉ lệ pixel lẻ tăng 5.2% → 9.1%
  (`pixellab_sprite_quality`); nên cảnh báo khi ảnh vào nhỏ hơn đích.
- `audio_mouth_timeline` không có Rhubarb thì đoán nguyên âm theo âm lượng, bỏ qua `text`; có thể lấy nguyên âm từ
  `audio_query` của VOICEVOX cho chính câu đó.
- 9:16: sân khấu chỉ chiếm ~40% chiều cao trên, nửa dưới trống dưới phụ đề (cảnh câu cá của bài B). Cảnh có trò
  chơi luôn hiện cả sân khấu, nên thẻ / nhãn ở x < 36 hay x > 263 (hoặc sát mép trên) nằm ngoài vùng an toàn của
  app — chỉ là cảnh báo của `--check` (bài B 7 nhãn: cột ○ / × của trò kéo thẻ; tsukimi cũng 3). Bài A đã dời thẻ vào
  giữa. Công cụ soạn (lưới của `lesson_preview`, form trò chơi) chưa vẽ dải an toàn 9:16 này.
- Môi trường: `uv run pytest` (lệnh trong AGENTS.md) dùng pytest toàn cục khi nhóm `dev` chưa cài → các test
  import `server` lỗi `No module named 'httpx'`; cần `uv sync --extra dev` (hoặc `uv run --extra dev pytest`).

---

## 12. Nguồn tham khảo

- HyperFrames: [github.com/heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) ·
  [tổng quan](https://www.heygen.com/docs/hyperframes-overview) ·
  [bài review DEV](https://dev.to/andrew-ooo/hyperframes-review-heygens-html-to-video-for-ai-agents-170i)
- Remotion: [MCP](https://www.remotion.dev/docs/agents/mcp) · [Skills](https://www.remotion.dev/docs/agents/skills) ·
  [Skills over MCP](https://www.remotion.dev/docs/agents/skills-over-mcp) · [schemas](https://remotion.dev/docs/schemas) ·
  [visual editing](https://www.remotion.dev/docs/visual-editing) · [4.0](https://www.remotion.dev/blog/4-0) ·
  [Lambda concurrency](https://www.remotion.dev/docs/lambda/concurrency) ·
  [so sánh Motion Canvas](https://www.remotion.dev/docs/compare/motion-canvas)
- PixelLab: [pixellab-mcp (npm)](https://npmjs.com/package/pixellab-mcp) ·
  [mcpservers.org](https://mcpservers.org/servers/pixellab-code/pixellab-mcp) ·
  [PixelLab API](https://www.pixellab.ai/pixellab-api) · [MCP docs](https://api.pixellab.ai/mcp/docs)
- So sánh công cụ video lập trình:
  [pkgpulse](https://www.pkgpulse.com/guides/remotion-vs-motion-canvas-vs-revideo-programmatic-video-2026) ·
  [autoae](https://autoae.online/blog/remotion-alternatives-compared-2026)
- MCP 2025-11-25: [changelog](https://modelcontextprotocol.io/specification/latest/changelog) ·
  [WorkOS](https://workos.com/blog/mcp-2025-11-25-spec-update) · [SEP-2663 Tasks](https://modelcontextprotocol.io/seps/2663)
