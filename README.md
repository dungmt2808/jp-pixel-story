# jp-pixel-story 🍙✨

**Nền tảng học Tiếng Nhật 2D Pixel Art tương tác & Luyện đề JLPT 4 kỹ năng — chi phí vận hành 0đ** (kết hợp **VOICEVOX** local + **Mini-PixelLab & JLPT QA MCP Server** + **HTML5 Canvas / React** + **GitHub Pages**).

👉 **Dùng thử trực tuyến:** https://dungmt2808.github.io/jp-pixel-story/
🎮 **Tập mascot tương tác** (お月見, またね, タヌ劇場, ころころ村, 編む・釣る): mục *Tập mascot tương tác* trên trang chính · video tham khảo nằm trong repo (`labs/mascot-motion/videos`, `VIDEOS.md`)

---

## ✨ Điểm nổi bật (v2.0)

### 1. Thư viện 51 bài học chuẩn 3 danh mục
- **📝 Đề thi JLPT (41 bài — 12 kỳ JLPT N4 từ 2010 đến 07/2026 + đề luyện LĐ-01, 1.194 câu):**
  - **漢 文字・語彙・文法 (`JlptGengoView`):** Đủ 49 câu/kỳ (28 Từ vựng + 21 Ngữ pháp), tự ẩn Furigana & dịch chống lộ đáp án câu Kanji, nháp ghép 4 mảnh câu `★` tương tác (`問題2`), đoạn văn đục lỗ bấm điền trực tiếp (`問題3`).
  - **📖 読解 問題4・6 (`JlptDokkaiView`):** Khung Email / Giấy nhắn / Thông báo / Bảng tra cứu chuẩn đề thật, có **bộ lọc điều kiện đồng bộ nhiều bảng** (`問題6`), **mô phỏng thời tiết nắng/mưa** & **trục thời gian mốc giờ** (`問題4`), giọng VOICEVOX từng câu + Daily Dictation.
  - **🎬 読解 問題5 (`CinemaStage`):** Chuyển thể nguyên văn bài đọc trung văn (`デパートの雨の音楽` & `日本の生活`) thành hoạt ảnh 2D pixel tương tác + câu 25–27 thi thật.
  - **🎧 聴解 (`JlptChoukaiView`):** Đủ 28 câu/kỳ cắt trực tiếp từ MP3 gốc phòng thi, tranh minh họa xóa sạch watermark, 2 chế độ **Thi thử / Học sâu**, Script đầy đủ `ふりがな` + **26 câu Daily Dictation giọng Nhật thật**.
- **💬 Tình huống đời sống (`situation`):** `夜のコンビニ` (Mua cơm nắm nửa đêm), `深夜のラーメン屋` (Gọi mì Ramen đêm mưa), `はじめてのお花見` (truyện demo engine `cinema` dữ liệu hoá + nhân vật hoạt hình theo frame).
- **📖 Câu chuyện & Đọc hiểu (`story`):** `鶴の恩返し` (Chim Hạc Trả Ơn — AI Pixel Art thống nhất bảng màu), `ハチ公の話` (Chú chó Hachikō ở ga Shibuya), `笠地蔵` (diễn xuất bằng tư thế chính), `おむすびころりん` (truyện style-v2 đầu tiên), `ごんぎつね` (N4, 12 cảnh chuyển động), `ことば村` tập 1 (dàn nhân vật dùng chung), `お月見` (N5 — tập mascot タヌ・ピヨ・ダイフク đầu tiên chạy trên engine chính: kéo bánh dango Piyo đếm ひとつ…むっつ, chạm mây, có ふりがな / Dịch / đọc bài / quiz / Daily Dictation).

