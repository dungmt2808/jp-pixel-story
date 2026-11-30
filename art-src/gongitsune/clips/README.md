# ごんぎつね — clip đợt 3 (Veo, app Gemini, 10 s, 1280×720)

| Clip | Tư thế lấy ra (giây) | Ghi chú |
| :-- | :-- | :-- |
| `clip1_gon_run.mp4` | `stand` 0,0 · `walk` 2,05–2,45 (vòng) · `run` 4,58–5,08 (vòng) | camera phóng to 1,6× từ 1,5 s, bù theo đầu |
| `clip2_gon_sneak.mp4` | `sneak` 1,9–2,65 (vòng) · `dig` 4,5–5,25 (vòng) · `pick` 6,75 | 7,5 s trở đi phóng to thêm, bỏ |
| `clip3_hyoju.mp4` | `walk` 1,63–2,63 (vòng, chu kỳ 1,32 s) · `kneel` 8,5 | 4,5–7,25 s mặt có vệt xám "sốc" kiểu manga, bỏ |
| `clip4_kasuke.mp4` | `walk` 1,54–2,56 (vòng, chu kỳ 1,36 s) | đầu vào là tư thế đang bước → tỉ lệ theo cỡ đầu |

Cỡ đầu mọi tư thế so với ảnh tham chiếu: 0,98–1,01. Lỗi đã sửa trong lúc làm:
- `colour_lock` (median cut 40 màu) làm mất má hồng → giữ lại mọi màu phẳng ≥ 0,05% của ảnh mẫu.
- Nền xanh bị kẹp kín (giữa hai chân, quai đèn lồng) bị despill thành mảng đen trong ảnh đầu vào → `key_figures`
  xóa các lỗ có màu nền.

Đầu vào `*_input.png` dựng bằng `pixel_video_poses.stage` (chân trên y=640); `prop_gun_prompt.txt` cho
`../raw_prop_gun.png` (khẩu súng rơi ở cảnh cuối, khói bốc từ nòng).
