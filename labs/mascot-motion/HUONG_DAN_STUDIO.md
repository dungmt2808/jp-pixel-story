# Hướng dẫn sử dụng タヌ Studio

タヌ Studio là trình soạn của jp-pixel-story. Ở đây bạn làm **động tác** cho dàn nhân vật, **nhân vật khách**, **cảnh
dựng sẵn** và **bài học** (truyện hoạt hình có thoại tiếng Nhật, giọng VOICEVOX, mini-game), rồi xem thử ngay trong app
chính, lưu, xuất gói `.lesson.zip` hay MP4. Mọi thứ Studio sửa là **dữ liệu JSON**: `motions.json`, `characters.json`,
`scenes.json` và `story.json` của từng bài. Không phải vẽ lại hình: nhân vật được vẽ bằng code từ các thông số, nên một
động tác chạy được trên mọi nhân vật và phóng to vẫn nét.

Mục lục
1. [Mở Studio: trên web hay trên máy](#1-mở-studio-trên-web-hay-trên-máy)
2. [Màn hình chung](#2-màn-hình-chung)
3. [Tab Chuyển động](#3-tab-chuyển-động)
4. [Tab Nhân vật](#4-tab-nhân-vật)
5. [Tab Cảnh](#5-tab-cảnh)
6. [Tab Bài học — làm một bài từ đầu đến cuối](#6-tab-bài-học--làm-một-bài-từ-đầu-đến-cuối)
7. [Nháp, Lưu và khi hai người / hai tab cùng sửa](#7-nháp-lưu-và-khi-hai-người--hai-tab-cùng-sửa)
8. [Chia sẻ, gói bài, MP4](#8-chia-sẻ-gói-bài-mp4)
9. [Dùng AI với Studio](#9-dùng-ai-với-studio)
10. [Phím tắt](#10-phím-tắt)
11. [Gặp lỗi thì làm gì](#11-gặp-lỗi-thì-làm-gì)

---

## 1. Mở Studio: trên web hay trên máy

| | **Trên web** (GitHub Pages) | **Trên máy** (`studio_server.py`) |
| :-- | :-- | :-- |
| Mở | trang chủ → thẻ **タヌ Studio** → *Mở Studio* (`<site>/labs/mascot-motion/studio.html`) | `python3 labs/mascot-motion/studio_server.py` → <http://127.0.0.1:8765/studio.html> |
| Lưu động tác / nhân vật / cảnh | tải file JSON về máy (nháp tự giữ trong trình duyệt) | ghi thẳng vào `labs/mascot-motion/*.json` |
| Bài học | bài tạo trên trang sống **trong trình duyệt này**; bài có sẵn của site: sửa rồi *Tải story.json* | mở / lưu `web/public/stories/<bài>/story.json` (có kiểm tra xung đột) |
| Kiểm tra bài | kiểm tra nhanh trong trình duyệt | + `content_validator` thật (âm thanh, hình, bảng màu…) |
| Tạo giọng 🔊 | — | cần VOICEVOX chạy ở máy (`VOICEVOX_URL`, mặc định `http://127.0.0.1:50021`) |
| 📦 Xuất gói | — | có |
| 🎬 Xuất video, ♪ Bài hát | — | có (video cần `web/dist`: `cd web && npm run build:site`; hát cần VOICEVOX) |
| AI (Gemini) | dán khoá Gemini của bạn trong thẻ AI | đặt `GEMINI_API_KEY` khi chạy server (hoặc dán khoá như trên web) |

Ở máy, xem thử bài trong app chính: `studio_server.py` tự phát bản build của app ở `/app/` (ô "App" của tab Bài học
để trống là dùng nó), chỉ cần build một lần:

```bash
cd web && npm run build        # web/dist → http://127.0.0.1:8765/app/ (bài và giọng đọc lấy thẳng từ web/public)
```

Đang sửa engine (`web/src`) thì chạy `cd web && npm run dev` và để ô App là `http://127.0.0.1:5173/`. App không chạy
ở địa chỉ trong ô thì khung xem thử nói rõ và chỉ cách mở.

Cổng khác: `python3 labs/mascot-motion/studio_server.py --port 9000`. Server chỉ nghe ở máy mình (127.0.0.1) và chỉ trả
lời request gọi đúng tên máy (`Host` là 127.0.0.1 / localhost — chặn trang lạ trỏ tên miền về máy mình). Studio, MCP và
script cùng ghi một bài thì lần lượt (khoá chung giữa các tiến trình), không ai ghi đè nửa chừng của ai.

## 2. Màn hình chung

- **Thanh trên:** 4 tab *Chuyển động · Nhân vật · Cảnh · Bài học*; ↶ / ↷ hoàn tác / làm lại; **Lưu** (Ctrl+S). Trong tab
  Bài học, nút Lưu lưu **bài**; ở các tab khác nó lưu file dữ liệu đang sửa.
- **Thanh trạng thái** (dưới thanh trên): mọi thông báo — đã lưu, lỗi, "chưa lưu…", nháp. Màu vàng / đỏ = cần để ý.
- **Cột trái:** danh sách (động tác / nhân vật / cảnh / bài học). **Giữa:** sân khấu 320×200 và dòng thời gian.
  **Cột phải:** các thẻ chỉnh.
- **Trên web**, chỉnh sửa ở 3 tab đầu tự lưu thành nháp trong trình duyệt; nút **Bỏ nháp** đưa về dữ liệu gốc của site.
- Điện thoại (≈390 px) vẫn dùng được: thanh trên gói lại, nút Lưu luôn hiện.

## 3. Tab Chuyển động

Sửa `motions.json`: mỗi động tác là một chuỗi **key** (mốc thời gian) với các thông số tư thế (nghiêng, co giãn, tay
phải/trái, chân, đuôi, mắt, miệng…). Studio nội suy giữa các key.

**Chọn / tạo:** ô *Tìm động tác…*; **+ đơn** (một nhân vật), **+ đôi** (hai nhân vật, ví dụ ôm), **+ 2 chân**, **+ chim**
(mẫu cho dáng người / chim).

**Thanh trên sân khấu:**
- ▶/❚❚ phát (Space), tốc độ ×0.25 / ×0.5 / ×1.
- *Ai* — nhân vật diễn; *&* — bạn diễn (động tác đôi); *Đồ* — trang phục; → đổi hướng; *Cỡ*; *Nền* (7 nền).
- *Bóng key* (key trước xanh, key sau đỏ), *Xương* (tay chính cam ★, tay phụ xám nét đứt; nhãn P/T = phải/trái màn
  hình), *Lưới* 320×200, *Lò xo* (lá, đuôi, đầu đung đưa), *SFX* (phát tiếng ở sự kiện `emit`).

**Dòng thời gian:**
- Hàng ◆ là các key: **kéo** để đổi thời điểm, **nhấp đúp** để thêm, giữ **Shift** để không bám lưới 0,01 s.
- Mỗi thông số một hàng có đường cong giá trị; kéo thước để tua. ←/→ đi từng khung, **K** thêm key ở đầu phát.

**Thẻ Key:** thời điểm, kiểu chuyển (ease, có hình đường cong), sự kiện `emit`, mắt, miệng, và thanh trượt cho từng
thông số — luôn trong giới hạn an toàn (`MM.RANGE`; rê chuột lên tên để xem nghĩa). *+ key*, *Nhân bản key*, *Xoá key*
(Delete).

**Chỉnh bằng chuột trên sân khấu:** kéo **bàn tay** để đặt góc tay cho key ở đầu phát (Shift: cả độ dài tay).

**Động tác đôi:** hai track A / B, tay chính từng vai, khoảng cách hai đầu (`sep`), **điểm chạm** (`contact`, *+ điểm
chạm*) để tay đặt đúng lên vai bạn diễn.

**Lớp vẽ của hai nhân vật (`layerOrder`, ô *lớp vẽ* của động tác đôi).** Mỗi nhân vật là nhiều phần có thứ tự trước / sau
(đuôi, tay xa, chân, thân, đầu, mặt, tay gần…). Khi hai người chạm nhau, Studio chỉ tách được **một lớp: tay mang nhãn
`armN`** (tay vẽ đè lên bạn diễn):

| `layerOrder` | Vẽ theo thứ tự |
|---|---|
| `AB` / `BA` | cả A rồi cả B (hoặc ngược lại) |
| `splitA` / `splitB` | tay `armN` của B, thân A, thân B, tay `armN` của A (hai người cùng ôm nhau) |
| `wrapA` / `wrapB` | A (trừ tay `armN`), cả B, rồi tay `armN` của A: **chỉ A ôm**, B đứng yên |
| `auto` | tự chọn theo ai đang với tay |

**Ôm một phía (`hug_one`, `armLTurn`).** A (bên trái) đi tới ôm, B đứng nhận. Lúc đầu tay xa (trái màn hình) ở sau
thân, tay gần (phải) ở trước. Khi tới gần, thông số **`armLTurn`** (0→1) xoay người A về phía bạn diễn: vai xa chuyển ra
trước ngực (dưới cằm) và tay xa đi theo, từ 0,5 trở lên là tay ở phía trước. Tay gần mất nhãn `armN` nên vòng ra sau
lưng B (vẽ dưới B); tay xa mang `armN` nên đặt lên thân B (vẽ trên B). Hai tay luôn dính vai và giữ đúng độ dài:
điểm chạm của `hug_one` có `maxLen` = 1 (chỉ hướng tay, không kéo dài). Cách dùng cho động tác đôi khác: đặt
`"layerOrder": "wrapA"`, cho A key `armLTurn: 1` lúc ôm và `contact.A.L` là chỗ đặt bàn tay trên thân B.

**Động tác viết bằng code** (`idle`, `bow`, `wave`…) không sửa key trực tiếp được: chọn *dài*, *số key*, *lặp* rồi
**→ Keyframe** để lấy mẫu thành key và chỉnh tiếp.

**Thẻ Kiểm tra:** kiểm tra trực tiếp (giới hạn khớp, key đầu / cuối, vòng lặp bị giật) và các `checks` của động tác
(điều động tác phải làm, ví dụ "giơ tay qua miệng ở 0,4–0,6 s").

**Giọng & Khẩu hình:** gõ một câu kana (ví dụ おはようございます！) để nhân vật nhép miệng ngay, hoặc chọn giọng rồi bấm
**VOICEVOX** (cần server + VOICEVOX) và **▶ Nghe**.

**Xuất sprite sheet:** *kiểu* Clips (sprite sheet một hàng + `meta.json` cho `SpriteAnimator`) hoặc Bust + Rig; *fps*;
*cỡ*; *bảng màu* (khoá màu theo bảng của bài, báo nhóm màu bị gộp). Kèm `preview.gif` và `aseprite.json` (mở được bằng
Aseprite / Phaser / Godot). Trên máy file vào `labs/mascot-motion/export/<tên>/`; trên web tải một `.zip`.

**Xoá / đổi tên động tác:** Studio liệt kê mọi nơi đang dùng nó (động tác khác lấy nó làm `base`, `scenes.json`, kịch
bản các tập, `story.json` của bài học) và hỏi lại.
- Đổi tên: `base` và các cảnh ở tab Cảnh tự đổi theo; kịch bản và bài học thì không.
- Tên chỉ khác chữ hoa hay dấu cách (`Count_Up ` với `count_up`) là cùng một tên: không đổi gì.

**Rút ngắn độ dài khi bỏ chọn *giãn key*:** động tác bị cắt ở điểm mới. Trước điểm cắt chuyển động giữ nguyên; ở điểm cắt
có một key mang tư thế của lúc đó; các key sau điểm cắt bị bỏ.

## 4. Tab Nhân vật

Sửa `characters.json`. Ở giữa, 8 động tác chạy cùng lúc trên nhân vật đang chọn để thấy ngay nó trông thế nào khi cử
động. Chọn *Đồ* và hướng ở thanh trên sân khấu.

- **Dàn chính** (タヌ, ピヨ, …): hình khối nằm trong code (lõi mascot `web/src/engine/mascot/cast.ts`, trang Studio nạp bản dựng `mm_core.js`), ở đây chỉ đổi **bảng màu**. Muốn một biến thể:
  **Nhân bản thành khách mới để sửa**.
- **Khách mời:** tai (`round`, `pointy`, `long` — thỏ, `eyes` — ếch, `none`), đuôi, ria, sọc, nơ, chiều cao, các màu.
  Nhân bản từ ネコ座長 / つる để có điểm khởi đầu.
  - **Đổi mã** khách: các cảnh ở tab Cảnh tự đổi theo mã mới. Bài học nào có khách đó (`"kind": "mascot:<mã>"`) được
    liệt kê và Studio hỏi trước, vì bài học không tự đổi theo.
  - **Xoá** khách: Studio liệt kê cảnh và bài đang dùng nó rồi mới hỏi.
  - Bài có nhân vật không còn tồn tại bị báo `[Unknown Mascot]` ngay ở Kiểm tra nhanh của tab Bài học.
- **AI tạo nhân vật khách:** xem [mục 9](#9-dùng-ai-với-studio).
- **Trang phục** (おじいさん, おじいさん + nón, おばあさん, むすめ) mặc được cho mọi nhân vật:
  - nón và khăn trùm đặt trên đầu;
  - áo bắt đầu dưới mặt;
  - với chim (つる), quần áo chỉ ở thân, chân để trống.
- **Động tác dùng chung:** mọi nhân vật làm được mọi động tác của thư viện. Mỗi kiểu thân tự điều chỉnh cách làm:
  - 2 chân (タヌ, ネコ);
  - cánh (ピヨ);
  - tay ngắn (ダイフク);
  - chim chân dài (つる).

  Chưa có động tác riêng cho một loài (chim bay lên thật, cá bơi): `fly` hiện chỉ vỗ cánh tại chỗ.

## 5. Tab Cảnh

Sửa `scenes.json`: những cảnh dựng sẵn (bối cảnh + diễn viên) để dùng lại.

- **+ cảnh** (cột trái) hoặc **+ Cảnh mới**. Chọn **bối cảnh** và các núm của nó (giờ trong ngày, máy quay, đêm, mở
  fusuma, mở rèm…).
- **Kéo diễn viên** trên lưới 320×200 (toạ độ hiện ở thanh dưới); gán động tác, trang phục, hướng cho từng người.
- **Xuất ảnh PNG** của cảnh.
- **→ Chèn vào bài:** đưa cảnh này (bối cảnh, vị trí, hướng, động tác, trang phục) thành một cảnh mới của bài đang mở
  ở tab Bài học. Đây là cách nhanh nhất để dựng cảnh cho bài.

## 6. Tab Bài học — làm một bài từ đầu đến cuối

Một bài là một `story.json`: danh sách **cảnh**; mỗi cảnh có bối cảnh, nhân vật (`people`), các **câu thoại** (tiếng
Nhật có furigana, nghĩa tiếng Việt, giọng), động tác theo câu và có thể có một **trò chơi** (kéo thả / chạm).
Định dạng đầy đủ: `.claude/skills/jp-pixel-story/references/story-schema.md`.

### 6.1. Tạo bài
1. Cột trái → **+ Bài mới**. Điền **id** (2–41 ký tự a-z, 0-9, dấu `-`, bắt đầu bằng chữ hoặc số; ví dụ `tanu-chao-ban`),
   **Tên (日本語)**, **Tên (Việt)** → **Tạo bài**.
2. Bài mới có 2 cảnh mẫu (タヌ và ピヨ chào nhau). Trên máy nó được ghi vào `web/public/stories/<id>/` và
   `stories/index.json`; trên web nó nằm trong trình duyệt này (nhãn *máy này* ở danh sách).

Mở bài có sẵn: bấm tên bài ở danh sách. Bài sinh từ script (`art-src/<bài>/build_story.py`, nhãn *script*) có ghi chú
vàng: thử sửa ở đây được, nhưng phải chép thay đổi vào script vì lần build sau sẽ ghi đè.

### 6.2. Soạn cảnh (thẻ *Soạn cảnh*)
- **id cảnh** (ô cạnh tiêu đề), **bối cảnh** (đổi bối cảnh thì nhân vật vẫn đứng trên mặt đất).
- **Nhân vật:** *+ nhân vật…* thêm một mascot; mỗi người có động tác lúc cảnh mở, nút ←/→ quay mặt, toạ độ, ✕ bỏ
  (bỏ luôn các động tác của họ trong câu).
- **+ cảnh** (cột trái): cảnh mới cùng bối cảnh và nhân vật với cảnh đang chọn. Hoặc dựng ở tab Cảnh rồi **→ Chèn vào bài**.
- **📚 Thư viện** (cột trái, trên máy): cảnh làm sẵn cho các tình huống hay gặp — chào buổi sáng, tự giới thiệu, mua
  hàng ở hội chợ (trò chạm), đếm đồ vật (trò chạm), hỏi đường, tạm biệt. Mỗi thẻ có ảnh, nội dung dạy gì, và ô chọn
  **ai đóng vai** (tên trong câu thoại đổi theo). **Chèn**: cảnh vào ngay sau cảnh đang chọn, đủ bối cảnh, người, thoại
  (furigana + tiếng Việt), động tác, trò chơi; rồi 🔊 tạo giọng và Lưu bài. Cùng thao tác `insert_block` của MCP
  (`labs/mascot-motion/blocks.json`; ảnh thẻ: `node labs/mascot-motion/gen_blocks.mjs`, thêm `--grid` để có lưới 320×200).
- Danh sách cảnh ở cột trái báo đỏ cảnh còn lỗi.

### 6.3. Câu thoại
- **+ câu**; mỗi câu có: người nói (giọng), ô tiếng Nhật, ô nghĩa tiếng Việt, 🔊 (tạo giọng câu này), ↑ ↓ ✕.
- **Furigana:** viết `{漢字|かんじ}`, hoặc bôi đen chữ Hán trong ô rồi bấm **ふ** và gõ cách đọc. Ô `jaPlain` (chữ không
  furigana) tự cập nhật.
- **Cách đọc** (`ttsText`): khi VOICEVOX đọc sai một tên riêng (ví dụ 兵十 → ひょうじゅう), ghi cách đọc kana vào ô
  *cách đọc* dưới câu. Sửa chữ của câu mà chưa sửa cách đọc thì ô này báo đỏ "⚠ cách đọc của câu cũ" — sửa lại cho câu
  mới, hoặc xoá trống để đọc theo chữ.
- **Động tác theo câu:** dưới mỗi câu chọn *ai* + *sau bao nhiêu giây* + *động tác* → một chip (✕ để bỏ). Động tác có sự
  kiện tự phát tiếng (ôm → ding, thả phao → whoosh, nhặt → pop, nhai → chomp) và được ghi đúng lúc vào MP4.
- ↑ / ↓ / ✕ trên câu mang theo mọi thứ gắn với câu: động tác, mẹo ngữ pháp (`tips`), nhãn (`labels`).
- Mỗi câu có dấu trạng thái giọng: **chưa có**, **✓** (clip đúng chữ), **♪ cũ** (chữ đã đổi sau khi tạo giọng — xem thử
  sẽ không phát clip cũ).
- Câu dài: trong video (và khung dọc 9:16) phụ đề có chiều cao cố định, nên câu dài tự được chia 2–3 trang, cắt ở dấu câu
  (không cắt trong 「」), mỗi trang đổi đúng chỗ giọng ngắt hơi. Không cần làm gì; hai câu ngắn vẫn dễ đọc hơn một câu dài.

### 6.3b. Bài hát (♪ Bài hát, trên máy)
Mascot trong cảnh hát một bài **tự sáng tác**: VOICEVOX hát từng người + một ban nhạc nhỏ, thành **một** câu của cảnh (lời
chạy theo clip, miệng từng mascot mở đúng phần của mình, giọng hát được ghi công).
1. Chọn cảnh có mascot (タヌ, ピヨ, ダイフク), bấm **♪ Bài hát**. Hộp mở với một bản nhạc mẫu cho các mascot của cảnh.
2. Viết bản nhạc (JSON): mỗi `phrases` là một dòng phụ đề — `notes` là `âm tiết:nốt:số phách` (`よ:E4:2`, `_` là nghỉ),
   `chords` theo ô nhịp chia bởi `|`, `who` là người hát (id trong cảnh) hoặc `"all"`. Thêm màu: `"band"` `ukulele` /
   `lullaby` / `piano` / `brass`; `"time": "3/4"` (valse); giọng thứ `"key": "Am"`; bè hai cho một câu:
   `"harmony": {"who": "piyo", "third": "below"}`. Cách viết đầy đủ: skill jp-pixel-story, mục "Songs".
3. **Kiểm tra** (không cần VOICEVOX): đủ ô nhịp, mỗi nốt một âm tiết, nốt hát đúng chữ của phụ đề (は hát là わ), quãng,
   hợp âm, và giây hiện của từng dòng phụ đề.
4. **▶ Hát thử**: VOICEVOX hát vào một file nháp để nghe — bài học không đổi. Studio đo cao độ từng nốt đã hát so với bản
   nhạc ("✓ cao độ: N nốt hát đúng"; nốt lệch hơn 50 cent được liệt kê để sửa).
5. **♪ Hát vào bài**: thành câu mới cuối cảnh (hoặc hát lại câu đang chọn ở ô *Câu*); ô *nhún theo nhạc* cho từng người
   hát nhún đúng nhịp bài: `sing_sway` (120 BPM, 4/4), `sing_sway_waltz` (3/4), nhịp khác thì một bản chỉnh theo nhịp
   (`sing_sway_waltz_132`…, lưu trong bài). Kiểm tra báo khi một người nhún lệch nhịp bài hát của câu. Bản nhạc được giữ trong câu (`songScore`): mở lại ♪ Bài hát, chọn câu đó, sửa và hát lại.
   Rồi ▶ Xem thử cảnh và **Lưu bài**. Nút 🔊 không đọc câu hát.

### 6.4. Trò chơi trong cảnh
- **+ Trò kéo thả:** thêm món (**+ món**) và chỗ thả; kéo vị trí trên sân khấu. Các món phải cách nhau > 18 px.
- **+ Trò chạm:** thêm chỗ chạm (**+ chỗ**), mỗi chỗ có thể có một câu thoại khi chạm.
- **Bỏ trò chơi** để xoá. Vùng chơi không được đè lên mặt nhân vật (Kiểm tra báo lỗi).
- Bấm **✎ Sân khấu** để thấy và kéo vùng chơi, nhân vật trên lưới 320×200; nhấn vào một món / chỗ trong form để chọn nó
  trên sân khấu.

### 6.5. Sửa JSON trực tiếp
Thẻ *Cảnh* → *JSON của cảnh (sửa trực tiếp)*: sửa thẳng JSON của cảnh đang chọn. Lỗi cú pháp báo dòng / cột; chưa sửa
xong thì Studio vẫn giữ chữ bạn gõ trong nháp. Mọi sửa đổi bằng form, sân khấu hay JSON đều vào cùng một bản đang sửa.

### 6.6. Ghi công
Cột trái, dưới danh sách cảnh: **Tác giả**, **Giấy phép** (ví dụ `CC BY 4.0`; để trống = tác giả giữ quyền), **Nguồn**
(nguyên tác, sách…). Đi vào gói bài, `CREDITS.md` và MP4. Giọng tự ghi `VOICEVOX:<nhân vật>`.

### 6.6b. Đạo diễn (máy quay, chuyển cảnh)
Cột trái, dưới Ghi công: **Phong cách** (`story.direction`: `storybook`, `anime_comedy`, `documentary`, `quiet_drama`,
`music_video`) — mỗi câu tự có cỡ cảnh theo "ngữ pháp máy quay" (toàn cảnh khi tới nơi mới, cận cảnh người nói, đẩy máy
vào khi có cảm xúc, zoom giật khi sốc, mặt người nghe khi phản ứng, kéo ra ở câu cuối; mắt ở 1/3 trên, chừa khoảng trước
mặt, không jump cut), mỗi lần đổi cảnh tự có kiểu chuyển, nhịp chữ / nhân vật theo phong cách. **Vào cảnh này**
(`scene.transition`): cut, dissolve, fade, wipe, iris, slide, pixelate cho riêng cảnh đang chọn. Một câu riêng: thêm
`"shot": "cu push_in"` vào JSON của cảnh. Thử nhiều phong cách: ▶ Xem thử, hay trên app `&direction=<phong cách>`.
Cách làm và các quy tắc: `.claude/skills/jp-pixel-story/references/direction.md`.

### 6.7. Xem thử, giọng, kiểm tra
- **▶ Xem thử cảnh này:** app chính mở trong khung bên phải và phát cảnh đang chọn **với bản đang sửa** (chưa cần lưu).
  Ô **App**: trên web là `../../`; trên máy là `/app/` của `studio_server.py` (bản build `web/dist`), hoặc
  `http://127.0.0.1:5173/` khi chạy `npm run dev`. Không mở được app thì khung báo lý do và cách sửa.
- **⏱ Timeline** (trên máy, cần `web/dist`): mỗi cảnh một hàng, mỗi câu một vạch (lúc bắt đầu, dài bao lâu), trò chơi
  gạch chéo, nhạc nền; đo bằng chính player trên đồng hồ của MP4 (không quay video), nên đúng với video tới 50 ms.
  Báo câu không bao giờ được phát. Bấm một câu: xem thử bản đang sửa **từ câu đó**; bấm tên cảnh: từ đầu cảnh. Cùng số
  liệu với tool MCP `lesson_timeline`.
- **🔊 Giọng câu đã đổi:** tạo giọng VOICEVOX cho mọi câu chưa có hoặc đã đổi chữ (cần server + VOICEVOX). Câu có cách
  đọc của câu cũ thì Studio hỏi trước (OK = bỏ cách đọc cũ), không bao giờ gửi cách đọc cũ cho VOICEVOX.
- **Kiểm tra:** kiểm tra nhanh trong trình duyệt (id trùng, kanji thiếu furigana, ruby trong ô chữ thường, động tác không
  tồn tại, người không có trong cảnh…) và, trên máy, `content_validator` thật. Kết quả ở thẻ *Kiểm tra*; sửa trong lúc
  chờ thì kết quả ghi "kết quả cũ".

### 6.8. Lưu
- **Lưu bài** (Ctrl+S). Trên máy: kiểm tra rồi ghi `story.json` (còn lỗi thì hỏi "Vẫn lưu?"). Bài *máy này* trên web:
  lưu trong trình duyệt. Bài của site trên web: tải `story.json`.
- **Tải story.json:** luôn tải được bản đang sửa.
- **Hoàn nguyên:** bỏ mọi sửa đổi chưa lưu của bài.
- Câu đã đổi chữ mà chưa tạo giọng lại: khi lưu, giọng cũ được gỡ khỏi câu (thanh trạng thái báo "gỡ giọng cũ của N câu")
  để không bao giờ phát câu cũ dưới phụ đề mới — bấm 🔊 để có giọng mới.

## 7. Nháp, Lưu và khi hai người / hai tab cùng sửa

- Mọi sửa đổi chưa lưu của một bài được giữ **trong trình duyệt**, theo **từng bài và từng tab**: tải lại trang, đóng
  tab, mở bài khác đều không mất. Mở lại bài có nháp → Studio hỏi *Khôi phục?* (Huỷ = bỏ nháp, mở bản đã lưu).
- Hai tab cùng sửa một bài: mỗi tab một nháp. Mở lại bài có nhiều nháp → hộp chọn liệt kê từng bản (giờ sửa, câu đã
  đổi): **Khôi phục** một bản, **Mở bản trên đĩa (giữ các nháp)**, hoặc **Bỏ tất cả nháp**. Các bản không chọn vẫn được giữ.
- **Xung đột khi lưu** (trên máy): nếu `story.json` trên đĩa đã đổi từ lúc bạn mở bài (hay từ lúc bắt đầu bản nháp
  bạn khôi phục) — do tab khác, script, git — Studio cho xem chỗ khác và hỏi: *OK = ghi đè* · *Huỷ*; rồi hỏi có mở bản
  trên đĩa thay cho bản trong Studio không. Không bao giờ âm thầm ghi đè phần người khác đã lưu.
- **Bộ nhớ trình duyệt đầy:** Studio báo "không giữ được nháp". Khi đó mở bài khác (hay đóng tab trên web) với sửa đổi
  chưa lưu thì Studio hỏi trước — **Huỷ** để ở lại, Lưu hoặc Tải story.json rồi mới đi.
- Lưu / Kiểm tra / 🔊 / 📦 trả lời muộn sau khi bạn đã mở bài khác thì chỉ báo ở thanh trạng thái, không đổi bài đang mở.

## 8. Chia sẻ, gói bài, MP4

- **🔗 Chia sẻ:** tạo link chứa cả bài (`?story=<id>#lesson=…`), dùng địa chỉ ở ô App. Người nhận mở link là chơi được
  (giọng chỉ có khi file giọng nằm trên site).
- **📦 Xuất gói** (trên máy): `<bài>.lesson.zip` của **bản đang sửa** — `story.json`, mọi file giọng / hình bài dùng, các
  động tác / khách mời bài dùng đúng như trong Studio lúc đó (kể cả chưa lưu), `manifest.json` (sha256 từng file),
  `CREDITS.md`, giấy phép. Câu chưa có giọng mới hoặc bài còn lỗi thì Studio hỏi trước.
- **Mở gói:** trang chủ → **📦 Mở gói bài** (không cần server).
- **🎬 Xuất video** (trên máy, cần `web/dist`): chọn khung **ngang 16:10** hoặc **dọc 9:16** (1080×1920) rồi bấm. Studio
  đóng gói **bản đang sửa** (chưa cần lưu) và quay MP4 từ gói (mất vài phút; đóng hộp vẫn quay tiếp). Xong thì hộp hiện
  video để xem, nút **⬇ Tải MP4**, đoạn **mô tả để đăng** (tên bài, ghi công giọng VOICEVOX, tác giả, giấy phép — nút
  *Chép mô tả*) và các vấn đề nếu có (phụ đề bị cắt, giọng chồng nhau, thiếu file). File nằm ở `exporter/out/studio/`.
- **MP4 bằng dòng lệnh:** `cd exporter && node export_video.mjs --package <bài>.lesson.zip …` (xem `exporter/README.md`).
- **Ghi công trong video:** không có dòng ghi công nào đè lên bài; MP4 kết thúc bằng thẻ ghi công 4 giây (giọng
  `VOICEVOX:<nhân vật>`, tác giả, giấy phép) và có thêm `<mp4>.description.txt` — đoạn chữ để dán vào phần mô tả khi đăng.
- **Video dọc cho TikTok / Reels / Shorts:** thêm `--aspect 9:16` (1080×1920: khung sân khấu, phụ đề ở dưới khung, mỗi
  cảnh tự phóng vào các nhân vật, nút TIẾP TỤC luôn trong khung); xem thử trên web bằng `?story=<id>&aspect=9:16`. Cảnh muốn khung khác: trường
  `portrait: {"w": 136}` (bề rộng vùng sân khấu được thấy, nhỏ hơn là gần hơn) trong JSON cảnh (§6.5). Qua MCP:
  `lesson_preview` / `lesson_export_mp4` với `aspect: "9:16"`.
- **Nhảy:** động tác `dance_wassup` (16 phách, lặp) + nhạc cảnh `club` (Soạn cảnh → JSON: `"bgm": "club"`): nhạc và điệu
  nhảy bắt đầu cùng cảnh nên khớp phách; `holdSec` 13.7 = hai lượt. Đăng kèm âm thanh trend: xuất thêm `--voice-only`
  rồi chọn âm thanh trong TikTok. Đổi nhịp: `node labs/mascot-motion/dances.mjs --bpm 150 --write` và
  `gen_bgm_club.py --bpm 150` (cả `loopSec` của `club` trong `web/src/audio/themes.ts`).
- Kiểm tra một gói bằng dòng lệnh:
  ```bash
  cd mcp-server && uv run python lesson_package.py verify <bài>.lesson.zip --validate
  ```
- **Nhúng vào blog / LMS — `<jp-lesson>`:** một dòng script, không cần build. Player chính của site chạy trong khung:
  ```html
  <script src="https://<site>/jp-pixel-story/embed/jp-lesson.js"></script>
  <jp-lesson src="bai-cua-toi.lesson.zip"></jp-lesson>
  <jp-lesson story="yo-hisashiburi" aspect="9:16" autoplay></jp-lesson>
  ```
  `src` là gói `.lesson.zip` (đường dẫn tính từ trang), `story` là id một bài của site; thêm `aspect="9:16"`, `autoplay`,
  `scene` (cảnh bắt đầu), `height`, `player` (địa chỉ player khác, mặc định là site của script). Gói nằm ở site khác
  với player thì thẻ tự tải gói (trang tải từ chính site của nó, không cần CORS) rồi gửi cho player. Trang nghe được
  `jp-lesson-loaded`, `jp-lesson-scene`, `jp-lesson-done` (ví dụ LMS đánh dấu xong bài), `jp-lesson-error`. Trong khung
  không có nút ✕ đóng bài.

## 9. Dùng AI với Studio

### 9.1. AI ngay trong Studio (Gemini)
- **Khoá:** trên web dán khoá Gemini API (lấy miễn phí ở aistudio.google.com/apikey) vào ô của thẻ AI → *Dùng khoá*.
  Mặc định khoá chỉ nằm trong tab này; tick *Nhớ trên trình duyệt này* mới lưu lâu (không nên trên máy dùng chung). Nên
  giới hạn khoá theo trang web (HTTP referrer) trong Google Cloud Console. Trên máy: `GEMINI_API_KEY=… python3
  studio_server.py`.
- **AI tạo động tác** (tab Chuyển động): mô tả bằng tiếng Việt / Nhật (ví dụ "giật mình ngã ngửa rồi lồm cồm bò dậy,
  khoảng 2 giây"), chọn *Số bản* 1–3 → **Tạo**: các bản chạy song song cạnh nhau để chọn → *Dùng*. Bản vượt giới hạn
  hoặc không đạt `checks` được gửi lại cho AI sửa (tối đa 3 vòng). Chế độ **Sửa động tác đang chọn**: "nảy hơn", "cúi
  chậm lại"…
- **AI tạo nhân vật khách** (tab Nhân vật): một câu mô tả (ví dụ "chú ếch xanh lá, bụng vàng nhạt, đeo nơ đỏ") → các
  bản để chọn, đã kiểm tra bằng `MM.checkCharacter`.
- **Không có khoá:** bấm **Sao chép prompt**, dán vào chatbot bất kỳ (ChatGPT, Claude, Gemini…), rồi dán JSON trả về vào
  *Dán JSON từ chatbot khác* → **Nhập**. Studio vẫn kiểm tra như khi AI chạy trong trang.

### 9.2. Đưa động tác cho một AI khác sửa — thẻ động tác (`tanu-motion/1`)
Thẻ *Trao đổi với AI khác* (tab Chuyển động):
1. Chọn động tác, ghi điều muốn sửa vào ô *Muốn sửa gì?* (ví dụ "giơ tay cao hơn, chậm lại") → **Xuất thẻ cho AI**.
   Studio tải 3 file và chép sẵn prompt:
   - `<tên>.motion.json` — thẻ tự giải thích: động tác, từng key bằng lời, giới hạn và ý nghĩa mọi thông số, số đo cơ
     thể từng nhân vật, và `checks`;
   - `<tên>.frames.png` — ảnh nhân vật ở các mốc thời gian (cho AI xem hình);
   - `<tên>.prompt.md` — lời dặn cho AI.
2. Đưa cả 3 cho AI kia (hay một người sửa).
3. Dán thẻ AI trả về (hoặc **Mở file…**) → **Kiểm tra & so sánh**: giới hạn, vòng lặp, từng `check`, khác biệt từng key →
   **Áp dụng**.

Dòng lệnh (cùng mã):
```bash
node labs/mascot-motion/motion_card.mjs export count_up --out /tmp/cards --request "giơ tay cao hơn"
node labs/mascot-motion/motion_card.mjs check  /tmp/cards/count_up.motion.json
node labs/mascot-motion/motion_card.mjs import /tmp/cards/count_up.motion.json   # từ chối khi còn ✗ (trừ --force)
```
Agent dùng MCP: `mascot_export_motion` / `mascot_import_motion`, `mascot_upsert_motion`.

### 9.3. Nhân vật cho AI khác — thẻ nhân vật (`tanu-character/1`)
- **Khách mời** là một mục JSON trong `characters.json` (`guests.<tên>`: tai, đuôi, màu, chiều cao…). Xuất thành thẻ để
  AI khác (hay một người) sửa:
  ```bash
  node labs/mascot-motion/character_card.mjs export neko --out /tmp/cards --request "thành một chú ếch xanh"
  node labs/mascot-motion/character_card.mjs check  /tmp/cards/neko.character.json --as kaeru --sheet /tmp/kaeru.png
  node labs/mascot-motion/character_card.mjs import /tmp/cards/neko.character.json --as kaeru
  ```
  - `<tên>.character.json` — thẻ: `spec`, ý nghĩa từng trường và từng màu, luật;
  - `<tên>.sheet.png` — nhân vật đứng / đi / vẫy / vui / ngồi và mặc từng bộ trang phục;
  - `<tên>.prompt.md` — lời dặn cho AI.
- Khi nhập, thẻ được kiểm tra bằng đúng luật của Studio (`MM.CharacterCard`, `MM.checkCharacter`):
  - **lỗi** thì luôn bị từ chối: thiếu màu, sai dạng, trùng tên một nhân vật dàn chính;
  - **cảnh báo** thì bị từ chối trừ khi `--force`: màu bóng (`furD`, `bellyD`…) không tối hơn màu gốc nên nhân vật trông phẳng.
- ネコ座長 và つる có spec, nên xuất được làm mẫu cho một khách mới (nhập lại bằng `--as <tên mới>`).
- Trong Studio vẫn dán được `{"key": "<tên>", "spec": {…}}` vào *Dán JSON từ chatbot khác*: chung một cách đọc và kiểm
  tra với dòng lệnh.
- Agent dùng MCP: `character_export_card` / `character_import_card` (hoặc `mascot_register_guest` khi đã có sẵn spec).
- **Dàn chính** (タヌ, ピヨ, ダイフク) vẽ bằng code (một lõi TypeScript `web/src/engine/mascot/` cho cả bài học lẫn Studio;
  Studio nạp bản dựng `mm_core.js`), nên AI khác chỉ đổi được **bảng màu**; đổi hình khối là sửa code, không qua Studio
  (`cd web && npm run gen:labs-core`, rồi `npm test`: test golden báo ngay nếu nét vẽ đổi).

### 9.4. AI soạn bài học — MCP cho Studio
Một agent (Claude Code…) làm bằng lệnh những gì người soạn bài làm bằng chuột trong tab Bài học. Các lệnh gọi **chính mã**
của các nút (`lesson.js` qua `lesson_cli.mjs`; đọc, lưu, giọng, gói qua `studio_server.py`), nên kết quả y như bấm tay.
Bài làm xong mở trong Studio để xem và sửa tay như mọi bài khác.

| Công cụ MCP | Làm gì | Giống nút nào |
|---|---|---|
| `lesson_list` | danh sách bài + những gì một bài dùng được: giọng, bối cảnh (cả `y` mặt đất và các núm chỉnh: tên, khoảng, nghĩa — như `tod` 0 ngày → 1 hoàng hôn → 2 đêm), nhân vật, trang phục, động tác, cảnh dựng sẵn, khối cảnh làm sẵn (`blocks`), mọi thao tác | cột Bài học |
| `lesson_get` | một bài tóm tắt theo cảnh (người, câu, động tác, trò chơi) + `version` | mở bài |
| `lesson_create` | bài mới từ mẫu (2 cảnh) + mục trong `index.json`, kèm ghi công. Tên có kanji viết kèm furigana: `{一日|いちにち}のあいさつ` (thẻ tựa hiện furigana, danh mục dùng chữ thường) | + Bài mới, Ghi công |
| `lesson_edit` | một loạt thao tác, rồi lưu | thẻ Soạn cảnh, câu thoại, trò chơi, JSON của cảnh |
| `lesson_check` | kiểm tra nhanh + `content_validator` + các câu chưa có giọng. Mỗi lỗi có thêm một mục trong `checks`: `{code, severity, message, path, line, fix}`; `fix` là một thao tác `lesson_edit` gửi được ngay (dời thẻ kéo đang chồng nhau, bỏ furigana khỏi ô chữ thường), hoặc tool cần chạy (`{"tool": "lesson_voice", "lines": […]}`). Trường mà app không đọc (gõ sai tên) thành cảnh báo `[Schema]`, kèm tên đúng có lẽ định viết | Kiểm tra |
| `lesson_voice` | giọng VOICEVOX cho câu chưa có / đã đổi chữ, rồi lưu. `readings`: câu mà VOICEVOX đọc khác furigana; client có elicitation thì được hỏi từng câu (xem "Cách đọc" dưới) | 🔊 Giọng câu đã đổi |
| `lesson_preview` | ảnh PNG của một cảnh ở các giây chọn trước, hoặc của một câu (`line: "l07"`, `at`: `start` / `mid` / `end` của giọng câu đó, hay số giây sau khi câu bắt đầu); `grid: true` vẽ thêm lưới 320×200 và đánh dấu chân nhân vật, thẻ kéo (từ → tới), điểm chạm (ảnh `…-grid.png`). Chạy nền như MP4: chờ tối đa `wait_sec` (≤ 50 s) rồi trả ảnh, hoặc `running` + `job` (trình duyệt đầu tiên của máy mới mất ~1 phút, quá lâu cho một lần gọi MCP); `lesson_preview(lesson_id, job=…)` chờ tiếp, hỏi lại đúng ảnh đó thì nhập vào job đang chạy | ▶ Xem thử |
| `lesson_timeline` | mỗi cảnh, mỗi câu, trò chơi, nhạc nền phát lúc nào và bao lâu — đo bằng player trên đồng hồ của MP4 từ gói bài (không quay video); câu không bao giờ phát. Chạy nền như `lesson_preview` | ⏱ Timeline |
| `lesson_play` | client có MCP Apps: player của site phát bài (bản đang lưu, cả giọng và hình) ngay trong khung chat, kịch bản có furigana + tiếng Việt bên dưới, đánh dấu cảnh đang phát, nút ↗ mở trang đầy đủ. Client khác nhận kịch bản + link | 🔗 Chia sẻ / ▶ Xem thử |
| `lesson_package` | gói `.lesson.zip` (ghi công, giấy phép, động tác + nhân vật khách đi theo) | 📦 Xuất gói |
| `lesson_export_mp4` / `lesson_export_status` | MP4 từ gói + ảnh từng cảnh, từng câu + thời điểm từng câu + phụ đề (`.ja.srt`, `.ja-kana.srt` có cách đọc trong ngoặc, `.ja.vtt` có ruby và mốc thời gian từng mora, `.vi.srt`, `.vi.vtt`). Chạy nền: mỗi lần gọi chờ tối đa `wait_sec` (≤ 50 s) rồi trả kết quả hoặc `running` + tiến độ (`frames_done` / `frames_total`; client gửi progress token thì nhận thông báo tiến độ); gọi `lesson_export_status` đến khi `done`. Job ghi ra đĩa (`exporter/out/jobs/`): server khởi động lại vẫn trả lời được job cũ. Video render nhiều đoạn cùng lúc (`JP_STUDIO_MP4_WORKERS`, mặc định `auto`), khung hình y như render một trang | 🎬 Xuất video |
| `song_check` / `lesson_song` | bài hát của bài học: viết bản nhạc (nốt `よ:E4:2`, hợp âm `C \| F G`, lời có furigana + tiếng Việt; nhịp 3/4, giọng thứ, bè hai, ban nhạc ukulele / lullaby / piano / brass) → kiểm tra (đủ ô nhịp, mỗi nốt một âm tiết, nốt hát đúng chữ của phụ đề, は hát là わ) → VOICEVOX hát từng người + ban nhạc nhỏ thành một clip, thành một câu của cảnh (lời chạy theo clip, miệng từng mascot, ghi công giọng hát, đo cao độ đã hát; `sway: true` cho người hát nhún đúng nhịp bài). Cách viết: skill, mục "Songs" | ♪ Bài hát |
| `character_export_card` / `character_import_card` | thẻ nhân vật khách (§9.3) | tab Nhân vật |

Các thao tác của `lesson_edit`:
- **Bài:** `set_story` (tên, cấp độ, `author`, `license`…); `set_direction` (phong cách đạo diễn, §6.6b — công cụ
  `direction_list` liệt kê preset, cỡ cảnh, cách máy chạy, kiểu chuyển cảnh và quy tắc).
- **Máy quay / chuyển cảnh:** `set_shot {line, shot: "cu push_in"}` (cỡ cảnh + cách máy chạy của một câu),
  `set_transition {scene, transition: "fade"}` (cách chuyển vào một cảnh).
- **Cảnh làm sẵn:** `insert_block {block, after?, cast?: {a: "neko", b: "piyo"}}` — một khối của 📚 Thư viện
  (`aisatsu_asa`, `jikoshoukai`, `kaimono`, `kazoe`, `michi`, `sayonara`), vai đổi theo `cast`.
- **Cảnh:** `add_scene`, `insert_staged_scene` (cảnh dựng ở tab Cảnh), `put_scene` (cả JSON một cảnh), `set_scene`,
  `remove_scene`, `move_scene`, `set_backdrop` (núm sai tên hay ngoài khoảng bị từ chối, kèm khoảng đúng và nghĩa:
  "tod 3: 0…2 — giờ (0 ngày → 1 hoàng hôn → 2 đêm)"). Tên núm và tên lưu trong bài có chỗ khác nhau (hiên nhà: núm
  `dango` lưu thành `set.tray`; set `moon` lưu thành `set:moon_close`; `clear: 1` lưu thành `true`): `lesson_get` cho mỗi
  cảnh dựng sẵn `set_backdrop` = đúng tham số để gọi lại, và `set_backdrop` nhận cả tên đã lưu.
- **Người:** `add_person`, `set_person` (`move_person`), `remove_person`. Cảnh mới giữ người của cảnh trước: dời họ bằng
  `set_person`; `add_person` một nhân vật đã có trong cảnh bị từ chối (người thứ hai cùng loại cần `id` riêng). Đứng ngoài
  sân khấu được (x -60…0 hay 320…380) để rồi đi vào: `add_cue {line, who, walkTo: 250}` (`speed`, `then: "wave"` hay
  `"exit"` để đi ra).
- **Giọng:** mọi nhân vật của Studio có giọng sẵn (タヌ, ピヨ, ダイフク, ネコ座長, つる…); giọng VOICEVOX khác:
  `add_voice {voice, speakerId, name}` rồi `add_line {voice}`.
- **Câu thoại:** `add_line`, `set_line` (`set_text`, `set_reading`, `set_voice`), `add_ruby`, `remove_line`, `move_line`,
  `add_cue` / `remove_cue` (động tác, hay đi tới `walkTo`, khi câu bắt đầu).
- **Trò chơi:** `add_drag_game`, `add_tap_game` (kèm `doneLine` có giọng; chữ trên thẻ / điểm chạm cũng viết furigana
  `{鳥居|とりい}`), `remove_game`. Sửa trò đang có mà không mất
  giọng: `set_game` (gợi ý, `mode: "one"`, thêm / bỏ `doneLine`), `set_game_item` (dời một thẻ `from` / `to`, một điểm
  chạm `x` / `y` / `r`, đổi chữ, `remove: true`), `add_game_item`. Gọi `add_*_game` lần nữa trên cảnh đã có trò thì bị
  từ chối, trừ `replace: true` (làm lại từ đầu, các câu của trò cũ mất giọng).

Ví dụ một lần sửa:
```json
[{"op": "add_person", "scene": "talk", "who": "kaeru", "x": 262, "face": "left"},
 {"op": "add_line", "scene": "talk", "voice": "tanu", "ja": "いっしょに お{月見|つきみ}しよう！", "vi": "Cùng ngắm trăng nhé!"},
 {"op": "add_cue", "line": "l05", "who": "tanu", "action": "wave"},
 {"op": "insert_staged_scene", "name": "engawa_tsukimi", "id": "tsukimi"}]
```

Quy tắc an toàn:
- **Tất cả hoặc không:** một thao tác sai thì không thao tác nào được ghi. Lệnh báo thao tác nào sai và vì sao, ví dụ
  "action 'flyy': no such action (near: …)", "kanji chưa có furigana: 元気", "person 'neko' is not in scene talk".
- **Không ghi đè:** chỉ lưu lên đúng `base_version` đã đọc. Nếu bài vừa được sửa ở Studio, bằng tay hay bằng script,
  lệnh trả `conflict`: đọc lại rồi sửa lại. Không đưa `base_version` thì vẫn lưu (lên bản đang có trên đĩa) nhưng kết
  quả có `warning`: bản đó có thể chưa ai đọc. Studio, MCP và `voicevox_generate_story_audio` ghi cùng một bài lần lượt
  (khoá chung giữa các tiến trình); tạo giọng mất vài phút mà bài được lưu giữa chừng thì giọng gắn vào bài mới, câu nào
  đã đổi chữ thì để lại (`changed_meanwhile`).
- **Lỗi chặn lưu:** bài còn lỗi `content_validator` thì không lưu, trừ `force`. Câu chưa có giọng không tính, vì
  `lesson_voice` sẽ tạo sau.
- **Đổi chữ:** câu đổi chữ thì bỏ giọng cũ y như khi Studio lưu, và chỉ câu đó được tạo giọng lại.
- **Cách đọc:** VOICEVOX đọc từ chữ thường, không từ furigana, nên có thể đọc khác: {日本|にほん} thành ニッポン,
  {十分|じゅっぷん} thành ジュウブン, {一日|ついたち} thành イチニチ. `lesson_voice` (và nút 🔊) so cách đọc của VOICEVOX
  với furigana, câu nào lệch thì nằm trong `readings`. Đúng thì bỏ qua; sai thì `set_line` `reading` (ô Cách đọc) rồi
  tạo giọng lại. Client hỗ trợ *elicitation* (hỏi người dùng giữa chừng) thì `lesson_voice` tự hỏi từng câu lệch (tối
  đa 6 câu một lần gọi): "l04「日本の朝です。」… Đọc theo furigana: 「にほんの あさです。」?" kèm ô kana điền sẵn từ furigana
  (sửa được). Người dùng nghe clip trong app rồi chọn: **Có** thì lưu cách đọc và tạo giọng lại câu đó, **Không** thì
  giữ nguyên. Kết quả có `asked` (`fixed` / `kept` / `decline` / `cancel`). Không muốn hỏi: `ask: false`.
- **Bài sinh từ script:** bài có `art-src/<id>/build_story.py` (luật 14 của `AGENTS.md`) không sửa ở đây, trừ
  `allow_generated`. Muốn đổi thì sửa script.
- **Chỗ ghi:** chỉ ghi vào `web/public/stories/<id>/`. Gói, ảnh và video ghi vào `exporter/out/`, thư mục mà git bỏ qua.
- **Đường dẫn (mọi tool của server):** đường dẫn tương đối tính từ gốc repo (`web/public/stories/x/story.json`), dù
  server chạy trong `mcp-server/`. Tool chỉ ghi trong repo, thư mục tạm của hệ thống, thư mục bài (`STUDIO_STORIES_DIR`)
  và thư mục liệt kê trong `JP_STUDIO_ALLOWED_ROOTS`; đọc thì ở đâu cũng được.
- **Lỗi:** tool thất bại trả kết quả lỗi MCP (`isError`) kèm lý do (thiếu file, ghi ra ngoài, `{"error": …}` của lệnh),
  không phải một câu "Error executing tool" trống trơn.
- **Hướng dẫn dài và quy trình:** mô tả mỗi tool ngắn (≤ 400 ký tự, vì mọi mô tả đều nằm trong ngữ cảnh của agent).
  Phần đầy đủ là resource `jp://guide/lessons` (thao tác, lưu, giọng, ảnh, gói, video), `jp://guide/songs`,
  `jp://guide/direction`…; client không đọc resource thì gọi `jp_guide("lessons")`. Bài đang lưu là `jp://lesson/<id>`.
  Prompt `make_lesson` (chủ đề, trình độ) đưa agent đi hết các bước từ `lesson_create` tới MP4 kèm các luật của
  `AGENTS.md`; `add_song` cho bài hát; `review_lesson` liệt kê lỗi kèm thao tác sửa, chưa sửa gì.
- **Player trong khung chat (`lesson_play`):** client có MCP Apps (một khung HTML trong cuộc trò chuyện) hiện View
  `ui://jp-pixel-studio/lesson-player.html`; View nhúng player của site (`JP_STUDIO_PLAYER_URL`, mặc định trang GitHub
  Pages; CSP chỉ cho nhúng đúng site đó) và gửi gói bài qua postMessage — không tải lên đâu cả. Gói (≤ 6 MB) nằm trong
  `_meta` của kết quả: host đưa cho View, không đưa cho mô hình; mô hình chỉ nhận tóm tắt kịch bản + link. Dùng player
  ở máy: `JP_STUDIO_PLAYER_URL=http://localhost:4173/jp-pixel-story/` (sau `cd web && npm run build:site` + preview).
- **Ít tool hơn:** `JP_STUDIO_TOOLSETS=studio` (trong `env` của `.mcp.json`) chỉ nạp các tool soạn bài (`lesson_*`,
  `character_*`, `song_*`, `direction_*`); thêm `,voice` cho VOICEVOX. Mặc định nạp tất cả, trừ nhóm `paid`
  (`pixellab_api_*`, API trả phí của PixelLab): nhóm này chỉ hiện khi server có `PIXELLAB_SECRET`.
- **Karaoke:** phụ đề (và đáp án của 🎧 Nghe chép khi đang phát) sáng dần từng mora theo giọng đọc. `lesson_voice` ghi
  `moras` (thời điểm bắt đầu từng mora) cùng với `mouth`; bài tạo giọng trước đó thì chạy lại `lesson_voice` /
  `voicevox_generate_story_audio`: mỗi clip chỉ cần một `audio_query`, không đọc lại. Chưa có `moras` thì karaoke rải
  đều theo lúc miệng mở (`mouth`). Tắt: `?karaoke=off`.

Phải tự nhìn kết quả:
- `lesson_preview` và `lesson_export_mp4` trả về đường dẫn ảnh PNG, kèm một ảnh ghép (tối đa 6 khung, mỗi khung rộng
  320 px) ngay trong kết quả để AI nhìn mà không phải mở file (`pictures: false` để bỏ). Đặt người, thẻ, điểm chạm thì
  xem ảnh `grid: true` trước: toạ độ đọc thẳng trên lưới.
- AI phải mở các ảnh đó trước khi báo xong. Kiểm tra: nhân vật đứng đúng chỗ, thẻ chữ không đè mặt, đúng trang phục,
  phụ đề có furigana.
- Cần `web/dist` (`cd web && npm run build`) và ffmpeg. Chromium: của Playwright; máy chưa cài thì lệnh tự dùng một
  Chromium / Chrome có sẵn trên máy, hoặc chỉ thẳng bằng `PW_EXECUTABLE` (trong `env` của `.mcp.json`).

Kiểm thử:
- `cd exporter && npm run test:mcp` chạy `server.py` qua stdio và làm toàn bộ một bài chỉ bằng lệnh MCP: thẻ nhân vật,
  tạo bài, sửa, giọng, xem thử, gói, MP4.
- `cd exporter && npm run test:mcpapp`: một client có elicitation + MCP Apps — `lesson_voice` hỏi hai câu đọc sai (một
  "không", một "có" → giọng mới đọc theo furigana); `lesson_play` gắn với View, gói nằm trong `_meta`; một trang "host"
  dựng View dưới CSP của nó, View bắt tay `ui/initialize`, player nhận gói và phát hết bài.
- `cd exporter && npm run test:embed`: `<jp-lesson>` trên một trang ở origin khác (gói gửi qua postMessage, sự kiện
  loaded / scene / done, bài của site ở 9:16, gói thiếu báo lỗi).
- `cd mcp-server && PYTHONPATH=. uv run pytest tests/test_lesson_tools.py tests/test_mcp_contract.py tests/test_mcp_guides.py`
  kiểm tra các tool, hợp đồng chung (đường dẫn, `isError`, ảnh ghép), mô tả ngắn, resource, prompt và toolset.

Không dùng MCP thì vẫn có hai cách:
- **Agent trong repo:** theo skill `jp-pixel-story` (`.claude/skills/jp-pixel-story/SKILL.md`), viết `story.json` hoặc
  `art-src/<bài>/build_story.py`, tạo giọng bằng `voicevox_generate_story_audio`.
- **AI bất kỳ (chatbot):** chép *JSON của cảnh* cùng `references/story-schema.md` cho AI, rồi dán lại. **Kiểm tra** báo
  mọi chỗ sai.

## 10. Phím tắt

| Phím | Việc |
| :-- | :-- |
| Ctrl+S | Lưu (tab Bài học: lưu bài) |
| Ctrl+Z / Ctrl+Shift+Z | Hoàn tác / làm lại (tab Chuyển động, Nhân vật, Cảnh); đang gõ trong một ô chữ hay ô số thì chỉ hoàn tác chữ trong ô đó |
| Space | Phát / dừng |
| ← / → | Lùi / tiến một khung |
| K | Thêm key ở đầu phát |
| Delete | Xoá key đang chọn |
| Shift khi kéo key | Không bám lưới 0,01 s |
| Shift khi kéo bàn tay | Đổi cả độ dài tay |

## 11. Gặp lỗi thì làm gì

| Thấy | Nghĩa là / làm gì |
| :-- | :-- |
| "không tải được stories/index.json — kiểm tra ô App" | ô App sai: trên web để `../../`; trên máy để trống (dùng `/app/`, cần `cd web && npm run build`) hoặc chạy `cd web && npm run dev` |
| Khung xem thử: "Không mở được app ở …" | không có gì trả lời ở địa chỉ đó: `cd web && npm run build` rồi tải lại Studio, hoặc `npm run dev` |
| 🔊 / 📦 bị mờ | đang mở trên web hoặc server tĩnh: chạy `studio_server.py` (🔊 cần thêm VOICEVOX) |
| "♪ cũ" ở một câu | chữ đã đổi sau khi tạo giọng: bấm 🔊 |
| "⚠ cách đọc của câu cũ" | sửa ô *cách đọc* cho câu mới, hoặc xoá trống |
| "story.json trên đĩa đã đổi…" | người / tab / script khác đã lưu: xem chỗ khác rồi chọn ghi đè hay mở bản trên đĩa |
| "không giữ được nháp… (bộ nhớ đầy)" | xoá bớt nháp / dữ liệu trang khác, hoặc Lưu / Tải story.json ngay |
| `[Mascot Action]` / động tác báo đỏ | bài gọi một động tác không có (đã đổi tên / xoá ở tab Chuyển động) |
| `[Drag Clash]` | hai món kéo thả gần nhau ≤ 18 px: kéo xa ra |
| vùng chơi đè mặt nhân vật | dời vùng `hold` / `drag` / `tap` hoặc nhân vật |
| `[Raw Ruby]` | `{…|…}` trong ô chữ thường (`stamp`, phụ đề thẻ tiêu đề): viết chữ thường |
| `[Credit]` | giọng không có trong `web/src/data/voicevox_characters.json` |

Tài liệu kỹ thuật thêm: `labs/mascot-motion/README.md` (cách Studio hoạt động bên trong), `exporter/README.md` (MP4,
test), `.claude/skills/jp-pixel-story/references/story-schema.md` (định dạng bài).