### 2. Trải nghiệm học Tiếng Nhật 3 trong 1 (không Romaji)
- **Smart Furigana (`ふ 全` / `ふ N4+` / `ふ OFF`)**: tự động ẩn furigana trên Kanji N5 quen thuộc (`N5_KANJI`), chỉ hiện furigana cho từ N4+ (tắt hoàn toàn chỉ với 1 chạm, cú pháp gọn `{漢字|かんじ}`).
- **Learner Controls v3 trên Video (`CinemaStage`):** **Tạm dừng / Phát (`P` / `Space`)**, **Nghe lại câu (`R`)**, **Tốc độ giọng (`0.75×` / `1×` / `1.25×`)**, ngăn kéo **Lịch sử hội thoại (`📜`)**, và bấm từ vựng gạch chân ngay trên phụ đề để lưu **Thẻ SRS (SM-2) + Xuất Anki (`.tsv`)**.
- **`🇻🇳 Dịch ON/OFF`** trên **tất cả video tương tác**, trang Bài đọc và phòng luyện JLPT.
- **🎧 Daily Dictation (`DictationView`):** Chế độ gõ chép chính tả (chấp nhận cả Kanji lẫn Hiragana, diff từng ký tự) & chế độ ghép cụm từ trên điện thoại, phím tắt `Ctrl+Space` / `Alt+H`, tự lưu tiến độ trên trình duyệt. Đáp án sáng dần từng mora khi câu đang phát (đọc theo — shadowing).
- **Karaoke theo mora:** phụ đề video sáng dần đúng lúc giọng đọc tới từng mora, cả furigana (`web/src/engine/karaoke.ts`). Thời điểm lấy từ `moras` mà công cụ VOICEVOX ghi cùng `mouth`; câu tạo giọng trước đó thì rải theo lúc miệng mở. MP4 có cùng hiệu ứng (khung nào cũng đúng), `.ja.vtt` mang mốc thời gian từng mora. Tắt: `?karaoke=off`.

