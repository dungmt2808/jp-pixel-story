# ごんぎつね — prompt tạo tranh và clip (style v2, quy trình mới)

Kế hoạch theo [`../PROMPTS-TEMPLATE.md`](../PROMPTS-TEMPLATE.md); quy tắc vẽ: [`../STYLE-v2.md`](../STYLE-v2.md).
Ảnh: ChatGPT (hoặc app Gemini), **mỗi ảnh một cuộc trò chuyện mới**, đính kèm đúng file ghi ở từng prompt,
lưu với **đúng tên file** vào thư mục này. Clip: Veo (app Gemini hoặc Flow), 16:9, ~8 giây.

## 0. Ngân sách

| Đợt | Nội dung | Ảnh | Clip | Ngày |
| :-- | :-- | --: | --: | :-- |
| 1 | 4 thẻ nhân vật · 3 sheet biểu cảm · 7 ảnh nền | 14 | 0 | 1 |
| 2 | 9 tư thế tĩnh · 1 tấm đồ vật | 10 | 0 | 2 |
| 3 | 4 clip chuyển động (mỗi clip một nhân vật) | 0 | 4 | 2–3 |
| | **Tổng** | **24** | **4** | |

Thứ tự bắt buộc: thẻ nhân vật **trước** (mọi ảnh sau đính kèm thẻ), rồi mới đến sheet biểu cảm, tư thế, clip.
Ảnh đầu vào của clip dựng từ thẻ nhân vật (tool `pixellab_stage_clip_input`) — nên clip làm sau đợt 1.

## Khối dán chung

- **{STYLE}**: khối `STYLE:` ở STYLE-v2 §1 (dán y nguyên ở đầu mọi prompt nhân vật / tư thế / đồ vật).
- **{BG-STYLE}**: khối `STYLE: a hand-painted background ...` ở STYLE-v2 §5b (dán ở đầu mọi prompt ảnh nền).
- **{GIỮ BỐ CỤC}** — dán ngay sau {BG-STYLE}; đính kèm `layout_<cảnh>.png` của cảnh đó:
```text
Repaint the attached layout sketch in this style. Keep its composition: the same camera, horizon and the
place and size of every object (the story's characters act exactly there), but redraw every shape freely by
hand and add natural detail. Keep the empty ground areas empty.
```
  (Muốn chắc cùng chất liệu với おむすびころりん: đính kèm thêm `../omusubi-kororin/raw_bg_mountain_slope.png`
  và thêm câu `Match the painting technique and colours of the second attached picture.`)

**Nhân vật** — dán sau {STYLE} trong mọi prompt của nhân vật đó:
```text
CHARACTER (gon): a small young red fox (kitsune) cub, chibi proportions: a big round head about 40% of the
body, a short body, four short legs; he walks on all fours (he may sit, or rise on his hind legs when acting).
Warm orange-red fur, cream-white muzzle, chest and tail tip, dark brown "socks" on the paws, a big bushy
tail, pointed ears with dark tips. Simple solid black oval dot eyes, a small black nose, a single curved line
for the mouth; a mischievous but lonely little face. No clothes, no collar.
```
```text
CHARACTER (hyoju): a poor young Japanese farmer in his twenties. Thin face, short messy black hair tied in a
small knot at the back, thick straight eyebrows. A faded indigo work kimono (nora-gi) with the sleeves tied
back by a straw cord, a dark sash, short dark grey trousers to the knee, bare shins, straw waraji sandals.
Earnest and kind, a little tired.
```
```text
CHARACTER (kasuke): a friendly middle-aged Japanese farmer, Hyoju's neighbour. Round face, short black hair
going grey at the temples, a small grey stubble beard, a brown kerchief tied over the head. A brown kimono
with a dark obi, straw sandals. Calm and kind.
```
```text
CHARACTER (iwashi seller): a lively young fish peddler. A white headband, a short blue happi coat, dark
shorts, straw sandals; a wooden pole on his shoulder with two flat round baskets full of shiny silver sardines.
```

## Đợt 1 — thẻ nhân vật, sheet biểu cảm, ảnh nền (14 ảnh)

### Thẻ nhân vật (STYLE-v2 §2, prompt A) — đính kèm `../omusubi-kororin/ref_ojiisan.png` (chỉ lấy phong cách)

