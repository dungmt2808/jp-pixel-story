# おむすびころりん — prompt tạo tranh (style v2)

Tạo trong ChatGPT (hoặc app Gemini), **mỗi ảnh một cuộc trò chuyện mới**, đính kèm đúng các file ghi ở
từng prompt, lưu ảnh với **đúng tên file** ở tiêu đề. Gửi lại theo từng đợt (zip là tiện nhất).
Quy tắc chung của phong cách: `art-src/STYLE-v2.md` (không đổi gì; bộ prompt này chỉ điền nội dung truyện).

Thứ tự làm: **đợt 1** đủ để thay tranh tạm của animatic ở mọi cảnh đối thoại; **đợt 2** là diễn xuất;
**đợt 3** là đồ vật. Tổng cộng 40 ảnh (đợt 1: 9 · đợt 2: 26 · đợt 3: 5).

---

## Khối dán chung

**{STYLE}** — dán ở đầu mọi prompt nhân vật / tư thế / đồ vật:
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

**{BG-STYLE}** — dán ở đầu 3 prompt ảnh nền (bản 2; bản 1 làm nền thành hình khối cứng, xem ghi chú dưới):
```text
STYLE: a hand-painted background for a 1970s-80s Japanese TV anime of old folk tales, painted with poster
colours (gouache) on paper. Soft visible brush strokes and gentle colour gradients (sky, distance, shade),
warm nostalgic colours. Natural, irregular, hand-drawn shapes: nothing ruler-straight, no perfect triangles
or circles, wobbly organic edges. Thin dark-brown pencil lines only where they help (roof edges, wood,
the mouse hole), never a thick even outline around everything. Rich but calm natural detail: grass tufts,
small wildflowers, pebbles, bark and wood grain, clusters of leaves, soft cast shadows; distant things
lighter and bluer (aerial perspective). Gentle and cosy, like a page of an old picture book.
Landscape 16:10. NO people, NO animals, NO text, NO frame.
NOT vector art, NOT clip art, NOT flat geometric shapes, NOT a mobile-game icon style.
```
**{GIỮ BỐ CỤC}** — dán ngay sau {BG-STYLE}; đính kèm ảnh nền bản 1 của cảnh đó (`raw_bg_*.png` hiện có):
```text
Repaint the attached picture in this style. Keep its composition: the same camera, horizon and the place
and size of every object (the story's characters act exactly there), but redraw every shape freely by hand
and add natural detail. Keep the empty floor areas empty.
```
> Vì sao đổi: quy tắc "phẳng, viền đều, ít chi tiết" của STYLE-v2 là để **nhân vật** sống sót khi thu nhỏ
> ~11 lần. Ảnh nền chỉ thu ~5 lần (1586 → 320 px) và cần chiều sâu: anime / sách tranh thời Shōwa luôn là
> nhân vật phẳng viền đậm đặt trên **nền vẽ tay** bằng màu bột. Bản 1 còn bị bắt "chép đúng ảnh bố cục"
> nên ChatGPT chép luôn cả các khối hình học của ảnh bố cục.
>
> Muốn nét "manga" hơn (đường mực tay đậm nhạt, tô màu nước): thay câu đầu của {BG-STYLE} bằng
> `STYLE: a background for an old Japanese folk-tale picture book, hand-inked with a dip pen (lines of
> varying thickness, a little irregular) and coloured with transparent watercolour washes.` — nên thử cả
> hai trên cảnh núi trước rồi chọn một kiểu cho cả 3 cảnh.

**Nhân vật** — dán sau {STYLE} trong mọi prompt của nhân vật đó:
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
```text
CHARACTER (tonari, the greedy neighbour): a greedy old Japanese man. Bald shiny head with a thin grey fringe
of hair at the sides and back, a thin curled black moustache, thick slanted grey eyebrows that make him look
sly, a long chin and a big smirk. Mustard-yellow hanten jacket with a dark green collar, dark green kimono
underneath, brown sash, grey trousers gathered at the ankle, straw zori sandals. Thinner than the kind
grandfather, the same big-head proportions.
```
```text
CHARACTER (nezumi, the mouse elder): a small friendly grey mouse who stands and walks upright like a person.
Big round ears with pink insides, black dot eyes, a small round pink nose, three short whiskers on each cheek,
a long thin pink tail, pink paws. Wears a red happi coat with a white collar and a white hachimaki headband.
Round chubby body; the head is about half of the body height.
```
```text
MICE HELPERS: two more mice of exactly the same design as the mouse elder (same grey fur, ears, face, size),
one in a blue happi coat, one in a yellow happi coat, no headbands.
```