### 3. Local MCP Server 58 công cụ (56 mặc định + 2 trả phí khi có key) (`mcp-server/server.py`)
Dùng tự động cho cả **Antigravity** (`.agents/plugins/jp-pixel-studio/`) và **Claude Code** (`.mcp.json` & `.claude/skills/jp-pixel-story/`):
- **Tài liệu dài nằm trong resources, không trong mô tả tool:** mỗi mô tả ≤ 400 ký tự và chỉ tới hướng dẫn `jp://guide/<chủ đề>` (`lessons`, `songs`, `direction`, `pixel`, `story-schema`, `art-style`, `jlpt`, `skill`, `toolsets`; client không đọc resource thì gọi tool `jp_guide`). Bài học đọc được ở `jp://lesson/<id>`, danh mục `jp://lessons`, bộ đạo diễn `jp://direction`. 3 prompt quy trình: `make_lesson`, `add_song`, `review_lesson`. `JP_STUDIO_TOOLSETS=studio,voice` chỉ đăng ký các nhóm đó (`studio`, `voice`, `pixel`, `mascot`, `qa`, `jlpt`, `paid`; mặc định tất cả, `paid` chỉ khi có `PIXELLAB_SECRET`) — `mcp-server/guides/`, `mcp-server/tests/test_mcp_guides.py`.
- **Mỗi tool có MCP annotations** (`readOnlyHint` / `destructiveHint` / `idempotentHint`): client có thể cho chạy ngay các tool chỉ kiểm tra, và hỏi trước tool sửa đè tại chỗ (`lesson_edit`, `mascot_upsert_motion`, `pixellab_repalette_story`…) — `mcp-server/tests/test_tool_annotations.py`.
- **VOICEVOX TTS (6 tools):** `voicevox_health`, `voicevox_list_speakers`, `voicevox_synthesize_line`, `voicevox_generate_story_audio`, `voicevox_generate_dokkai_audio`, `voicevox_generate_standalone_pack` — cache theo `ttsHash`, nén giọng mono mặc định `VOICEVOX_MP3_BITRATE=48k`, lưu tiến độ khi engine lỗi giữa chừng, gói standalone không ghi đè dữ liệu viết tay.
- **Lip sync cho giọng không phải VOICEVOX (1 tool):** `audio_mouth_timeline` — giọng thu âm / TTS khác → chuỗi `mouth` (`"0.00:n 0.12:a …"`, cùng dạng VOICEVOX sinh từ mora). Có [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync) (`RHUBARB_BIN=/đường/dẫn/rhubarb`) thì dùng bộ nhận dạng `phonetic` (chạy được tiếng Nhật, câu thoại làm gợi ý) và đổi hình miệng A–H/X → n/i/e/a/o/u; không có thì mở/đóng miệng theo độ to của giọng (mở trên âm tiết, khép khi ngừng, không nháy < 50 ms). `story_dir=` điền cho mọi câu có audio mà chưa có `mouth`.
- **Đạo diễn hình ảnh (1 tool):** `direction_list` — bộ "direction" (`web/src/engine/direction/`): 5 preset (`storybook`, `anime_comedy`, `documentary`, `quiet_drama`, `music_video`), cỡ cảnh, cách máy chạy, chuyển cảnh và các quy tắc validator kiểm (`[Jump Cut]`, `[180 Rule]`…); sửa bằng `lesson_edit` (`set_direction`, `set_shot`, `set_transition`).
- **Content QA (2 tools):** `story_validate_content`, `story_validate_catalog` — Furigana, MP3, quiz, thư mục mồ côi, asset lệch bảng màu/thiếu, `meta.json`/`rig.json` hỏng, audio cũ; cảnh báo (hoặc lỗi nếu truyện khai báo `artQuality`) về viền, nhiễu, số màu, thiếu provenance; kiểm tra luôn mascot thủ tục (`mascot:<key>`, `costume`).
- **Procedural Mascot Studio (6 tools):** `mascot_validate_data`, `mascot_register_guest`, `mascot_upsert_motion`, `mascot_export_to_story`, `mascot_export_motion` / `mascot_import_motion` (thẻ động tác `tanu-motion/1` để AI khác đọc, sửa rồi nhập lại có kiểm tra — xem `labs/mascot-motion/README.md`) (chỉnh trong `labs/mascot-motion/` + dev workbench `?mode=studio`, lõi TypeScript tại `web/src/engine/mascot/`, xuất `sprite` / `rig` tự động khóa bảng màu của truyện bằng OKLab và báo nhóm màu bị gộp; bảng `mascot_cast` giữ đủ màu). Danh sách nhân vật / động tác / giới hạn tư thế dùng chung một `web/src/engine/mascot/schema.json` sinh từ lõi TS; validator báo `[Mascot Action]` khi bài học gọi động tác không có.
- **Mini-PixelLab — xử lý ảnh (9 tools):** `pixellab_clean_background`, `pixellab_clean_sprite`, `pixellab_slice_spritesheet` (chung tỉ lệ + điểm neo, chống trôi `centroid`/`bust`), `pixellab_detect_grid` + `pixellab_depixelize` (dò lưới pixel giả của ảnh AI → dựng lại pixel thật), `pixellab_cleanup_sprite` + `pixellab_sprite_quality` (dọn nhiễu, ép viền `#241712`, góc pixel-perfect), `pixellab_relock_palette`, `pixellab_list_palettes`.
- **Mini-PixelLab — bảng màu, nguồn gốc & ảnh mới (5 tools):** `pixellab_extract_palette` (trích/mở rộng bảng màu theo không khí cảnh), `pixellab_repalette_story` (cho một truyện/series đã có **bảng màu riêng** bằng cách phát lại `provenance.json`: chỉ đổi bảng màu, ảnh cũ không nguồn giữ nguyên byte và giữ màu), `pixellab_reprocess` (dựng lại asset từ `provenance.json`, kiểm tra trùng khớp từng byte), `pixellab_apply_art_manifest` (thả ảnh gốc vào `art-src/<truyện>/` theo `art.json` → tự xử lý và gắn vào đúng cảnh; `palette_build` dựng **bảng màu riêng của truyện** từ chính tranh của truyện, nền không dither, mỗi sheet nhân vật một ngân sách 32 màu), kèm tách vật thể để cho chạy), `pixellab_extract_object` (tách một vật ra khỏi ảnh nền: đũa thần cho pixel art, đường viền lasso cho ảnh gốc; lấp chỗ trống).
- **Mini-PixelLab — nhân vật (3 tools):** `pixellab_lock_expressions` (áo/tóc không rung giữa các frame), `pixellab_add_expression` (thêm biểu cảm từ mảnh mắt/miệng), `pixellab_build_rig` (tách đầu/thân → thở, gật đầu, nhún khi nói).
- **Mini-PixelLab — tư thế từ video & cỡ tư thế (5 tools):** `pixellab_stage_clip_input` (khung đầu cho clip image-to-video: nhân vật từ ảnh tham chiếu trên một đường mặt đất, ghép đạo cụ vào tay), `pixellab_clip_sheet` (xem khung theo giây để chọn), `pixellab_poses_from_clip` (khung đã chọn → tư thế đúng tỉ lệ ảnh tham chiếu, nhiều nhân vật một clip, bù camera tự phóng to), `pixellab_pose_beside_master` (tư thế vẽ cạnh nhân vật gốc → cắt đúng cỡ), `pixellab_measure_prescale` (đo `prescale` theo cỡ đầu); art.json cũng nhận thẳng `"prescale": "auto"` và tư thế `{"clip": ..., "t": [...]}`.
- **PixelLab API — tuỳ chọn, trả phí (2 tools):** `pixellab_api_generate` (ảnh từ prompt tiếng Anh; có `style_image` thì sao phong cách một sprite sẵn có) và `pixellab_api_animate` (N khung một động tác từ ảnh nhân vật) gọi API thật của pixellab.ai — toolset `paid`, chỉ hiện khi server có `PIXELLAB_SECRET` (không có key thì không chiếm chỗ trong ngữ cảnh của agent). Bảng màu của bài gửi kèm làm "forced color palette"; ảnh về thành raw `art-src/<bài>/pixellab/<key>.png` + `<key>.source.json` (prompt, seed, chi phí, sha ảnh đã gửi), vào `art.json` (`items` / nhân vật kiểu `frames`), rồi đi đúng pipeline Mini-PixelLab: khoá bảng màu, `assets.items` / `assets.sprites`, provenance ghi cả nguồn của raw nên `pixellab_reprocess` dựng lại từng byte mà không gọi API lần hai. Không có key thì đường miễn phí vẫn là mặc định (`mcp-server/pixellab_api.py`, `guides/pixel.md`).
- **JLPT (1 tool):** `jlpt_clean_exam_image`.
- **Chẩn đoán có cấu trúc + JSON Schema:** `lesson_check` / `lesson_edit` trả `checks` (`story_validate_content`: `diagnostics`) dạng `{code, severity, message, path, line, fix}`; `fix` là một thao tác `lesson_edit` gửi được ngay hoặc tool cần chạy (`mcp-server/diagnostics.py`). `web/src/types/story.schema.json` sinh từ kiểu TS (`npm run gen:story-schema`, `npm test` báo khi cũ), đọc được ở `jp://schema/story`; trường app không đọc (gõ sai tên) thành cảnh báo `[Schema]` kèm tên gần đúng.
- **タヌ Studio bằng lệnh (14 tools, `mcp-server/lesson_tools.py`):** `lesson_list`, `lesson_get`, `lesson_create`, `lesson_edit`, `lesson_check`, `lesson_voice` (client có elicitation được hỏi từng câu VOICEVOX đọc khác furigana: Có → lưu cách đọc và tạo giọng lại), `lesson_preview` (từ một cảnh, hoặc từ một câu: `line=`, `at=start|mid|end`), `lesson_timeline` (mỗi cảnh / câu / trò chơi phát lúc nào, bao lâu — đo bằng chính player trên đồng hồ của MP4), `lesson_play` (client có MCP Apps: player của site phát bài ngay trong khung chat, gói bài gửi qua postMessage, kịch bản có furigana bên dưới — `mcp-server/lesson_app.py`, `mcp-server/apps/lesson_player.html`; client khác nhận kịch bản + link), `lesson_package`, `lesson_export_mp4` / `lesson_export_status`, `character_export_card` / `character_import_card` — AI soạn bài mascot bằng chính mã của các nút trong tab Bài học (`labs/mascot-motion/lesson.js` qua `lesson_cli.mjs`): thêm câu `{漢字|かんじ}`, động tác theo câu, nhân vật, bối cảnh, cảnh dựng sẵn, khối cảnh làm sẵn (`insert_block`: chào hỏi, tự giới thiệu, mua hàng, đếm, hỏi đường, tạm biệt — `labs/mascot-motion/blocks.json`, có ảnh, đổi được vai; trong Studio là 📚 Thư viện), trò kéo / chạm; mỗi lần sửa trả về chỗ đổi + kiểm tra nhanh, chỉ lưu lên đúng `version` đã đọc (bài vừa bị sửa ở chỗ khác thì không ghi đè), không sửa bài sinh từ `build_story.py`. Rồi tạo giọng VOICEVOX, ảnh PNG xem thử cảnh, gói `.lesson.zip`, MP4 kèm ảnh từng cảnh / từng câu để AI tự nhìn. Thẻ nhân vật khách (`tanu-character/1` + ảnh + prompt) cho AI khác sửa rồi nhập lại có kiểm tra. Hướng dẫn: `labs/mascot-motion/HUONG_DAN_STUDIO.md` §9.4.
- **Nhúng bài vào blog / LMS (`<jp-lesson>`, `web/public/embed/jp-lesson.js`):** một dòng script, player chính của site chạy trong khung; gói `.lesson.zip` ở site khác được thẻ tự tải rồi gửi cho player (không cần CORS); sự kiện `jp-lesson-loaded` / `-scene` / `-done` / `-error` cho LMS đánh dấu xong bài.
  ```html
  <script src="https://dungmt2808.github.io/jp-pixel-story/embed/jp-lesson.js"></script>
  <jp-lesson src="bai-cua-toi.lesson.zip"></jp-lesson>
  <jp-lesson story="yo-hisashiburi" aspect="9:16" autoplay></jp-lesson>
  ```

