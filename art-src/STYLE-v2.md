# Style v2 — "Shōwa picture-book" characters (bộ quy tắc + prompt mẫu)

Phong cách mới cho nhân vật: nét manga thiếu nhi kiểu cũ — đầu to, mắt chấm, mũi tròn, viền nâu dày,
màu phẳng. Chọn vì nó **sống sót khi thu nhỏ về pixel**: thử 2 ảnh mẫu (ông/bà, tạo bằng ChatGPT) qua
pipeline hiện có ở 104 px vẫn đọc rõ mắt, miệng cười, má hồng; phong cách tả thực cũ thì mắt chỉ còn
khối 3×2 pixel tối.

> Lấy cảm hứng từ **phong cách manga thiếu nhi thời Shōwa nói chung**. Không đưa tên tác phẩm / nhân vật
> có thật vào prompt, không vẽ lại thiết kế của bất kỳ series nào — series cần bản sắc riêng.

## 1. Quy tắc phong cách (dán vào MỌI prompt)

```text
STYLE: clean 2D children's-manga character art in the spirit of classic Japanese Showa-era picture books.
Big round head about one third of the total body height (2.8-3 heads tall). Eyes are simple solid black
oval dots, no irises, no eye whites, no lashes. Small round button nose, a single curved line for the mouth,
round pink blush circles on the cheeks. Thick, even, dark brown outline (#3a2418) around every shape,
same line weight everywhere. Flat solid colours with at most one flat shadow tone per area: no gradients,
no texture, no hatching, no paper grain. Keep interior lines to a minimum: at most 2-3 wrinkle lines on
the face, at most 3 lines for the hair, clothing folds only where essential, patches drawn as large flat
shapes without stitch marks. Warm, gentle, readable silhouettes.
BACKGROUND: one flat solid pure chroma green (#00FF00) background, no floor, no shadow, no gradient,
nothing else in the picture except what is described.
NO text, NO signature, NO watermark, NO frame, NO speech bubble.
```

Vì sao từng điều (đừng bỏ):
| Quy tắc | Lý do (đo trên pipeline) |
| :--- | :--- |
| đầu ≈ 1/3 chiều cao | ở 104 px đầu ≈ 32 px → mắt/miệng đủ chỗ; tỉ lệ người thật thì mặt chỉ 22 px |
| mắt chấm đen đặc | còn rõ ở 2×3 pixel; mắt có lòng trắng/tròng thì bị gộp thành khối tối |
| ít nét bên trong | nét tóc, nếp nhăn, đường chần áo mảnh → thành chấm nhiễu khi thu nhỏ 10× |
| màu phẳng | gradient/vân giấy làm bảng màu tốn màu và sinh nhiễu |
| nền xanh `#00FF00` | tóc bạc, tất trắng, khăn trắng sẽ bị cắt mất nếu nền trắng |
| viền đều, dày | pipeline ép viền `#241712`; viền đều → viền pixel liền mạch |

## 2. Thẻ nhân vật (character sheet) — làm TRƯỚC, dùng làm ảnh tham chiếu cho mọi ảnh sau

Mỗi nhân vật một đoạn mô tả cố định (dán y nguyên vào mọi prompt của nhân vật đó). Mẫu:

```text
CHARACTER (ojiisan): a kind old Japanese grandfather. White hair pulled into a small topknot bun on top of
the head, thick white bushy eyebrows, round friendly face with 2 smile wrinkles. Brown quilted hanten jacket
with 3-4 large flat tan patches, dark navy kimono underneath, white sash tied in a bow, white tenugui cloth
with blue dashes tied at the neck, dark navy trousers gathered at the ankle, straw zori sandals.
```
```text
CHARACTER (obaasan): a kind old Japanese grandmother. Grey-white hair combed back into a round bun at the
back, gentle round face with pink blush circles and 2 smile wrinkles. Terracotta-red kimono with a white
inner collar, a long beige apron with a dashed hem line, dark brown lower kimono, white tabi socks and
straw zori sandals.
```

