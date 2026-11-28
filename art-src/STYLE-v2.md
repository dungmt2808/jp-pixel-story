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
half-finished straw hat on the lap with both hands}. The figure fills about 85% of the image height,
feet (or knees) on the lower part of the image, empty green margin around.
```
**Bản sửa** (chỉ đính kèm ĐÚNG ảnh gốc vừa tạo):
```text
Edit this image. Keep everything pixel-identical — face, hair, body, clothes, colours, outline, position,
size, background — EXCEPT {the part that moves, e.g. both hands and the straw strands}: {new state, e.g. the
right hand pulls a straw strand outward}. Only that region may change. Same flat style.
```
Mỗi tư thế: 1 ảnh gốc + 0–2 bản sửa. Đặt tên `raw_pose_<nhân vật>_<tư thế>.png`, `..._b.png`.
Pipeline: `kind: "poses"`, một `pixel_pitch` cho mọi tư thế của nhân vật (xem §6).

## 5. Đi bộ, đồ vật, cảnh cận

- **Đi bộ** (8 khung, quay phải): `Eight full-body frames in ONE row, side view facing right, all the same
  size on one baseline: frames 1-6 a gentle walking cycle, frame 7 standing still, frame 8 standing still with
  eyes closed (blink).` → `kind: "walk"`, **cùng `pixel_pitch` với tư thế** để không lệch tỉ lệ.
- **Đồ vật**: `{STYLE}` + `A single {object}, three-quarter view, centred, fills 70% of the image.`
- **Cảnh cận tay/đồ vật** (insert shot): `{STYLE}` (bỏ dòng BACKGROUND) + `A close-up of {hands/object}
  filling the frame, simple flat background in {colour}, 16:10 landscape.`

## 6. Thông số pipeline cho style v2

| Thông số | Giá trị | Ghi chú |
| :--- | :--- | :--- |
| chiều cao nhân vật trong cảnh | **104 px** (đứng) | 140 px đẹp hơn nhưng chiếm nhiều khung 320×200 |
| `pixel_pitch` | chiều cao người trong ảnh gốc ÷ 104 | tính 1 lần cho mỗi nhân vật, dùng cho mọi tư thế + đi bộ |
| `keep_lines` | 0.3 | giữ chấm mắt + nét miệng; nét nhỏ khác ít nên không nhiễu |
| `max_colors` sheet | 24 | phong cách phẳng cần ít màu |
| bảng màu | `palette_build` lại sau khi có tranh v2 | bảng của tranh cũ làm tạp dề ngả hồng, quần ngả xám |

## 7. Checklist trước khi gửi ảnh

1. Nền xanh lá thuần, không bóng đổ dưới chân.
2. Cùng một nhân vật: so với thẻ nhân vật — búi tóc, khăn, miếng vá, màu áo.
3. Mắt là chấm đen; mặt ≤ 3 nếp nhăn; tóc ≤ 3 nét.
4. Bản sửa: đặt cạnh ảnh gốc, chỉ vùng được phép là khác.
5. Bust sheet: 4 khung cùng vị trí đầu.