### 4. Engine hoạt hình dùng chung (`web/src/engine/`)
- **`useStageRuntime`**: 1 runtime cho cả 5 stage (tải asset/sprite, phát giọng — nếu trình duyệt chặn autoplay vẫn giữ đúng `durationSec`, chuyển cảnh Bayer, vòng lặp render, tín hiệu cho exporter).
- **Pixel-perfect**: vẽ vào buffer 320×200 rồi phóng **số nguyên** lên canvas; `drawPixelImage` / `drawSpriteFrame` / `drawPixelZoom` không bao giờ scale lẻ.
- **`SpriteAnimator`**: hoạt hình theo frame từ `meta.json` (idle chớp mắt, talk mấp máy miệng khi nhân vật nói).
- **`RigAnimator`**: nhân vật tách đầu/thân từ `rig.json` — thở, gật đầu khi nghe, nhún đầu khi nói, luôn theo bước nguyên pixel.
- **`CinemaStage` dữ liệu hoá 100%**: phông (`bg:` / `proc:`), hiệu ứng (`petals`, `snow`, `rain`, `bath_steam`), dàn nhân vật, ghi chú, nhãn nút… đều khai báo trong `story.json`.
- **Player điện ảnh v2** (giao diện kiểu ClassMate): thanh công cụ trên (`?` thẻ nhân vật, `ふ`, `JA·VI`, âm thanh), phụ đề nằm *dưới* khung hình, title card, tem địa điểm, nhãn chữ có đường dẫn 1px, mini-game kéo / chạm / giữ (`interaction`) với con trỏ tự chơi khi xuất video, thẻ thông tin giấy cũ có mục bí mật mở khoá, chuyển cảnh hoà tan dither (`cinemaFx.ts`, `cinemaUi.ts`).
- **Bộ "vibe"** (học từ hoạt hình ngắn kiểu パラ高 / Psych2Go): ký hiệu manga pixel trên nhân vật (`emote`), máy quay đẩy/giật/rung/lia (`camera`), chữ to kiểu show Nhật (`telop`), hiệu ứng âm thanh (`sfx`), ánh sáng theo giờ phủ cả khung (`light`), nhạc nền theo cảnh (`bgm`). Video MP4 có cả nhạc nền + SFX, nhạc tự nhỏ khi nhân vật nói.
- **Bộ direction — đạo diễn hình ảnh, chuyển động, máy quay, dựng** (`web/src/engine/direction/`, một file dữ liệu `directions.json` dùng chung cho player, validator và MCP): bài chọn một preset bằng `story.direction` (`storybook`, `anime_comedy`, `documentary`, `quiet_drama`, `music_video`, hoặc `{preset, camera, edit, motion, visual}` để đổi từng phần). Player tự chọn cỡ cảnh cho từng câu theo "ngữ pháp máy quay" (toàn cảnh khi tới nơi mới, shot / reverse-shot cho hội thoại, đẩy máy vào khi có cảm xúc, zoom giật khi sốc, mặt người nghe khi phản ứng, kéo ra ở câu cuối), khung theo luật 1/3 + lead room, tránh jump cut, không cắt cảnh trên câu < 0,9 s; chuyển cảnh theo "ngữ pháp dựng" (cùng nơi: cut, nơi mới: dissolve / wipe / slide, thời gian trôi: fade / iris / pixelate — vẽ bằng pixel, không pha alpha). Hàm thời gian giống Remotion (`interpolate`, `spring`, `measureSpring`, `springToCss`) và một bảng easing chung cho canvas + CSS. Thử preset trên bài bất kỳ: `?direction=<preset>` / `export_video.mjs --direction <preset>`. Chi tiết: `.claude/skills/jp-pixel-story/references/direction.md`.
- **Video dọc + nhảy:** `--aspect 9:16` xuất 1080×1920 (phụ đề ở trên, mỗi cảnh tự phóng vào nhân vật, ghi công VOICEVOX ở dưới; xem trên web bằng `&aspect=9:16`). Mascot nhảy `dance_wassup` (điệu tự biên theo tinh thần trend "wassup", viết theo phách: `labs/mascot-motion/dances.mjs`) trên nhịp jersey club 140 BPM tự tổng hợp (`bgm: "club"`); bài mẫu `yo-hisashiburi`.
- **Tuyến B — thế giới vẽ bằng code** (`set:shibuya`, `people`, `cues`): nhân vật toàn thân đi/đứng/ngồi/chạy, trời đổi giờ, tàu vào ga, mùa và thời tiết đổi theo từng câu thoại hoặc mini-game; Hachikō đã chuyển lên engine theo cách này.
- **Dàn mascot vẽ bằng code trong bài học** (`people` kind `mascot:tanu|piyo|daifuku|neko|tsuru`): cùng **một** lõi với タヌ Studio (`web/src/engine/mascot/`; Studio và các tập `import` bản dựng `labs/mascot-motion/mm_core.js`, một ES module — `npm run gen:labs-core`; không còn `window.MM`; nét vẽ của lõi lab đã duyệt được khoá bằng `web/tests/mascot_golden.test.mjs`), mọi động tác của `labs/mascot-motion/motions.json` dùng được ngay (`do: "count_up"`), động tác chạy từ lúc có cue và trộn mượt từ tư thế trước, mascot đang nói nhép miệng theo mora VOICEVOX và người nghe quay nhìn người nói. Bối cảnh `set:village` / `set:engawa` / `set:moon_close` là **chính** `labs/mascot-motion/world*.js` (một nguồn, `web/src/engine/proc/labsWorlds.ts`), đạo cụ xếp theo chiều sâu với nhân vật và ánh sáng của cảnh phủ lên nhân vật. Khi chơi trực tiếp, thế giới vẽ lại 30 (máy chậm: 20) lần/giây; video xuất vẫn vẽ mọi khung.
- **タヌ Studio → tab Bài học** (`labs/mascot-motion/studio.html`): mở `story.json` của một bài cinema, sửa từng cảnh, kiểm tra (nhanh trong trình duyệt — gồm mọi động tác mascot so với thư viện đang mở — và `content_validator` thật qua `studio_server.py`), **xem thử bản chưa lưu** ngay trong app chính (`?preview=studio`, `web/src/utils/studioPreview.ts`), rồi lưu giữ nguyên định dạng file.
- **Tương tác mới cho mọi truyện:** kéo-thả `pool` (đồ cùng loại: thả lên khay là vào ô trống kế tiếp), `stepLines` (một câu thoại cho mỗi bước, xếp hàng nên không chồng tiếng — đếm ひとつ、ふたつ…), câu thoại `waitSec` (thế giới diễn trước rồi mới nói).
- **Tuyến C — tranh + lớp chuyển động** (`scene.motion`): cảnh trôi sau cửa sổ tàu, vệt nắng lướt, rung toa, đèn "thở", khói bốc, sàn lấp lánh, vật tách ra từ tranh chạy theo đường đi và khuất sau khung kính (`sceneMotion.ts`).
- **Diễn xuất bằng tư thế** (học từ cách video mẫu vẽ Edison): mỗi nhân vật có một sheet *tư thế chính* (`art.json` `kind: "poses"`: tranh gốc + bản sửa "chỉ đổi tay", ghép ở ảnh gốc nên mặt và áo không nhấp nháy). Nhân vật đổi tư thế theo câu thoại, theo lựa chọn hoặc khi chạm trúng một điểm (`cues` + `pose`); cắt sang trung cảnh giữa chừng (`actors`); hiện dần vào khung (`fadeIn`); tương tác điều khiển tư thế (`interaction.drive`: giữ tay thì ông lão đan nón, mỗi chiếc nón đặt lên tượng là một động tác).
- **Đồ vật đổi theo tay người chơi**: `slide` (kéo cửa fusuma, phòng bên trong lộ ra theo tay), `turn` (xoay kim đồng hồ, dòng giờ tiếng Nhật có furigana chạy theo: 4時48分 → 5時半), `pump` (bấm theo nhịp — giã bánh mochi 「ぺったん」, chạm / chuột / phím cách), đồ vật có trạng thái là sheet tư thế như nhân vật. Cảnh tối `light: "dark"` vẫn giữ đốm chạm, thước đo sáng rõ.
- **Ô tưởng tượng** (`thought` trên câu thoại): khung tranh + chuỗi chấm từ đầu người nói, cho 〜たい / 〜たかった (ông lão nghĩ tới bà và đĩa mochi).
- **Trang đọc bài kiểu 文庫本**: mục lục chương, ảnh cảnh trong hoạt ảnh + nút xem lại cảnh, đọc cả chương có tô câu, chạm từ gạch chân → thẻ từ (âm Hán Việt, cấp độ, nghĩa, câu trong bài), giấy 和紙/古書/夜, 横書き/縦書き, bài kiểm tra có dấu 合格.

