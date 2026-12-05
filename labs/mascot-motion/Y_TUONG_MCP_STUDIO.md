# MCP cho タヌ Studio (để AI tự soạn bài, tự làm video)

> **Trạng thái: đã làm** (tháng 12/2026). Cách dùng: [`HUONG_DAN_STUDIO.md`](HUONG_DAN_STUDIO.md) §9.3–9.4.
> File này giữ lại mục đích và thiết kế, cùng chỗ đặt từng phần trong code.

## Mục đích

Một AI (Claude Code, agent khác) làm được bằng lệnh những gì người soạn bài làm bằng chuột trong tab **Bài học**:
mở bài, thêm câu thoại, đặt nhân vật, thêm trò chơi, kiểm tra, tạo giọng, xem thử bằng ảnh, đóng gói và xuất MP4.
Người dùng nói "làm bài chào hỏi 3 cảnh với タヌ và ピヨ, xuất video" → AI làm hết, người dùng mở Studio xem và sửa tay.

## Đã làm

12 công cụ mới trong `mcp-server/server.py` (từ 38 lên 50), viết ở `mcp-server/lesson_tools.py`:

| Công cụ | Làm gì | Chạy bằng |
|---|---|---|
| `lesson_list` / `lesson_get` | danh sách bài + những gì bài dùng được; một bài tóm tắt theo cảnh + `version` | `studio_server.list_lessons`, `lesson_cli.mjs info` |
| `lesson_create` | bài mới từ mẫu (+ Bài mới) | `MM.Lesson.newStory` + `studio_server.create_lesson` |
| `lesson_edit` | 24 thao tác (+ tên gọi khác), tất cả hoặc không, trả chỗ đổi + kiểm tra nhanh, lưu theo `base_version` | `lesson_cli.mjs edit` (lesson.js) + `studio_server.save_lesson` |
| `lesson_check` | kiểm tra nhanh + `content_validator` | `MM.Lesson.quickCheck` + `studio_server.validate_lesson` |
| `lesson_voice` | giọng cho câu chưa có / đã đổi chữ; câu VOICEVOX đọc khác furigana (`readings`) | `studio_server.voice_lines` (như nút 🔊) + `mcp-server/reading_check.py` |
| `lesson_preview` | ảnh PNG của một cảnh ở các giây chọn trước, có thể kèm lưới 320×200 + dấu toạ độ | `exporter/lesson_frames.mjs` (đồng hồ ảo, từ gói bài) |
| `lesson_package` | `.lesson.zip` | `studio_server.package_lesson` |
| `lesson_export_mp4` / `lesson_export_status` | MP4 + ảnh từng cảnh / từng câu + thời điểm từng câu, chạy nền (một lần gọi MCP chỉ chờ được khoảng 1 phút) | `exporter/export_video.mjs --package` |
| `character_export_card` / `character_import_card` | thẻ nhân vật khách `tanu-character/1` | `labs/mascot-motion/character_card.mjs` (`MM.CharacterCard`) |

Dùng chung với Studio, không viết lại:
- `lesson.js` thêm `SET_FEET`, `SET_KNOBS` (núm chỉnh của từng bối cảnh: khoảng + nghĩa), `feetOf`, `setBackdrop`,
  `addPerson`. Nút đổi bối cảnh, thanh trượt núm và "+ nhân vật" của Studio dùng đúng các hàm và bảng này.
- `motioncard.js` thêm `MM.CharacterCard`. Prompt ✨ nhân vật và ô dán JSON của Studio dùng nó.
- `mascot_schema.py` đọc `MOTIONS_JSON` / `CHARACTERS_JSON` như các lệnh Node, nên khi làm trên bản sao dữ liệu thì
  validator cũng nhìn đúng bản sao đó.

## Chạy thử thật (VOICEVOX 0.26, bài `aisatsu-ichinichi`)