`ref_gon.png`, `ref_hyoju.png`, `ref_kasuke.png`, `ref_iwashi.png`:
```text
{STYLE}
{CHARACTER ...}
Match the drawing style of the attached picture (outline, dot eyes, flat colours), but draw THIS character.
A character model sheet: the same character three times side by side, full body: front view, three-quarter
view facing right, side view facing right. Identical size, proportions, colours and details in all three;
feet on the same baseline; even spacing with clear green gaps between them.
```
Với `ref_gon.png` thêm: `Gon stands on all fours in all three views, tail up.`

### Sheet biểu cảm (STYLE-v2 §3) — đính kèm thẻ nhân vật tương ứng

`raw_sheet_gon.png` (hướng **right**) · `raw_sheet_hyoju.png` (hướng **left**) · `raw_sheet_kasuke.png` (hướng **right**):
```text
{STYLE}
{CHARACTER ...}
Match the attached character reference exactly: same face, proportions, colours, outline and style.
Four bust portraits (head and shoulders, cut at mid-chest) in ONE horizontal row, evenly spaced, all
three-quarter view facing {right|left}. Keep the head position, size, hair, clothes and outline 100%
identical in all four; ONLY the face changes:
1. neutral, mouth closed;
2. talking: mouth open (a small rounded opening), eyes and brows exactly as in 1;
3. blink: eyes as two short curved lines, mouth as in 1;
4. talking softly: mouth half open, eyes exactly as in 1.
```
Gon: mặt trung tính hơi buồn (`a little lonely`) ở khung 1; cảm xúc khác do emote của engine lo.

### Ảnh nền (STYLE-v2 §5b) — đính kèm `layout_<cảnh>.png`

`raw_bg_fox_hole.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A quiet wooded hillside in old Japan at dusk. Left of centre: a grassy earth bank with ONE dark round fox
den dug into it, half hidden by ferns (shida); a few thin trees behind, the sky warm and fading. The ground
in front of the den is open and grassy (a little fox sits there).
```
`raw_bg_village_field.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
The edge of an old Japanese farming village on a sunny autumn day. Left: a small field of sweet potatoes
with ridged rows of dark soil and leaves. Right: the front of a thatched farmhouse; under its eaves strings
of red chili peppers hang to dry. A dirt path runs up between them; rice fields and hills behind.
```
`raw_bg_riverside.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A small river in the countryside of old Japan just after the rain: the water is a little high and muddy,
the grass wet and fresh, the sky soft grey with breaking clouds. On the far bank, red higanbana flowers.
On the near bank (bottom right) a woven bamboo fish basket (biku). In the water on the left, two wooden
poles of a fishing net. Nobody is in the picture.
```
`raw_bg_funeral_field.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A country road through autumn rice fields in old Japan, calm daylight. Far away on the road, a small quiet
funeral procession of villagers all dressed in white, walking toward a temple gate on the right; they are
tiny and simple (no faces visible). In the foreground, many bright red higanbana flowers along the road,
and three small stone jizo statues on the left. Gentle and sad, not dark.
```
`raw_bg_village_road.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A village road in old Japan in daylight. Right: Hyoju's small poor thatched farmhouse seen from the front,
with one small wooden lattice window and an open dark doorway. Left: a round green bush at the roadside;
a small tree further back; fields behind. The road in front is empty. (The same picture is used at dusk and
on a moonlit night: the game darkens it, so paint it in plain daylight.)
```
`raw_bg_forest.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
A mountain forest in old Japan in autumn: chestnut trees with spiky green and brown burrs, fallen leaves,
two small clusters of fallen chestnuts on the ground (left and centre), and at the foot of a pine tree on
the right one small matsutake mushroom. Soft light through the leaves.
```
`raw_bg_hyoju_house.png`:
```text
{BG-STYLE}
{GIỮ BỐ CỤC}
Inside Hyoju's poor old Japanese farmhouse, straight-on view, dim and quiet. Left: the open front doorway,
bright daylight outside. In front: an empty earthen floor (doma). Right: a raised floor of worn wooden planks
and a small back door. A small paper window on the back wall. Very few things: a straw rope, a hoe, a jar.
```

## Đợt 2 — tư thế tĩnh (9 ảnh) và đồ vật (1 ảnh)

