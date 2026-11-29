# Mẫu kế hoạch tranh cho một truyện mới (style v2)

Chép thành `art-src/<truyện>/PROMPTS.md`, điền phần `{...}`. Quy tắc vẽ và prompt đầy đủ: [`STYLE-v2.md`](./STYLE-v2.md).
Trước khi bắt đầu: `git fetch origin && git log --oneline HEAD..origin/main` (AGENTS.md #9).

## 0. Ngân sách (ước cho truyện ~10 cảnh, 3–4 nhân vật)

| Đợt | Nội dung | Ảnh | Clip | Ghi chú |
| :-- | :-- | --: | --: | :-- |
| 1 | thẻ nhân vật MỚI · sheet biểu cảm · ảnh nền | ~8 | 0 | nhân vật đã có ở truyện trước: chép `ref_*` + `raw_sheet_*`, không vẽ lại |
| 2 | tư thế tĩnh cần chi tiết (cầm đồ vật, cận tay) | ~4–6 | 0 | mỗi tư thế 1 ảnh gốc + 0–2 bản sửa |
| 3 | tư thế có chuyển động (cúi chào, quỳ, bò, vẫy) | 0 | 3–6 | **mỗi clip MỘT nhân vật**, 2–3 động tác nối nhau |
| 4 | đồ vật, ảnh sửa còn thiếu | ~3–5 | 0 | |
| | **Tổng** | **~15–19** | **3–6** | so với ~40 ảnh khi mọi tư thế đều là ảnh |

Hạn mức (ghi nhận 29/11/2026, kiểm tra lại trong app):
- App Gemini (gói Pro): hạn mức tính theo tài nguyên, hồi sau mỗi 5 giờ, có trần theo tuần; video tốn nhiều nhất.
  Một buổi thử tạo được ~3 clip, ước 5–6 clip/ngày (chưa kiểm chứng). Mỗi clip ~10 s, 1280×720, có tiếng và
  dấu ✦ (không ảnh hưởng).
- Flow (labs.google/flow): credit riêng; Veo Lite rẻ nhất, thử trước vì sprite cuối chỉ ~104 px.
- ChatGPT: dùng cho ảnh (thẻ nhân vật, sheet biểu cảm, ảnh nền, bản sửa).
- `agy` (Antigravity CLI): hết hạn mức ảnh sau 1 ảnh — không dùng cho cả lô.

Chia ngày: ngày 1 = đợt 1 (+ xử lý, kiểm tra bố cục ảnh nền); ngày 2 = đợt 2 + 3; ngày 3 = đợt 4 + sửa lỗi.

## 1. Nhân vật

| Nhân vật | Thẻ tham chiếu | Sheet biểu cảm (hướng) | Màu da để đo đầu (`head`) |
| :-- | :-- | :-- | :-- |
| {nv1} | `ref_{nv1}.png` (mới / chép từ {truyện cũ}) | `raw_sheet_{nv1}.png` ({right/left}) | `#rrggbb` |

Khối `{STYLE}`, `{CHARACTER ...}`, prompt thẻ nhân vật và sheet biểu cảm: STYLE-v2 §1–3.

## 2. Ảnh nền (vẽ tay, STYLE-v2 §5b)

| File | Phác thảo bố cục | Chỗ cần trống (người đứng, tương tác) |
| :-- | :-- | :-- |
| `raw_bg_{cảnh}.png` | `layout_{cảnh}.png` | {x, y trên lưới 320×200} |

## 3. Tư thế — chọn ảnh hay clip

| Tư thế | Cảnh / động từ | Nguồn | Ghi chú |
| :-- | :-- | :-- | :-- |
| `{nv}_{tư thế}` | {cảnh} · {động từ} | ảnh (+ `_b`) / clip `{clipN}` @ {giây} | {cầm gì, hướng nào} |

- **Ảnh:** prompt STYLE-v2 §4 (giữ đúng tỉ lệ ảnh tham chiếu). Không cần tự đo: art.json `"ref"`, `"head"`,
  `"prescale": "auto"` đo và thu nhỏ tư thế bị vẽ to.
- **Clip:** STYLE-v2 §4b. Ảnh đầu vào dựng bằng tool `pixellab_stage_clip_input` (ghép sẵn đạo cụ vào tay),
  prompt mẫu ở `art-src/omusubi-kororin/clips/*_prompt.txt` (giữ nhân vật, LOCKED camera, nền xanh, chân trên
  đường mặt đất, mốc thời gian từng giây). Khung lấy ra ghi thẳng vào art.json:
  `"{tư thế}": {"clip": "clips/{clipN}.mp4", "t": [{giây gốc}, {giây bản sửa}]}`.

## 4. Đồ vật

| File | Kích thước sprite | `max_colors` |
| :-- | :-- | --: |
| `raw_item_{vật}.png` | [{w}, {h}] | 3–6 cho vật rất nhỏ |

## 5. Sau mỗi đợt

1. `pixellab_apply_art_manifest` (hoặc `cd mcp-server && uv run python art_manifest.py ../art-src/<truyện>/art.json`).
2. Xem `art-src/<truyện>/qa/<nv>_poses_lineup.png`: mọi tư thế trên một đường mặt đất, cỡ đầu ghi trên nhãn
   (đỏ = lệch >10%).
3. Phóng to mặt 3× (AGENTS.md #8), rồi `story_validate_catalog`, test, build, E2E.