Một bài 7 cảnh làm hoàn toàn bằng lệnh MCP với VOICEVOX thật lộ ra 10 lỗi, đã sửa:
- tên bài có kanji bị `[Missing Furigana]` → `lesson_create` nhận `{一日|いちにち}…`, từ chối kanji trần ngay lúc tạo;
- `lesson_preview` hỏng khi máy chưa cài Chromium của Playwright → `exporter/lib/browser.mjs` tìm trình duyệt có sẵn;
- không biết núm `tod` 0.45 là trưa hay chiều → `lesson_list` trả khoảng + nghĩa từng núm, `set_backdrop` từ chối giá
  trị sai;
- đoán toạ độ thẻ kéo / điểm chạm → `lesson_preview(grid=True)`;
- thẻ chữ kéo xong thì mất chữ → thẻ chữ giữ chữ ở chỗ đã thả (`StageOverlays.tsx`);
- dời một thẻ phải xoá cả trò (mất giọng) → `set_game`, `set_game_item`, `add_game_item`; `add_*_game` lần hai cần
  `replace: true`;
- `lesson_export_mp4` quá 1 phút thì client MCP bỏ cuộc → chạy nền + `lesson_export_status`;
- VOICEVOX đọc khác furigana (日本 → ニッポン) mà không ai biết → `readings`;
- lỗi của `lesson_create` ra cả stack trace → một dòng lỗi;
- thông báo "chưa có giọng" chỉ nói tới nút Studio → nói cả `lesson_voice`.

## Thiết kế (giữ nguyên khi sửa)

1. **Một nguồn logic:** lệnh MCP và nút Studio chạy cùng `lesson.js`; thêm thao tác mới thì viết trong `lesson.js`
   trước, rồi gọi từ `studio.js` và `lesson_cli.mjs`.
2. **Lưu theo đường của Studio:** `save_lesson` có `base_version`; bài đổi ở chỗ khác → `conflict`, không ghi đè.
   Bài sinh từ `art-src/<id>/build_story.py` theo luật 14 của `AGENTS.md`: sửa script.
3. **AI phải tự nhìn kết quả:** `lesson_preview` và `lesson_export_mp4` trả ảnh, phát từ gói bài nên động tác và
   nhân vật khách đang có trong Studio đi theo.
4. **An toàn:**
   - chỉ ghi trong `web/public/stories/<id>/`; gói, ảnh và video ghi vào `exporter/out/`;
   - mọi lần ghi trả về chỗ đổi (đường dẫn JSON, giá trị trước / sau);
   - không đóng gói hay xuất video khi validator còn lỗi, trừ `force`;
   - ghi công `VOICEVOX:<nhân vật>` do validator và gói kiểm tra như trước.

## Kiểm thử

- `cd mcp-server && PYTHONPATH=. uv run pytest tests/test_lesson_tools.py`: thư mục bài tạm, bản sao dữ liệu Studio,
  VOICEVOX giả.
- `cd labs/mascot-motion && node tests/studio.test.mjs`: `SET_FEET` khớp mặt đất của từng bối cảnh, `lesson_cli`,
  `MM.CharacterCard`.
- `cd exporter && npm run test:mcp` (CI): `server.py` qua stdio, chỉ dùng `tools/call`. Thẻ nhân vật → bài mới → sửa
  (ếch khách mời, câu, động tác, trò kéo thẻ, cảnh お月見) → giọng → kiểm tra → ảnh xem thử (có màu xanh của ếch) →
  gói → MP4 trong trình duyệt sạch: đủ 7 câu đúng thứ tự, giọng lệch ≤ 50 ms.

## Còn có thể làm

- Nút "AI soạn cảnh" ngay trong tab Bài học (Gemini), dùng cùng các thao tác này.
- Thao tác cho các phần ít dùng hơn (`tips`, `labels`, `camera`, `emote`) — hiện qua `put_scene` / `set_scene`.
