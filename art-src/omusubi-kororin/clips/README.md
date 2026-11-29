# おむすびころりん — thử nghiệm tư thế từ video (Veo)

Truyện trên `main` dùng ảnh AI + `prescale` trong `art.json` để sửa lệch cỡ. Thư mục này lưu thử nghiệm
song song (29/11/2026): làm các tư thế ngồi xổm / quỳ / bò bằng **video image-to-video** thay vì ảnh, đọc
bằng `mcp-server/pixel_video_poses.py`. Chưa nối vào `art.json`; dùng cho truyện sau.

## Đo lệch cỡ của ảnh AI (`head_size`: căn bậc hai diện tích da mặt, không đổi khi đầu nghiêng)

| Tư thế AI | Đầu so với ảnh tham chiếu | `prescale` trên main (đặt tay) |
| :-- | :-- | :-- |
| ông lão `listen` | 1,39× (→ 0,72) | 0,78 |
| ông lão `toss` | 1,25× (→ 0,80) | 0,82 |
| ông lão `wave` / `lunch` / `bow` | 0,98 / 1,06 / 1,09 | — / 0,94 / 0,91 |
| ông hàng xóm (mọi tư thế) | 1,14–1,30× | `pixel_pitch` 15 |

`rescale_to_head` làm việc này tự động cho một ảnh AI.

## 3 clip (app Gemini, Veo, 10 s, 1280×720; có tiếng và dấu ✦ — không ảnh hưởng)

| Clip | Đính kèm / prompt | Khung lấy (giây) | Camera tự phóng to |
| :-- | :-- | :-- | :-- |
| `clip1_drop.mp4` · ông lão + ông hàng xóm | `clip1_drop_input.png` / `_prompt.txt` | ông lão `toss` 2,5 / `toss_b` 4,0 | 1,00 |
| `clip2_listen.mp4` | `clip2_listen_input.png` / `_prompt.txt` | `listen` 4,0 / `listen_b` 6,5 | **1,26** |
| `clip3_tonari.mp4` | `clip3_tonari_input.png` / `_prompt.txt` | `scheme` 2,0 · `meow` 4,5 · `crawl` 6,5 / 7,5 | 1,02–1,10 |

Bài học:
- **Veo phóng to camera khi nhân vật quỳ / bò** dù prompt khóa camera → `from_clip` đo `head_size` ở khung
  gốc của mỗi tư thế, so với khung đứng, bù khi lệch > 3%.
- Clip 2 nhân vật: ông lão diễn đúng, ông hàng xóm **quay mặt thẳng ra camera** và không ngồi xổm → không
  dùng được. Hai nhân vật trong một clip tiết kiệm lượt tạo nhưng dễ có một người "lạc đề".
- Model có thể vẽ thêm vệt rung / mồ hôi quanh người (clip 3, giây 3,25–4,25): chọn khung khác.
- Khung video nhiễu nén → `colour_lock` theo màu ảnh tham chiếu (mode filter làm mất mắt, miệng).
- Hạn mức: app Gemini (gói Pro) tạo được ~3 clip trong buổi thử, ước 5–6 clip/ngày (chưa kiểm chứng);
  Flow có credit riêng.

## Lệnh (trong `mcp-server/`, A = `../art-src/omusubi-kororin`)

```bash
uv run python pixel_video_poses.py sheet $A/clips/clip2_listen.mp4 /tmp/sheet.png --every 0.5
uv run python pixel_video_poses.py clip $A/clips/clip1_drop.mp4 /tmp/out --cast "ojiisan=1219,$A/ref_ojiisan.png,#facda6" --cast "tonari=1219,,#facea2" --pick ojiisan:toss=2.5,4.0
uv run python pixel_video_poses.py clip $A/clips/clip2_listen.mp4 /tmp/out --cast "ojiisan=1219,$A/ref_ojiisan.png,#facda6" --pick ojiisan:listen=4.0,6.5
uv run python pixel_video_poses.py clip $A/clips/clip3_tonari.mp4 /tmp/out --cast "tonari=1219,$A/ref_tonari.png,#facea2" --pick tonari:scheme=2.0 --pick tonari:meow=4.5 --pick tonari:crawl=6.5,7.5
```
1219 px = chiều cao đứng của ông lão trong `ref_ojiisan.png`; `#facda6` / `#facea2` = màu da mặt / đầu hói
(dùng để đo cỡ đầu). Ảnh đầu vào `*_input.png` dựng bằng `pixel_video_poses.stage` (nhân vật từ ảnh tham
chiếu, chân trên đường mặt đất y=640, cơm nắm ghép vào tay). Ra file `raw_vid_<nhân vật>_<tư thế>.png` ở
đúng tỉ lệ ảnh tham chiếu, dùng được thẳng trong `kind: "poses"`.