**Prompt A — thẻ nhân vật (1 ảnh, 3 góc nhìn):**
```text
{STYLE}
{CHARACTER}
A character model sheet: the same character three times side by side, full body, standing, arms relaxed:
front view, three-quarter view facing right, side view facing right. Identical size, proportions, colours
and details in all three; feet on the same baseline; even spacing with clear green gaps between them.
```
Lưu thành `art-src/<truyện>/ref_<nhân vật>.png`. Từ đây trở đi **luôn đính kèm ảnh này** và thêm câu:
`Match the attached character reference exactly: same face, proportions, colours, outline and style.`

## 3. Chân dung bán thân 4 biểu cảm (bust sheet — cho cảnh đối thoại)

```text
{STYLE}
{CHARACTER}
Match the attached character reference exactly: same face, proportions, colours, outline and style.
Four bust portraits (head and shoulders, cut at mid-chest) in ONE horizontal row, evenly spaced, all
three-quarter view facing {right|left}. Keep the head position, size, hair, clothes and outline 100%
identical in all four; ONLY the face changes:
1. neutral gentle smile, mouth closed;
2. talking: mouth open (a small rounded opening), eyes and brows exactly as in 1;
3. blink: eyes as two short curved lines, mouth as in 1;
4. happy talking: wider open smile, eyes exactly as in 1.
```
Pipeline: `art.json` `kind: "bust"` như cũ, `frame_regions` khóa mắt (quy tắc #1 AGENTS.md).

## 4. Tư thế chính + bản sửa (key poses — cho diễn xuất)

**Ảnh gốc** (đính kèm thẻ nhân vật):
```text
{STYLE}
{CHARACTER}
Match the attached character reference exactly: same face, proportions, colours, outline and style.
Full body, {view, e.g. three-quarter view facing right}. Pose: {pose, e.g. kneeling in seiza, weaving a
half-finished straw hat on the lap with both hands}. Draw the character at the SAME SCALE as in the
attached reference (the head exactly as big): a sitting, kneeling or crouching figure is simply shorter,
do not enlarge it to fill the picture. Feet (or knees) on the lower part of the image, green margin around.
```
**Bản sửa** (chỉ đính kèm ĐÚNG ảnh gốc vừa tạo):
```text
Edit this image. Keep everything pixel-identical — face, hair, body, clothes, colours, outline, position,
size, background — EXCEPT {the part that moves, e.g. both hands and the straw strands}: {new state, e.g. the
right hand pulls a straw strand outward}. Only that region may change. Same flat style.
```
Mỗi tư thế: 1 ảnh gốc + 0–2 bản sửa. Đặt tên `raw_pose_<nhân vật>_<tư thế>.png`, `..._b.png`.
Pipeline: `kind: "poses"`, một `pixel_pitch` cho mọi tư thế của nhân vật (xem §6).

**Đo cỡ trước khi xử lý.** Dù prompt dặn giữ tỉ lệ, model vẫn hay vẽ tư thế quỳ / ngồi xổm / bò to hơn (đo trên
おむすびころりん: ông lão áp tai 1,39×, ném cơm 1,25×; ông hàng xóm 1,14–1,30×). Đo bằng đầu, không bằng chiều cao:
```bash
cd mcp-server && uv run python pixel_video_poses.py prescale --ref ../art-src/<truyện>/ref_<nv>.png \
    --head "#facda6" ../art-src/<truyện>/raw_pose_<nv>_*.png      # màu da mặt (hoặc đầu hói) lấy từ ảnh tham chiếu
```
Kết quả (cỡ đầu theo diện tích da mặt — không đổi khi đầu nghiêng, bề ngang thì có) chép thẳng vào art.json
`"prescale": {"<tư thế>": 0.78}` cho ảnh gốc của mỗi tư thế; hệ số trong khoảng 0,95–1,05 thì bỏ qua.
Gọn hơn: khai báo trong art.json `"ref": "ref_<nv>.png", "head": "#facda6", "prescale": "auto"` — manifest tự
đo, tự thu nhỏ, ghi `headScale` vào `meta.json` (validator cảnh báo `[Pose Size]` khi lệch >10%) và vẽ
`art-src/<truyện>/qa/<key>_lineup.png` (mọi tư thế trên một đường mặt đất) để duyệt.

## 4b. Tư thế từ video (Veo) — khi cần diễn có chuyển động

Một clip image-to-video 8–10 s từ ảnh tham chiếu cho nhiều tư thế **cùng tỉ lệ** và cả các khung chuyển tiếp
(cúi chào 7 khung), tốn 1 lượt video thay vì nhiều ảnh. Thử trên おむすびころりん: `art-src/omusubi-kororin/clips/`.
- Ảnh đầu vào: `pixel_video_poses.stage` (nhân vật từ ảnh tham chiếu, đứng trên đường mặt đất, nền `#00FF00`,
  ghép sẵn đạo cụ vào tay — model không tự "nhặt" được đồ không có trong khung đầu).
- Prompt (xem `clips/*_prompt.txt`): giữ nguyên nhân vật, LOCKED camera, nền xanh đồng nhất, chân trên đường mặt
  đất, **mốc thời gian từng giây**; diễn lần lượt từng động tác.
- **Veo vẫn tự phóng to camera khi nhân vật quỳ / bò** (1,26× ở clip áp tai) → khung lấy ra phải được bù tỉ lệ
  theo cỡ đầu. Cách gọn nhất: ghi thẳng vào art.json `"listen": {"clip": "clips/clip2_listen.mp4", "t": [4.0, 6.5]}`
  (clip nhiều nhân vật: thêm `"figures": 2, "slot": 0`, tính từ trái) cùng `"ref"` + `"head"` của nhân vật —
  manifest đọc khung, bù phóng to, khóa màu và xử lý như ảnh. Xem khung để chọn giây: tool `pixellab_clip_sheet`.
- **Mỗi clip một nhân vật** là chắc nhất. Clip 2 nhân vật tiết kiệm lượt nhưng một người dễ "lạc đề" (ông hàng
  xóm quay mặt thẳng ra camera, không ngồi xổm); hai người không được chạm nhau (chạm thì không tách được).
- Model hay vẽ thêm vệt rung / giọt mồ hôi quanh người → chọn khung khác (`pixel_video_poses.py sheet` để xem).
- Khung video nhiễu nén: `colour_lock` theo màu ảnh tham chiếu (có sẵn trong `from_clip`); vải vẫn hơi lấm tấm
  hơn ảnh vẽ → dùng video cho động tác, ảnh cho tư thế cần chi tiết (cầm đồ vật, cận cảnh).
- Tiếng và dấu ✦ của clip không ảnh hưởng (chỉ lấy khung hình, chỉ giữ hình lớn nhất).
- **Vòng bước đi / chạy từ clip** (ごんぎつね): chọn khung của MỘT chu kỳ (đo độ rộng bàn chân theo thời gian,
  hai lần dang rộng nhất của cùng một chân), rồi `"walk": {"clip": ..., "t": [4 khung], "cycle": true,
  "fps": 6-10, "stride": 0,6 × chiều cao}`: tư thế phát cả vòng dưới tên của nó, `stridePx` giữ chân không trượt.
  Veo hay để camera chạy theo nhân vật, nên đo `stride` theo chiều cao, đừng đo theo quãng đi trong clip.
- Clip có thể bắt đầu từ một **tư thế** thay vì ảnh tham chiếu (Kasuke cầm đèn lồng, đang bước): có `head` thì
  manifest tự lấy tỉ lệ theo cỡ đầu khi chiều cao khung đầu lệch > 5%.
- Veo phóng to cả khi con vật chỉ chạy (Gon: 1,6× từ giây 1,5) → luôn có `head` (với cáo: màu lông cam của đầu).
- Khung đầu của clip (t=0) chính là ảnh đầu vào: dùng làm tư thế đứng (khung 0,5 s có thể đang chớp mắt).

## 5. Đi bộ, đồ vật, cảnh cận

- **Đi bộ** (8 khung, quay phải): `Eight full-body frames in ONE row, side view facing right, all the same
  size on one baseline: frames 1-6 a gentle walking cycle, frame 7 standing still, frame 8 standing still with
  eyes closed (blink).` → `kind: "walk"`, **cùng `pixel_pitch` với tư thế** để không lệch tỉ lệ.
- **Đồ vật**: `{STYLE}` + `A single {object}, three-quarter view, centred, fills 70% of the image.`
- **Cảnh cận tay/đồ vật** (insert shot): `{STYLE}` (bỏ dòng BACKGROUND) + `A close-up of {hands/object}
  filling the frame, simple flat background in {colour}, 16:10 landscape.`

## 5b. Ảnh nền — vẽ tay, KHÔNG phẳng như nhân vật

Quy tắc phẳng / viền đều / ít chi tiết ở §1 chỉ dành cho **nhân vật** (thu nhỏ ~11 lần). Ảnh nền chỉ thu
~5 lần (≈1600 → 320 px) và cần chiều sâu: anime và sách tranh thời Shōwa luôn là nhân vật phẳng viền đậm
đặt trên **nền vẽ tay bằng màu bột**. Đã thử (おむすびころりん): nền "flat + outline + chép đúng ảnh bố cục"
ra kiểu clip-art hình khối (núi tam giác, dốc kẻ thước); nền vẽ tay dưới đây thu về 320×200 vẫn đẹp.
```text
STYLE: a hand-painted background for a 1970s-80s Japanese TV anime of old folk tales, painted with poster
colours (gouache) on paper. Soft visible brush strokes and gentle colour gradients (sky, distance, shade),
warm nostalgic colours. Natural, irregular, hand-drawn shapes: nothing ruler-straight, no perfect triangles
or circles, wobbly organic edges. Thin dark-brown pencil lines only where they help, never a thick even
outline around everything. Rich but calm natural detail: grass tufts, small wildflowers, pebbles, bark and
wood grain, clusters of leaves, soft cast shadows; distant things lighter and bluer (aerial perspective).
Gentle and cosy, like a page of an old picture book. Landscape 16:10. NO people, NO animals, NO text, NO frame.
NOT vector art, NOT clip art, NOT flat geometric shapes, NOT a mobile-game icon style.
```
Bố cục: vẽ một bản nháp theo ảnh bố cục (toạ độ của kịch bản), rồi **"Repaint the attached picture in this
style. Keep its composition... but redraw every shape freely by hand"** — giữ chỗ cho tương tác mà không chép
hình khối. Đồ vật mà nhân vật sẽ dùng (cối giã của chuột) nên KHÔNG vẽ vào nền, hoặc cắt ra bằng art.json
`objects` cho cảnh cần.

## 6. Thông số pipeline cho style v2

| Thông số | Giá trị | Ghi chú |
| :--- | :--- | :--- |
| chiều cao nhân vật trong cảnh | **104 px** (đứng) | 140 px đẹp hơn nhưng chiếm nhiều khung 320×200 |
| `pixel_pitch` | chiều cao người trong ảnh gốc ÷ 104 | tính 1 lần cho mỗi nhân vật, dùng cho mọi tư thế + đi bộ |
| `keep_lines` | 0.3 | giữ chấm mắt + nét miệng; nét nhỏ khác ít nên không nhiễu |
| `max_colors` sheet | 24 | phong cách phẳng cần ít màu |
| bảng màu | `palette_build` lại sau khi có tranh v2 | bảng của tranh cũ làm tạp dề ngả hồng, quần ngả xám |
| `palette_build.keep` | màu má hồng (`#fbaa8c`) | má hồng ít điểm ảnh nên dễ bị gộp sang màu be |
| chân dung | `max_colors` 32 + `frame_regions` đặt tay | khung nói chỉ đổi miệng, khung chớp chỉ đổi mắt |
| `prescale` mỗi tư thế | `pixel_video_poses.py prescale` (cỡ đầu chuẩn ÷ cỡ đầu ảnh) | ảnh model vẽ tư thế quỳ / ngồi to hơn tư thế đứng (§4) |

## 7. Checklist trước khi gửi ảnh

1. Nền xanh lá thuần, không bóng đổ dưới chân.
2. Cùng một nhân vật: so với thẻ nhân vật — búi tóc, khăn, miếng vá, màu áo.
3. Mắt là chấm đen; mặt ≤ 3 nếp nhăn; tóc ≤ 3 nét.
4. Bản sửa: đặt cạnh ảnh gốc, chỉ vùng được phép là khác.
5. Bust sheet: 4 khung cùng vị trí đầu.