**Câu tham chiếu** — thêm vào prompt có đính kèm ảnh thẻ nhân vật:
```text
Match the attached character reference exactly: same face, proportions, colours, outline and style.
```

---

## Đợt 1 — thẻ nhân vật mới, ảnh nền, chân dung (9 ảnh)

Ông và bà **đã có thẻ** (`ref_ojiisan.png`, `ref_obaasan.png` — 2 ảnh bạn tạo trước đây). Cần thêm 2 thẻ:

### `ref_tonari.png` — đính kèm `ref_ojiisan.png` (chỉ để lấy phong cách)
```text
{STYLE}
{CHARACTER tonari}
Use the attached picture ONLY as a style reference (line, colours, proportions); this is a DIFFERENT person.
A character model sheet: the same character three times side by side, full body, standing, arms relaxed:
front view, three-quarter view facing right, side view facing right. Identical size, proportions, colours
and details in all three; feet on the same baseline; even spacing with clear green gaps between them.
```

### `ref_nezumi.png` — đính kèm `ref_ojiisan.png` (chỉ để lấy phong cách)
```text
{STYLE}
{CHARACTER nezumi}
{MICE HELPERS}
Use the attached picture ONLY as a style reference (line, colours); these are mice, not people.
A model sheet in ONE row: the mouse elder in front view, three-quarter view facing right and side view
facing right, then the blue mouse and the yellow mouse in three-quarter view facing right. All five the same
size, standing upright on one baseline, even spacing with clear green gaps between them.
```

### Ảnh nền — bản 2 (đính kèm ảnh nền bản 1 của cảnh đó; lưu đè đúng tên file)

`raw_bg_mountain_slope.png` — đính kèm `raw_bg_mountain_slope.png` (bản 1)
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A quiet mountain path in old Japan on a sunny day. Left: a small grassy clearing with a cut tree stump
(a woodcutter will sit on it) and a bundle of firewood tied with straw rope. The hillside slopes gently down
to the right, with tufts of grass, pebbles and a few wildflowers. Right: a big old gnarled oak tree; its
roots form a small mound of earth with ONE round dark mouse hole at its foot, clearly visible, about the
size of a rice ball. Behind: layered wooded mountains fading into a soft haze, a few soft clouds.
```

`raw_bg_hut_kitchen.png` — đính kèm `raw_bg_hut_kitchen.png` (bản 1)
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
Inside a poor but cosy old Japanese farmhouse (minka), daytime, straight-on view. Smoke-darkened wooden
posts and beams, rough plaster walls with old stains, a shoji paper window with a little torn corner,
straw baskets and a straw raincoat hanging on the wall. Left: an earthen floor (doma) with a clay kamado
stove; on it a black iron rice pot (okama) with a wooden lid, a wisp of steam. Right of the stove: a raised
floor of worn wooden planks with a sunken irori hearth (glowing embers) and an iron kettle hanging from a
wooden hook on a cord. Far right: an open wooden door, sunlight and a green mountain outside.
```