---

## 🗂️ Cấu trúc thư mục

```text
jp-pixel-story/
├── .agents/plugins/jp-pixel-studio/   # Antigravity Plugin (MCP + Rules + Skill v2.0 + References)
├── .claude/skills/jp-pixel-story/     # Bản đồng bộ 100% cho Claude Code
├── art-src/                           # Ảnh gốc (không deploy) để dựng lại asset từ provenance.json
├── .github/workflows/deploy-pages.yml # CI tự chạy pytest + npm test + npm run build → GitHub Pages
├── mcp-server/                        # Local Python MCP Server (58 tools + guides/resources/prompts + MCP App + pytest)
├── web/                               # React + Vite + HTML5 Canvas App + unit tests (npm test)
│   ├── public/stories/                # 51 bài học (index.json, story/choukai/dokkai/gengo.json, MP3)
│   ├── src/engine/                    # useStageRuntime, pixelScale, spriteAnimator, cinemaBackdrops...
│   └── src/components/                # CinemaStage, ReadingView, Jlpt*View, DictationView
├── exporter/                          # Xuất MP4 tất định (đồng hồ ảo Playwright + FFmpeg) + E2E check
└── labs/mascot-motion/                # Dàn mascot vẽ bằng code: タヌ Studio, 6 tập (5 tập tương tác lên Pages) + video tham khảo (videos/, VIDEOS.md)
```

