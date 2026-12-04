# Ý tưởng: MCP cho タヌ Studio (để AI tự soạn bài, tự làm video)

> **Trạng thái: ý tưởng, CHƯA làm.** Chủ dự án quyết định hoàn thiện Studio trước; khi Studio ổn định thì làm theo
> ghi chú này. Hướng dẫn dùng Studio bằng tay: [`HUONG_DAN_STUDIO.md`](HUONG_DAN_STUDIO.md).

## Mục đích

Một AI (Claude Code, agent khác) làm được bằng lệnh những gì người soạn bài làm bằng chuột trong tab **Bài học**:
mở bài, thêm câu thoại, đặt nhân vật, thêm trò chơi, kiểm tra, tạo giọng, xem thử bằng ảnh, đóng gói và xuất MP4.
Người dùng nói "làm bài chào hỏi 3 cảnh với タヌ và ピヨ, xuất video" → AI làm hết, người dùng mở Studio xem và sửa tay.

## Đã có (không phải làm lại)

- MCP server `mcp-server/server.py` (38 công cụ):
  - `mascot_export_motion` / `mascot_import_motion` (thẻ động tác), `mascot_upsert_motion`, `mascot_register_guest`,
    `mascot_validate_data`, `mascot_export_to_story`;
  - `story_validate_content` / `story_validate_catalog`;
  - `voicevox_*` (giọng), `pixellab_*` (hình pixel), `audio_mouth_timeline` (khẩu hình).
- `mcp-server/lesson_package.py build|verify` (gói `.lesson.zip`).
- `exporter/` (MP4 từ bài hoặc từ gói: `--package`).
- `labs/mascot-motion/studio_server.py`: các API Studio dùng: đọc / lưu bài có `baseVersion` (409 khi bài đã bị sửa
  ở chỗ khác), `/api/validate`, `/api/story/voice`, `/api/story/package`.

**Còn thiếu:** một lớp thao tác trên `story.json` *ở mức ý nghĩa* (thêm câu, đặt người, trò chơi…) với đúng quy tắc
của các nút trong Studio, xem kết quả bằng ảnh, và xuất video bằng một lệnh.

## Công cụ đề xuất

| Công cụ | Làm gì | Giống nút nào trong Studio |
|---|---|---|
| `lesson_list` / `lesson_get` | danh sách bài; một bài: story.json, `version`, bài có sinh từ script không | cột Bài học |
| `lesson_create` | bài mới từ mẫu (id, tên Nhật, tên Việt) | + Bài mới |
| `lesson_edit` | một loạt thao tác, rồi trả về chỗ khác (diff) + kiểm tra nhanh | thẻ Soạn cảnh, Câu thoại, Trò chơi |
| `lesson_check` | kiểm tra nhanh + `content_validator` | Kiểm tra |
| `lesson_voice` | tạo giọng VOICEVOX cho các câu mới / đã đổi chữ | 🔊 Giọng câu đã đổi |
| `lesson_preview` | ảnh PNG của cảnh ở các thời điểm (để AI tự nhìn) | ▶ Xem thử cảnh này |
| `lesson_package` | gói `.lesson.zip` (kèm ghi công, giấy phép) | 📦 Xuất gói |
| `lesson_export_mp4` | MP4 + ảnh các khung chính + độ lệch giọng (ms) | (exporter) |
| `character_export_card` / `character_import_card` | thẻ nhân vật khách cho AI khác sửa | tab Nhân vật |

Các thao tác của `lesson_edit`:

- `add_line`, `set_text`, `set_reading` (furigana / cách đọc), `add_cue` (động tác theo câu);
- `move_person` (x, y trên sân khấu 320×200), `add_drag_game`, `add_tap_game`;
- `insert_staged_scene` (cảnh dựng ở tab Cảnh), `put_scene` (cả JSON một cảnh).

## Thiết kế

1. **Dùng chung logic với Studio, không viết lại.** Các thao tác đã nằm trong `lesson.js` (`MM.Lesson.addLine`,
   `setLineText`, `addDragGame`, `quickCheck`, `dragClashes`…). `labs/mascot-motion/tests/studio.test.mjs` đã chạy
   file này trong Node. Máy chủ MCP gọi một tiến trình Node nhỏ chạy `lesson.js`, nên lệnh và nút bấm cho cùng kết quả.
2. **Lưu theo cùng đường với Studio:** `PUT /api/story` với `baseVersion`.
   - Nếu bài vừa được sửa ở tab khác hoặc bằng tay, server trả 409 và AI phải đọc lại, không ghi đè.
   - Bài sinh từ `art-src/<id>/build_story.py` theo luật 14 của `AGENTS.md`: chép thay đổi vào script, không sửa
     story.json rồi để lệch.
3. **AI phải tự nhìn kết quả.**
   - `lesson_preview` mở app với `?preview=studio` bằng Playwright (như `exporter/tests/studio.e2e.mjs`) rồi chụp PNG.
   - `lesson_export_mp4` trả cả ảnh khung chính, để AI kiểm tra nhân vật, trang phục và vùng chơi trước khi báo xong.
4. **An toàn.**
   - Chỉ ghi trong `web/public/stories/<id>/`.
   - Mọi lần ghi trả về diff.
   - Không xuất gói khi validator còn lỗi, trừ khi gọi với `force`.
   - Mỗi câu thoại có `speakerId` nằm trong `voicevox_characters.json`, để ghi công đúng.

## Thứ tự làm (khi bắt đầu)

1. Chỉ đọc: `lesson_list`, `lesson_get`, `lesson_check`, `lesson_preview`.
2. Sửa: `lesson_create`, `lesson_edit` (dùng `lesson.js`), lưu có `baseVersion`.
3. Xuất: `lesson_voice`, `lesson_package`, `lesson_export_mp4`.
4. Thẻ nhân vật: `character_export_card`, `character_import_card`.

Test mỗi bước theo kiểu `exporter/tests/authoring.e2e.mjs`: AI làm một bài mới bằng lệnh, rồi một trình duyệt sạch
chơi bài đó đến hết và xuất MP4.

## Khi nào bắt đầu

Khi Studio đã ổn định:

- định dạng `story.json` và các thao tác của tab Bài học không còn đổi;
- các lỗi đang biết đã sửa;
- người soạn bài đã làm vài bài thật bằng tay.

Làm MCP trước lúc đó thì mỗi lần Studio đổi lại phải sửa cả hai nơi.