`raw_bg_mouse_house.png` — đính kèm `raw_bg_mouse_house.png` (bản 1)
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A cosy underground home of mice, warm lantern light, straight-on view. Walls of packed earth with small
roots and pebbles, like the inside of a big burrow; two small red paper lanterns hanging from the ceiling
glow softly; a round tunnel opening at the top left with bright daylight. Tatami mats on the floor. In the
middle a wooden mortar (usu) with white mochi on top. Right: a red lacquered treasure chest with gold trim
and a low wooden shelf with tiny rice bales. Left: a low table with two small dishes. Empty floor on both
sides of the mortar.
```

### Chân dung 4 biểu cảm (bust sheet) — đính kèm thẻ nhân vật tương ứng

`raw_sheet_ojiisan.png` (đính kèm `ref_ojiisan.png`, hướng **right**) · `raw_sheet_obaasan.png`
(`ref_obaasan.png`, hướng **left**) · `raw_sheet_tonari.png` (`ref_tonari.png`, hướng **left**) ·
`raw_sheet_nezumi.png` (`ref_nezumi.png`, hướng **left**, chỉ chuột trưởng lão áo đỏ):
```text
{STYLE}
{CHARACTER ...}
Match the attached character reference exactly: same face, proportions, colours, outline and style.
Four bust portraits (head and shoulders, cut at mid-chest) in ONE horizontal row, evenly spaced, all
three-quarter view facing {right|left}. Keep the head position, size, hair, clothes and outline 100%
identical in all four; ONLY the face changes:
1. neutral gentle smile, mouth closed;
2. talking: mouth open (a small rounded opening), eyes and brows exactly as in 1;
3. blink: eyes as two short curved lines, mouth as in 1;
4. happy talking: wider open smile, eyes exactly as in 1.
```
Với `tonari`, đổi dòng 1 và 4 thành: `1. sly smirk, mouth closed;` · `4. greedy grin with an open mouth, eyes exactly as in 1.`

---

## Đợt 2 — tư thế diễn xuất (26 ảnh)

**Ảnh gốc** (đính kèm thẻ nhân vật; mọi tư thế **quay sang phải**, engine tự lật khi cần):
```text
{STYLE}
{CHARACTER ...}
Match the attached character reference exactly: same face, proportions, colours, outline and style.
Full body, three-quarter view facing right. Pose: {POSE}. Draw the character at the SAME SCALE as in the
attached reference (the head exactly as big): a sitting, kneeling or crouching figure is simply shorter,
do not enlarge it to fill the picture. Feet (or knees) on the lower part of the image, green margin around.
```
**Bản sửa `_b` / `_c`** (CHỈ đính kèm đúng ảnh gốc vừa tạo):
```text
Edit this image. Keep everything pixel-identical — face, hair, body, clothes, colours, outline, position,
size, background — EXCEPT {PART}: {NEW STATE}. Only that region may change. Same flat style.
```

| File | {POSE} hoặc {PART}: {NEW STATE} |
| :-- | :-- |
| `raw_pose_ojiisan_wave.png` | standing, waving goodbye cheerfully with the right hand raised high, an indigo furoshiki lunch bundle with white dots hanging from the left hand, big smile |
| `raw_pose_ojiisan_wave_b.png` | the raised right hand: tilted to the other side (the next moment of the wave) |
| `raw_pose_ojiisan_lunch.png` | sitting on a low seat that is NOT drawn (knees bent, thighs level), holding a closed indigo furoshiki bundle with white dots on his lap with both hands, happy, looking at it |
| `raw_pose_ojiisan_lunch_b.png` | the bundle and both hands: the bundle lies open on his lap with two white triangle onigiri with nori; his right hand holds a third onigiri up |
| `raw_pose_ojiisan_lunch_c.png` | both hands and the face: the held onigiri is gone, both hands reach forward empty with fingers spread, mouth open in surprise (the open bundle stays on the lap) |
| `raw_pose_ojiisan_listen.png` | kneeling and leaning far forward and down, his right ear turned down toward the ground in front of him, right hand cupped behind the ear, curious |
| `raw_pose_ojiisan_listen_b.png` | the face only: eyes closed happily (two curved lines) and a big smile, enjoying a song |
| `raw_pose_ojiisan_toss.png` | crouching low and leaning forward, holding a white triangle onigiri with nori in the right hand over the ground in front of him, smiling |
| `raw_pose_ojiisan_toss_b.png` | the right hand: open and empty, the onigiri gone |
| `raw_pose_ojiisan_bow.png` | standing, bowing deeply from the waist, hands together in front, eyes closed, grateful |
| `raw_pose_obaasan_nigiru.png` | standing, shaping a white rice ball between her two hands at chest height, smiling |
| `raw_pose_obaasan_nigiru_b.png` | both hands and the rice ball: hands pressed together at another angle, turning the rice ball |
| `raw_pose_obaasan_bow.png` | standing, bowing politely from the waist, hands together on the apron, eyes closed |
| `raw_pose_tonari_shove.png` | crouching, pushing a white onigiri down toward the ground in front of him with both hands, greedy angry face, eyebrows down |
| `raw_pose_tonari_shove_b.png` | both arms and hands: pushed further down, hands empty, the onigiri gone, a triumphant grin |
| `raw_pose_tonari_scheme.png` | kneeling (seiza), rubbing his hands together, sly greedy grin, eyes looking sideways |
| `raw_pose_tonari_meow.png` | kneeling up, both hands raised beside the face like cat paws with curled fingers, mouth wide open shouting, imitating a cat |
| `raw_pose_tonari_crawl.png` | crawling on hands and knees, worried face |
| `raw_pose_tonari_crawl_b.png` | the hands: the other hand forward (the next crawling step) |
| `raw_pose_nezumi_dance.png` (thẻ `ref_nezumi.png`, chuột trưởng lão) | dancing happily on one foot, one paw raised, the other paw on the hip |
| `raw_pose_nezumi_dance_b.png` | the paws and the raised foot: the other paw raised, the other foot up |
| `raw_pose_nezumi_bow.png` | bowing politely, paws together, eyes closed |
| `raw_pose_nezumi_flee.png` | running away in fright, ears back, body leaning forward, arms flailing |
| `raw_pose_mochi_pound.png` (thẻ `ref_nezumi.png`; dùng {MICE HELPERS} thay cho {CHARACTER}) | two mice making mochi at a wooden mortar (usu) with white mochi: the blue mouse stands left of the mortar holding a big wooden mallet (kine) at chest height, the yellow mouse kneels right of the mortar ready to turn the mochi; the group fills 85% of the image width |
| `raw_pose_mochi_pound_b.png` | the blue mouse's arms and the mallet: the mallet raised high above its head |
| `raw_pose_mochi_pound_c.png` | the mallet, the blue mouse's arms and the yellow mouse's paws: the mallet hits the mochi, the yellow mouse pulls its paws back |

## Đợt 3 — đồ vật (5 ảnh; đồ có trạng thái dùng prompt "bản sửa")

| File | Prompt (sau {STYLE}) |
| :-- | :-- |
| `raw_pose_gift_box.png` | `A small square wooden gift box with a lid, tied with a red cord, three-quarter view, centred, fills 70% of the image.` |
| `raw_pose_gift_box_b.png` | bản sửa — `the lid: slid half open to the right, a golden glow inside` |
| `raw_pose_gift_box_c.png` | bản sửa — `the lid and the inside: the lid is off, leaning against the right side; the box is full of shiny oval gold koban coins` |
| `raw_item_onigiri.png` | `A single white triangle onigiri rice ball with a strip of nori seaweed at the bottom, three-quarter view, centred, fills 70% of the image.` |
| `raw_item_koban_pile.png` | `A small heap of shiny oval gold koban coins (old Japanese gold coins with faint vertical lines), centred, fills 70% of the image.` |

---

## Kiểm tra trước khi gửi (như STYLE-v2 §7)

1. Nền xanh lá thuần (trừ ảnh nền), không bóng đổ dưới chân.
2. Đúng nhân vật so với thẻ: búi tóc, khăn, miếng vá, màu áo; ông hàng xóm hói + ria; chuột áo đỏ + băng đầu.
3. Mắt là chấm đen; mặt ≤ 3 nếp nhăn.
4. Bản sửa: đặt cạnh ảnh gốc — chỉ vùng được phép là khác.
5. Ảnh nền: đặt cạnh bản 1 — gốc cây, con dốc, hang chuột, nồi cơm, cối giã, hòm vàng, lối ra vẫn đúng chỗ;
   không còn đường kẻ thước, núi tam giác, tường trơn một màu.

> Đợt 2 đã nhận: các tư thế ngồi / quỳ bị vẽ to hơn tư thế đứng (tới 1,3 lần) vì prompt cũ bảo "chiếm 85%
> chiều cao ảnh"; đã bù bằng `prescale` trong `art.json` (đo bề ngang đầu từng ảnh). Prompt trên đã sửa.

Khi nhận ảnh, mình đo lại `pixel_pitch` (chiều cao người trong ảnh ÷ 104; chuột ÷ 40) trong `art.json`,
`neck_row` / `frame_regions` của chân dung, rồi chạy `art_manifest.py art-src/omusubi-kororin/art.json`.