---

## 🚀 Chạy & Kiểm thử Local

```bash
# 1. Kiểm thử Backend MCP & quét QA toàn bộ bài học trong index.json
cd mcp-server
uv sync --extra dev
PYTHONPATH=. uv run pytest -v

# 2. Chạy unit test Frontend (ruby, dictation & engine) + build kiểm tra
cd ../web
npm install
npm test
npm run build:site   # = vite build + labs/ (tập mascot, タヌ Studio; WAV → MP3): đúng site GitHub Pages, CI dùng cùng lệnh

# 3. Khởi động bản dev trên trình duyệt
npm run dev
```

### Xuất Video `.mp4` tự động (`exporter/`)
```bash
cd exporter
npm install
npm test                                              # unit test timeline/audio
node export_video.mjs --story hanami-first            # MP4 30fps, 960x600, đồng bộ tiếng-hình chính xác từng frame
node export_video.mjs --story hanami-first --check    # chạy nhanh hết truyện, không xuất video
npm run check:all                                     # mọi truyện hoạt hình phải chạy hết, không lỗi, không chồng tiếng
npm run test:e2e                                      # xuất MP4 thật rồi đo độ lệch tiếng-hình (≤ 50 ms)
node export_video.mjs --package bai.lesson.zip        # MP4 từ một gói bài (site không cần có bài đó)
node export_video.mjs --story yo-hisashiburi --aspect 9:16   # video dọc 1080x1920 cho TikTok / Reels / Shorts (chữ nằm trong vùng an toàn của app)
node export_video.mjs --story tsuru-ongaeshi --direction quiet_drama --verify-frames 30   # thử một preset direction, lưu 30 khung để xem
node export_video.mjs --story tsukimi --workers auto  # render nhiều đoạn cùng lúc (mỗi đoạn một trang, cùng đồng hồ ảo), nối không encode lại
# Mọi MP4: H.264 BT.709 (có gắn tag màu), tiếng 48 kHz chuẩn hoá -16 LUFS + limiter, +faststart, đọc lại sau khi xuất
# Cạnh MP4: phụ đề .ja.srt / .ja-kana.srt (cách đọc trong ngoặc) / .ja.vtt (ruby + mốc từng mora) / .vi.srt / .vi.vtt,
# <out>.description.txt (ghi công + hashtag), <out>.timeline.json (thời điểm từng câu, lỗi, `renderer`: Chromium / ffmpeg / font)
npm run test:package                                  # bản nháp → gói → trình duyệt sạch chơi hết (chuột + cảm ứng) → MP4 từ gói
npm run test:parallel                                 # render song song = đúng từng khung của render một trang (md5)
npm run test:karaoke                                  # phụ đề + đáp án Nghe chép sáng dần theo mora
```