Prompt STYLE-v2 §4 ("Draw the character at the SAME SCALE as in the attached reference ... do not enlarge it
to fill the picture"), đính kèm thẻ nhân vật; mọi tư thế **quay sang phải**. Không cần tự đo cỡ: `art.json`
đã khai báo `"prescale": "auto"`.

| File | {POSE} |
| :-- | :-- |
| `raw_pose_gon_sit.png` | sitting on his haunches, tail curled around his paws, looking into the distance, lonely |
| `raw_pose_gon_peek.png` | crouching low on all fours, peeking forward, ears pricked, curious |
| `raw_pose_gon_eel.png` | standing on all fours, a long dark-brown eel wrapped once around his neck, startled, mouth open |
| `raw_pose_gon_lying.png` | lying on his side on the ground, eyes gently closed (two curved lines), peaceful, tail limp; NO blood, NO wound |
| `raw_pose_hyoju_net.png` | standing with legs apart (as if knee-deep in water, the water is NOT drawn), lifting a wet fishing net with both hands |
| `raw_pose_hyoju_ihai.png` | standing in white mourning clothes (a white kamishimo over a white kimono), holding a black wooden memorial tablet (ihai) at his chest with both hands, head a little down, very sad |
| `raw_pose_hyoju_gun.png` | holding an old Japanese matchlock gun (hinawaju) aimed forward at hip height, angry frown |
| `raw_pose_kasuke_walk.png` | walking, holding a small paper lantern (chochin) on a stick, talking with a calm smile |
| `raw_pose_iwashi_call.png` | standing with the pole and baskets on his shoulder, one hand at his mouth, calling out loudly |

`raw_items_sheet.png` — đồ vật trên MỘT tấm (agent cắt thành `raw_item_*.png`):
```text
{STYLE}
Five separate small objects in ONE row, evenly spaced with wide green gaps, same scale as each other:
1. a small silver river fish; 2. a shiny silver sardine; 3. one chestnut; 4. a small pile of chestnuts on a
big green leaf; 5. one matsutake mushroom. Three-quarter view, no shadows.
```

## Đợt 3 — 4 clip + 1 ảnh (STYLE-v2 §4b; mỗi clip một nhân vật)

Mỗi clip: đính kèm `clips/<tên>_input.png`, dán nguyên `clips/<tên>_prompt.txt`, lưu video về
`clips/<tên>.mp4` (8–10 s, 16:9; có tiếng hay dấu ✦ cũng được). Ảnh đầu vào dựng bằng
`pixel_video_poses.stage` từ thẻ nhân vật, chân trên đường y=640.

| Clip | Nhân vật | Động tác | Tư thế lấy ra |
| :-- | :-- | :-- | :-- |
| ① `clip1_gon_run` | ごん | đứng → chạy nước kiệu → phi nhanh → dừng, ngoái lại | `stand`, `carry` (bước kiệu), `run` |
| ② `clip2_gon_sneak` | ごん | rón rén mình sát đất → bới đất → cúi nhặt bằng miệng | `sneak`, `dig`, `pick` |
| ③ `clip3_hyoju` | 兵十 | đi chậm → dừng, sững sờ → quỳ xuống → cúi đầu | `walk`, `kneel` |
| ④ `clip4_kasuke` | 加助 (cầm đèn lồng) | vừa đi vừa nói → dừng, gật đầu | `walk` (vòng bước) |

`carry` là bước kiệu không ngậm gì: bó hạt dẻ là món đồ người học kéo đi, nên Gon không cần ngậm.

`raw_prop_gun.png` (ảnh, đính kèm `raw_pose_hyoju_gun.png` làm mẫu khẩu súng) — khẩu súng rơi trên sàn ở
cảnh cuối, làn khói xanh bốc lên từ nòng:
```text
{STYLE}
Only the old Japanese matchlock gun (hinawaju) from the attached picture, exactly the same design and colours:
lying flat on its side on the ground (the ground is NOT drawn), side view, the muzzle pointing RIGHT, the
whole gun visible, nobody holding it. Pure green #00FF00 background, no shadow.
```

Lấy khung: `pixellab_clip_sheet` để xem → ghi thẳng vào `art.json`, ví dụ
`"run": {"clip": "clips/clip1_gon_run.mp4", "t": [4.0, 4.12, 4.25, 4.37]}`.

## Kiểm tra trước khi gửi (STYLE-v2 §7)

1. Nền xanh thuần cho nhân vật / tư thế / đồ vật; ảnh nền không có người, không có con vật.
2. So với thẻ nhân vật: màu lông Gon (cam, mõm trắng, chân nâu), áo chàm của 兵十.
3. Mắt là chấm đen; ít nét bên trong.
4. Cảnh `gon_lying`: không máu, không vết thương — chỉ nằm nhắm mắt.