### Render tái lập được bằng Docker (`Dockerfile`)
Cùng một MP4 trên mọi máy: Chromium của chính bản Playwright exporter dùng (image ghim digest), ffmpeg ghim phiên bản từ
snapshot Ubuntu theo ngày, font của app tải sẵn và kiểm sha256 (`docker/fonts.txt`, dùng thay Google Fonts:
`--local-fonts`), app build sẵn trong image. `exporter/tests/docker.test.mjs` (trong `npm test`) báo khi Dockerfile,
danh sách font và phiên bản Playwright lệch nhau.
```bash
docker build -t jp-pixel-story-render .
docker run --rm -v "$PWD/out:/out" jp-pixel-story-render --story tsukimi --out /out/tsukimi.mp4
docker run --rm -v "$PWD:/work" jp-pixel-story-render --package /work/bai.lesson.zip --out /work/bai.mp4
docker run --rm jp-pixel-story-render --story tsukimi --check      # chỉ chạy kiểm tra timeline
```
Thêm `--user "$(id -u):$(id -g)"` để file ra thuộc về bạn.

### Gói bài `.lesson.zip` (phát hành một bài)
- **Xuất:** タヌ Studio → tab Bài học → **📦 Xuất gói** (bản đang sửa, lưu hay chưa), hoặc
  `cd mcp-server && uv run python lesson_package.py build <id>`; `verify <zip> --validate` kiểm tra một gói.
- **Trong gói:** `manifest.json` (id, tên, danh sách file + sha256, ghi công, giấy phép), `CREDITS.md`, `story.json` và
  mọi file giọng / hình bài dùng. Ghi công: tác giả + giấy phép (ô **Ghi công** của Studio → `story.author` /
  `story.license`), `VOICEVOX:<nhân vật>` cho từng giọng, hình, phần app tự vẽ / tự phát.
- **Mở:** trang chủ → **📦 Mở gói bài** (chọn hoặc thả file), hoặc `?package=<url>`: chơi ngay, không cần server; dòng
  ghi công hiện dưới khung chơi. **MP4:** `exporter --package` (ghi công vào metadata + `.credits.txt`).

- **MCP Server & Tests:** `cd mcp-server && PYTHONPATH=. uv run pytest -v` (1 tool `jlpt_clean_exam_image` + 37 tool VOICEVOX / lip sync / Mini-PixelLab / Mascot / QA).
- **Dung lượng media (N5–N1):**
  - **Ngân sách trong CI:** `python3 mcp-server/media_budget.py --site web/dist --repo` chạy sau khi ghép site, in bảng (bài nặng nhất, file nặng nhất, MB theo loại file, WAV nên đổi MP3) vào job summary và **làm hỏng build** khi vượt `failMB` trong `media-budget.json`: cả site 950 MB (GitHub Pages tối đa 1 GB), một bài 40 MB, một file trên site 45 MB, một file trong git 45 MB (git từ chối > 100 MB). `--since origin/main` liệt kê những gì nhánh đang thêm.
  - **Hiện tại** (12/2026): site ≈ 220 MB, trong đó MP3 ≈ 200 MB — 13 bộ 聴解 chiếm ~150 MB (10–14 MB/bộ); repo: thư mục làm việc ≈ 470 MB, lịch sử `.git` ≈ 420 MB. Còn chỗ cho khoảng 50–60 bộ 聴解 nữa trước ngưỡng cảnh báo 700 MB.
  - **CDN cho media nặng:** `VITE_MEDIA_BASE_URL` lúc build chuyển `stories/*/*.mp3|png|webp|mp4` sang CDN/R2 (`web/src/utils/assetUrl.ts`); JSON và code vẫn ở Pages.
  - **Git LFS:** chỉ nên dùng cho nguồn không lên site (`art-src/` ảnh raw & clip, `labs/mascot-motion/videos/`). Lưu ý: workflow build cần `actions/checkout` với `lfs: true`, và mỗi lần CI tải LFS tính vào hạn mức băng thông LFS hằng tháng của GitHub — vì vậy media **phát trên site** để ngoài LFS (hoặc lên CDN). Chuyển sang LFS / viết lại lịch sử để giảm `.git` (git filter-repo + force push) là quyết định của chủ repo, chưa làm.
  - Giọng nói VOICEVOX tự nén mono `48 kbps` (`VOICEVOX_MP3_BITRATE`); WAV của labs đổi sang MP3 khi lên site (`web_audio.sh`).

---

## 📄 Giấy phép
Mã nguồn: MIT (`LICENSE`). Media và nội dung bài có nguồn, ghi công và quyền phân phối riêng theo từng nhóm — giọng
VOICEVOX (điều khoản từng nhân vật), hình pixel làm bằng AI, bài chuyển thể và âm thanh từ đề JLPT (không thuộc MIT) —
xem `CREDITS.md`.
