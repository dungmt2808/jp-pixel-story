# ころころ村 — prototype chuyển động với dàn mascot cố định

Bản thử (không deploy, không nằm trong `web/`) cho hướng **một bộ nhân vật cố định, chuyển động nhiều, nền
chuyển động, nhiều tương tác**. Mọi thứ vẽ bằng code nên không tốn lượt tạo ảnh/clip.

- `index.html`: tự chạy, có con trỏ ảo chơi các tương tác.
- `index.html?interactive=1`: bạn tự chơi (chạm cây, kéo quả hồng, chạm các bạn).
- `node record.cjs out.mp4`: xuất MP4 30 fps theo đồng hồ ảo (tất định như `exporter/`), kèm tiếng.
- `node record.cjs --sample <dir> 2`: mỗi 2 giây chụp một khung để duyệt nhanh.

Mở `index.html` cần một web server tĩnh (các ES module, font và `audio/manifest.json` tải qua HTTP; mở thẳng file bằng
`file://` thì trình duyệt không chạy module), ví dụ `python3 -m http.server -d labs/mascot-motion 8000`.

## Vì sao dàn mascot cố định giải quyết được "ít chuyển động"

| Hiện tại (mỗi truyện nhân vật mới) | Mascot cố định, vẽ lại mỗi khung |
| :-- | :-- |
| mỗi tư thế = 1 ảnh/clip AI, phải đo cỡ, khóa màu | tư thế là **số** (co giãn, nghiêng, tay, chân, đuôi…): vô hạn tư thế, không tốn lượt |
| đổi tư thế = cắt cứng | mọi tư thế **trộn mượt** 0,16 s (các thông số là số nên nội suy được) |
| phóng to = pixel to | cận cảnh vẽ lại ở cỡ ×3: vẫn viền 2 px, mắt có điểm sáng (cùng nhân vật) |
| miệng lặp `[1,0]` | khẩu hình theo nguyên âm của câu + độ to của tiếng (với VOICEVOX: theo mora thật) |
| làm lại cho mỗi truyện | **thư viện hành động dùng mãi**: mỗi tập mới chỉ cần nền + đạo cụ |

## Cấu trúc

- **ES module, không biến toàn cục**: mọi trang nạp `<script type="module">`, `mm.js` gom cả API của lab
  (`import * as MM from "./mm.js"`: lõi, `world*.js`, `props.js`, `motioncard.js`, `lesson.js`, `gif.js`), công cụ Node
  `import` thẳng các module (`package.json` của thư mục: `"type": "module"`). Module không chạy từ `file://`: mở trang qua
  HTTP (`python3 -m http.server -d labs/mascot-motion 8000`, `studio_server.py`; `record.cjs` / `shoot*.cjs` dùng `serve.cjs`).
- `mm_core.js` (**sinh ra**, đừng sửa tay): lõi mascot, một ES module dựng từ lõi TypeScript của bài học
  (`web/src/engine/mascot/`: `cast.ts` dàn nhân vật, `keyframes.ts` động tác bằng dữ liệu, `labsMM.ts` API của trang lab;
  `cd web && npm run gen:labs-core`, cùng `mm_outline.js`: màu viền của dàn nhân vật cho `props.js`). Một lõi cho bài học, Studio, các tập và công cụ Node; nét vẽ của lõi lab đã duyệt
  được khoá trong `web/tests/mascot_golden.test.mjs`. Dàn gốc (タヌ tanuki, ピヨ gà con, ダイフク bánh daifuku dâu…) dựng từ
  hình elip / viên nang / đa giác. Mỗi khung: tính tư thế → **raster lại thành pixel** (đổ bóng 2 tông, viền ngoài + viền chỗ chồng nhau,
  mặt bằng stamp ở cỡ nhỏ, hình học ở cỡ lớn). Tư thế được lượng tử hoá theo pixel nên đứng yên không "sôi".
  20 hành động: `idle walk run hop happy wave bow surprise cry laugh eat sleep think catch point nod yawn
  lookup talk roll`. `MM.lipTimeline` + `MM.mouthAt`: khẩu hình từ kana.
- `world.js`: thế giới 8 lớp parallax (trời, mây trôi, núi tuyết, đồi thứ hai, làng mái ngói + torii, ruộng lúa
  lấp lánh, đường đất + cây hồng, cỏ tiền cảnh đung đưa), chim, bướm, đom đóm, giờ trong ngày đổi liên tục
  (ngày → hoàng hôn → đêm, cửa sổ sáng đèn); bối cảnh cận cảnh riêng.
- `demo.js`: kịch bản (generator), 3 kiểu tương tác (chạm liên tục để rung cây, kéo-thả quả cho bạn ăn,
  chạm từng bạn), nhân vật luôn phản ứng; nhãn từ vựng có đường dẫn, phụ đề có furigana + tiếng Việt,
  người nghe nhìn về phía người nói và gật đầu.
- `gen_voices.py`: giọng tạm bằng Gemini TTS (mỗi nhân vật một giọng), cắt lặng, đo độ to theo khung
  → `audio/manifest.json`. Gói miễn phí chỉ 10 câu/ngày/model nên mỗi nhân vật được gán một thứ tự model.
- `gen_sfx.py`: hiệu ứng + nhạc nền tự tổng hợp (ukulele Karplus-Strong ban ngày, hộp nhạc + dế ban đêm).
- `mix_audio.py`: trộn tiếng theo nhật ký sự kiện của lúc ghi hình (nhạc tự nhỏ khi có thoại).
- `sheet.html` + `shoot.cjs`: bảng nhân vật / thế giới để duyệt từng hành động
  (`node shoot.cjs <dir> '[["tanu_happy",0.2,"happy"]]'`).

Giọng tạm: một số từ tượng thanh rất ngắn (ぱくっ, ふわぁ) chỉ gần đúng; model 3.8 đọc to câu chỉ dẫn phong cách
nên ダイフク dùng bản lite với câu trần.

## Đưa vào engine chính (bước sau)

1. (Đã làm; nay chỉ còn **một** lõi `web/src/engine/mascot/`, trang lab nạp bản dựng `mm_core.js`.) `people` kind `"mascot:<key>"`,
   `cues` gọi hành động (`{"at": ..., "who": "tanu", "do": "bow"}`), `actors` cận cảnh dùng cùng nhân vật ×3.
2. Khẩu hình lấy từ `audio_query` của VOICEVOX (mora + độ dài thật) khi `voicevox_generate_story_audio` chạy.
3. Thiết kế nhân vật: vẽ concept bằng AI (STYLE-v2), rồi dịch sang hình khối trong `mascots.js`
   (mỗi nhân vật ~15 khối); bảng màu khoá theo `palettes.py`.
4. Validator: kiểm tra mọi `do` có trong thư viện hành động, mascot không đè ô tương tác.

## タヌ劇場 — dàn cố định đóng vai (`theater.html`)

Trả lời câu hỏi "dàn cố định thì kể được bao nhiêu chuyện": các bạn là **diễn viên**.

- **Tủ đồ** (`MM.COSTUMES`, `COSTUMES` trong `web/src/engine/mascot/cast.ts`): `ojiisan` (áo hanten, râu, lông mày bạc, `{kasa: true}` nón rơm),
  `obaasan` (khăn tenugui, kính tròn, tạp dề), `musume` (kimono đỏ, obi vàng, hoa cài). Đồ chồng lên nhân vật, nên
  lá của タヌ vẫn nhô khỏi nón, quả dâu của ダイフク vẫn thò khỏi khăn.
- **ぽん** (`poof` trong `theater_src.js`): khói che đúng lúc đổi đồ, hoặc đổi hẳn thân (ピヨ ⇄ chim hạc).
- **Bộ dựng nhân vật khách** (`MM.makeBiped`, `MM.makeBird`): `neko` (mèo dẫn chương trình: tai nhọn, đuôi xoắn,
  ria, nơ) và `tsuru` (chim hạc) là spec vài dòng, tự có mọi động tác. Động tác mới: `fly trapped weave knock
  shiver peek sit`.
- **Bối cảnh** (`world2.js`): cánh đồng tuyết cuộn ngang (bẫy, dấu chân, nhà tranh, ngày/đêm), trong nhà (bếp
  irori, nồi treo, cửa gỗ trượt, fusuma mở ra phòng dệt), sân khấu (rèm nhung mở/đóng).
- **Tương tác**: chạm bẫy 3 lần, chạm cửa, kéo fusuma để nhìn trộm, chạm để vẫy tay tiễn hạc.
- **Giọng VOICEVOX chạy local** (`gen_voices_vv.py`): 8 giọng theo vai (ずんだもん → ちび式じい khi タヌ hoá
  ông lão, もち子さん, 春日部つむぎ → 冥鳴ひまり, 猫使アル, 青山龍星). Khẩu hình lấy từ mora của `audio_query`
  (`mcp-server/lipsync.py`, cùng hàm pipeline chính dùng). Bỏ dấu cách 分かち書き khỏi câu gửi TTS: VOICEVOX
  ngắt hơi ở mỗi dấu cách (tổng 66 s → 46 s).
- Chạy VOICEVOX: `docker run -d -p 50021:50021 voicevox/voicevox_engine:cpu-latest`.

`theater.js` được dựng từ `theater_src.js` + các phần chung của `demo.js`: sửa hai file đó rồi `python3 build_theater.py`
(`python3 build_theater.py --check` — pytest chạy nó — báo khi một `<tập>.js` cũ hơn nguồn). Chân trang ghi tên tập lấy từ
`<title>` của trang. `episode_chrome.js` thêm thanh *← Thư viện · Tự chơi / Xem tự chạy · Toàn màn hình* và co canvas vừa
màn hình (không áp dụng khi `?record=1`, nên video ghi không đổi).
Ghi hình: `PAGE=theater.html node record.cjs tanu.mp4` (tiếng tự chuẩn hoá -16 LUFS).

## お月見 — một tập mới làm trọn bằng quy trình này (`tsukimi.html`)

Đêm rằm (十五夜) trên hiên nhà: kéo bánh dango từ đĩa lên khay sanbō, Piyo đếm 「ひとつ、ふたつ…むっつ」
(Daifuku lén ăn mất một cái → 「あと ふたつ！」), chạm mây để Piyo thổi bay, cận cảnh thỏ giã bánh trên trăng
(Daifuku: 「おもち…？ ぼくの こと？」). Bài N5: đếm đồ vật bằng 〜つ, あと, まるい, きれい. 84 s, 27 câu VOICEVOX.

Những gì một tập mới cần (không tốn lượt tạo ảnh hay clip nào):

1. **Bối cảnh + đạo cụ** (`world3.js`): hiên nhà đêm trăng (shoji sáng đèn, vườn, đèn đá, làng xa, trăng tròn có
   mây che theo `state.clouds` / `moonClear`), cận cảnh trăng (thỏ giã bánh: `MM.rabbitBeat` / `MM.rabbitHit` cho
   tiếng 「ぺったん」), `drawDango`, `drawSanbo` (tháp 3-2-1 theo `TRAY_SLOTS`), `drawPlate`, `drawSusukiVase`.
   Ánh sáng là gradient mềm, không chấm Bayer. Cảnh làng dùng lại `world.js` với `state.fullMoon` (trăng rằm vẽ
   trước mây nên luôn tròn).
2. **Động tác bằng dữ liệu** (`motions.json`): `count_up` (giơ tay mỗi lần đếm, phát lại cho từng số), `blow` (phồng
   má, vỗ cánh, thổi — `emit: "puff"` làm mây bay), `moon_gaze` (ngồi ngắm trăng, lặp), `sneak_eat` (với lấy dango —
   `emit: "grab"`, nhai — `emit: "chomp"`). Cả bốn qua `MM.checkMotion` và chạy được trên mọi nhân vật.
3. **Kịch bản** (`tsukimi_src.js` → `python3 build_theater.py tsukimi`): mỗi câu là một `say(...)` viết thẳng (kể cả
   các số đếm) để `gen_voices_vv.py` tìm thấy; người nói ngoài khung hình là `say(null, …, "tanu")`.
4. **Giọng VOICEVOX + khẩu hình theo mora**: `cd mcp-server && uv run python ../labs/mascot-motion/gen_voices_vv.py tsukimi`.
   Nghe lại cách đọc bằng `audio_query` (trường `kana`): 「今夜は十五夜です」 bị tách ジュウ/ゴヤ, thêm dấu phẩy
   「今夜は、十五夜です」 thì đọc liền ジュウゴヤデ'ス mà vẫn giữ Kanji.
5. **Dàn cảnh trong Studio**: bối cảnh `engawa` (núm: mây tan, số dango) và `moon` (núm: thỏ) đã có trong
   `studio.html`; cảnh mẫu `engawa_tsukimi` trong `scenes.json`.
6. **Duyệt rồi ghi**: `PAGE=tsukimi.html node record.cjs --sample <dir> 1.5` (xem khung trước), rồi
   `PAGE=tsukimi.html node record.cjs out.mp4` (−16 LUFS; kiểm tra không chồng tiếng bằng `out.events.json`).

Phiên cloud không có VOICEVOX sẵn: nếu có `dockerd` thì `dockerd &` rồi
`docker run -d -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-latest` (image ~2 GB, kéo từ Docker Hub).

## Biểu cảm buồn + またね — truyện buồn để duyệt khuôn mặt (`faces.html`, `matane.html`)

**Bảng biểu cảm** `faces.html` (mở qua server tĩnh): mỗi nhân vật × mỗi biểu cảm ở cỡ cận cảnh ×3, trung cảnh ×1,7 và
cảnh rộng ×1; `?set=motions` cho các động tác buồn của `motions.json`, `?t=1.3` chọn thời điểm (giọt lệ đang rơi).
Dùng nó trước khi viết một tập mới có cảm xúc mạnh.

Bộ biểu cảm (trong lõi mascot `cast.ts`, giới hạn trong `MM.RANGE` nên AI và Studio dùng được ngay):

| Thông số | Ý nghĩa |
| :-- | :-- |
| `worry` 0–1 | lông mày buồn: **đầu trong nhướng lên**. Mắt `sad` / `teary` luôn có (trước đây mắt `sad` vẽ lông mày xếch xuống mũi, trông như *giận*) |
| `tears` 0–1,5 | 0,25: nước đọng mi dưới · 0,7+: dòng lệ từ khoé mắt ngoài xuống má, giọt rơi (theo `pose._t`, tất định) · 1,2+: dòng to hơn |
| `eyes: "teary"` | うるうる: mắt to hơn, điểm sáng lớn, nước dưới đáy mắt |
| `mouth: "wail"` | うわーん: miệng mở, vòm trên, đáy phẳng, lưỡi; mỏ của ピヨ mở |

`cry` giờ có nước mắt. Động tác dữ liệu: `sad_stand` / `sad_sit` (cúi đầu, lá và đuôi rũ), `worried`, `shock`
(えっ…, giữ khung cuối), `hold_tears` / `hold_tears_sit` (nén khóc: mắt rưng rưng, miệng run, đầu run nhẹ), `sob` /
`sob_sit` (nức nở: người nấc theo nhịp), `tearful_smile` / `tearful_smile_sit` (cười trong nước mắt), `tearful_gaze`,
`wave_bye`, `write_letter` (`emit: "stroke"`), `rub_eyes`, `read_letter`, và `hug_bye` = `hug_duet` (chuyển động lấy
từ clip Veo) với khuôn mặt chia tay.

**またね** (113 s, N4: 引っ越す・さびしい・泣く・〜ないで・手紙・わたす・忘れない・また 会おうね・同じ): ピヨ phải chuyển
đi xa. Chiều tà dưới cây hồng → cận cảnh báo tin (sững sờ, nén khóc, nức nở, cười trong nước mắt) → đêm mưa trên hiên,
nhấn giữ để タヌ viết thư dọc (縦書き), giữa chừng một giọt nước mắt rơi làm nhoè mực → sáng hôm sau kéo thư trao cho
ピヨ, cái ôm chia tay → ピヨ đi xa, chạm để vẫy tay → cận cảnh タヌ và ダイフク khóc → đêm trăng 「ピヨも 同じ 月を
見てるかな」 → ピヨ ở thị trấn tuyết ngắm cùng vầng trăng.

- Giọng: `tanu_sad` = ずんだもん なみだめ, `daifuku_cry` = もち子さん 泣き, `piyo_sad` = 春日部つむぎ chậm và trầm hơn
  (giọng này chỉ có một sắc thái). `TTS_FIX` trong `gen_voices_vv.py`: 「雨が降りました」 bị đọc オリマシタ → gửi 「雨がふりました」.
- Nhạc: `gen_bgm_sad.py` → `bgm_sad.wav` (hộp nhạc La thứ, 64 BPM) và `bgm_rain.wav` (cùng giai điệu + mưa trên mái).
- Các bản nhạc này (cùng ukulele, koto, hộp nhạc, mùa đông) giờ là nhạc nền của các bài học chính: `web/public/audio/bgm/*.mp3`,
  khai báo trong `web/src/audio/themes.ts` (`BGM_FILES`); `calm` = koto, `happy` = ukulele, `tender` = hộp nhạc, `night`, `sad`, `rain`, `snow`.
- Đạo cụ (`world3.js`): `drawLetter` (viết dần theo tiến độ, vết nhoè), `drawLetterHeld`, `drawBundle` (tay nải
  furoshiki), `drawEngawa` với `overcast` (trời mưa, không trăng).

## 編む・釣る — hành động khó = 4 lớp (`crafts.html`)

1. **Thân người bằng dữ liệu keyframe** (`motions.json`, chạy bằng lõi `keyframes.ts` → `mm_core.js`): `weave_hat`, `hat_up`, `cast`,
   `wait_fish`, `reel`, `show_fish`. Mỗi key là vài thông số tư thế + `ease` (linear/in/out/inOut/back/bounce/step),
   có thể đặt trên một động tác nền (`"base": "sit"`), có sự kiện (`"emit": "release"` = thả phao). `MM.checkMotion`
   chặn thông số ngoài giới hạn: đây là định dạng để AI viết động tác mới từ một câu mô tả.
2. **Đạo cụ gắn điểm neo** (`props.js`): nón trên đùi → trên tay → bay lên đầu (thành trang phục `kasa`), cần câu ở tay.
3. **Trạng thái đạo cụ**: nón theo độ hoàn thành 0→1 (vòng rơm, chóp nón, rơm thừa), cần câu theo `rodA` / `rodBend`
   lấy từ keyframe, phao: treo → bay → nổi → bị cắn → kéo.
4. **Vật lý nhỏ**: dây câu là dây verlet (dùng lại được cho dây diều, dây phơi), cá bật theo đường cong, gợn nước, nước bắn.

Tương tác: nhấn giữ để đan (thả ra là tay dừng), chạm đúng lúc phao chìm. Dựng: `python3 build_theater.py crafts`,
giọng: `uv run python ../labs/mascot-motion/gen_voices_vv.py crafts`, ghi: `PAGE=crafts.html node record.cjs out.mp4`.

## Tay chính / tay phụ (`main` trong `motions.json`)

Như clip Veo: **tay chính vẽ trước thân, tay phụ vẽ sau thân**. Mỗi động tác (hoặc mỗi vai trong duet) ghi
`"main": "R"` hoặc `"L"` (theo phía màn hình); lõi động tác (`keyframes.ts`) đổi thành `armMain` theo hướng nhân vật đang
quay, lõi nhân vật (`cast.ts`) đổi lớp vẽ của hai tay (tay chính mang nhãn `armN` để vẽ đè lên bạn diễn). Ôm (`hug_duet`): タヌ tay
phải chính ôm phía trước ピヨ, tay trái phụ vòng sau lưng; ピヨ ngược lại (`"main": {"A": "R", "B": "L"}`).
Ôm một phía (`hug_one`): chỉ A ôm. `armLTurn` = 1 xoay người A: vai xa ra trước ngực (`MM.SHOULDER_TURNED`), tay xa đặt
lên thân B; tay gần vòng sau lưng B. `"layerOrder": "wrapA"` vẽ A (trừ tay `armN`), B, rồi tay `armN` của A. Hai tay
không rời vai và không dài ra (`maxLen` 1).
`MM.checkMotion` báo lỗi nếu `main` không phải `R`/`L`.

## タヌ Studio — chỉnh dữ liệu bằng chuột (`studio.html`)

**Hướng dẫn sử dụng từng bước (cho người soạn bài):** [`HUONG_DAN_STUDIO.md`](HUONG_DAN_STUDIO.md). MCP cho Studio (AI soạn bài, xem thử, đóng gói, xuất MP4 bằng lệnh — 12 công cụ `lesson_*` / `character_*`): hướng dẫn §9.4, thiết kế ở [`Y_TUONG_MCP_STUDIO.md`](Y_TUONG_MCP_STUDIO.md).

```bash
python3 labs/mascot-motion/studio_server.py      # mở http://127.0.0.1:8765/studio.html
```

Server chỉ nghe ở máy mình (127.0.0.1): phục vụ thư mục này, **lưu** `motions.json` / `characters.json` /
`scenes.json`, ghi **sprite sheet** vào `export/<tên>/`, mở / kiểm tra / lưu `story.json` của bài học (tab Bài học), và
chuyển câu mô tả cho **Gemini** (`GEMINI_API_KEY`).
Mở bằng server tĩnh bất kỳ thì vẫn chỉnh được; nút Lưu sẽ tải file về, AI thì dùng “Sao chép prompt”.

**Trên web** (thẻ *タヌ Studio* ở trang chính, GitHub Pages): không có server nên mọi chỉnh sửa tự lưu thành **bản nháp trong
trình duyệt** (mở lại vẫn còn; nút *Bỏ nháp* để về dữ liệu gốc), **Lưu** tải `motions.json` / `characters.json` / `scenes.json`
về máy, và **AI** chạy bằng khoá Gemini của chính người dùng (dán vào ô trong thẻ AI, gửi thẳng tới Google). Khoá mặc định
**chỉ nằm trong tab đó** (`sessionStorage`); chỉ khi tick *Nhớ trên trình duyệt này* mới vào `localStorage` — mọi trang
GitHub Pages của cùng một tài khoản dùng chung bộ nhớ này. Nên giới hạn khoá theo HTTP referrer trong Google Cloud Console.
Bảng màu trên web lấy từ `palettes.json` (sinh từ `mcp-server/palettes.py`: `python3 studio_server.py --write-palettes`).

**An toàn dữ liệu:** xoá / đổi tên một động tác thì Studio liệt kê nơi đang dùng nó (`base` của động tác khác, `scenes.json`,
kịch bản các tập `*_src.js`, `story.json` của bài học) và hỏi lại; validator báo `[Mascot Action]` khi một bài học gọi
động tác không tồn tại. **Khoá bảng màu** khi xuất dùng OKLab giống hệt `mascot_export_to_story`, và báo các nhóm màu bị gộp
(vd. má hồng + dâu + lưỡi); bảng `mascot_cast` (mọi màu renderer vẽ, sinh vào `web/src/engine/mascot/schema.json`) giữ đủ màu.

**Chuyển động** (`motions.json`)
- Dòng thời gian: hàng ◆ là các key (kéo để đổi thời điểm, nhấp đúp để thêm, Shift = không bám lưới 0,01 s),
  mỗi thông số một hàng có đường cong giá trị; kéo thước để tua; Space phát/dừng, ←/→ từng khung, K thêm key.
- Bảng key: thời điểm, kiểu chuyển (có hình đường cong), sự kiện (`emit`), mắt, miệng, thanh trượt cho từng
  thông số trong giới hạn của `MM.RANGE` (rê chuột lên tên để xem nghĩa).
- **Kéo bàn tay trên sân khấu** để đặt góc tay cho key ở đầu phát (Shift: cả độ dài tay). Khung xương: tay chính
  màu cam ★, tay phụ xám nét đứt, nhãn P/T = phải/trái màn hình.
- Bóng key (key trước xanh, key sau đỏ), lưới 320×200, 7 nền (trơn, làng, tuyết, trong nhà, sân khấu, ao, cận cảnh),
  đổi nhân vật, trang phục, hướng, cỡ.
- Động tác đôi: hai track A/B, tay chính từng vai, khoảng cách đầu (`sep`), **điểm chạm** (`contact`).
- Động tác viết bằng code (`idle`, `bow`, `wave`…) → **“→ Keyframe”**: lấy mẫu thành key để chỉnh tiếp.
- Kiểm tra trực tiếp (`MM.checkMotion` / `MM.checkDuet`) + cảnh báo: key đầu/cuối, vòng lặp bị giật.
- **AI tạo động tác**: mô tả bằng tiếng Việt / Nhật → 1–3 bản chạy song song để chọn; bản sai giới hạn được gửi lại
  cho AI sửa một lần kèm lỗi của bộ kiểm tra. “Sửa động tác đang chọn”: “nảy hơn”, “cúi chậm lại”…
- **Xuất**: sprite sheet một hàng + `meta.json` đúng định dạng `SpriteAnimator` của engine chính (pivot ở chân,
  `clips` theo tên động tác, `facing: "right"`), kèm `preview.gif`. Nền trong suốt.
- Hoàn tác / làm lại (Ctrl+Z / Ctrl+Shift+Z), Ctrl+S lưu.

**Nhân vật** (`characters.json`): 8 động tác chạy cùng lúc trên nhân vật đang chọn. Dàn chính: đổi bảng màu.
Khách: tai (`round`, `pointy`, `long` thỏ, `eyes` ếch, `none`), đuôi, ria, sọc, nơ, chiều cao, màu; nhân bản từ
ネコ座長 / つる; **AI tạo khách** từ một câu (kiểm tra bằng `MM.checkCharacter`). Mọi trang demo đọc file này qua `MM.loadData()`.

**Cảnh** (`scenes.json`): chọn bối cảnh và núm của nó (giờ trong ngày, máy quay, đêm, mở fusuma, mở rèm), kéo
diễn viên trên lưới 320×200 (toạ độ hiện ở thanh dưới), gán động tác / trang phục / hướng, xuất ảnh PNG.

**Bài học** (`web/public/stories/<bài>/story.json`, `lesson.js`): mở một bài cinema của app chính, sửa **từng cảnh** dưới
dạng JSON (lỗi cú pháp báo dòng/cột), **Kiểm tra** và **▶ Xem thử cảnh này** ngay trong Studio.
- Kiểm tra nhanh chạy trong trình duyệt (`MM.Lesson.quickCheck`, cả trên web): id cảnh/câu trùng, kanji thiếu furigana,
  `{…|…}` trong trường chữ thường (`stamp`, `titleCard.subtitle/credit`), cue gọi người không có trong cảnh, và mọi động tác
  mascot (`pose`, `do`, `over`, `then`, `onTap`, `mascotAction`) so với thư viện **đang mở trong Studio** — đổi tên / xoá một
  động tác ở tab Chuyển động thì bài nào dùng nó báo đỏ đúng cảnh trước khi lưu. Có `studio_server.py` thì chạy thêm
  `content_validator` thật (audio, ttsHash, asset, bảng màu…) trên **bản sao tạm** (`POST /api/validate`, không ghi gì).
- Xem thử: app chính mở trong khung với `?preview=studio&scene=N` và nhận **bản đang sửa chưa lưu** qua `postMessage`
  (`web/src/utils/studioPreview.ts`: chỉ nghe khung cha, cùng origin hoặc cùng máy). Trên web ô **App** là `../../`; ở máy
  `studio_server.py` phát `web/dist` ở `/app/` (mặc định khi đã `npm run build`; `stories/` và `shared/` lấy từ thư mục bài
  nên giọng vừa tạo nghe được ngay), hoặc `cd web && npm run dev` (`http://127.0.0.1:5173/`). App không trả lời thì khung
  xem thử nói lý do thay cho biểu tượng lỗi của trình duyệt.
- **Động tác theo câu**: dưới mỗi câu, chọn ai + (sau bao nhiêu giây) + động tác → cue `{ "line": i, "people": [{ "who",
  "do" }] }`, hiện thành chip có ✕; ↑ / ↓ / ✕ trên câu mang theo mọi thứ gắn với câu đó: động tác (`cues[].line`), mẹo
  ngữ pháp (`tips[].after`) và nhãn (`labels[].afterLine`) — xoá câu thì mẹo của nó hiện sau câu trước, nhãn hiện từ câu
  kế. Động tác có sự kiện tự phát tiếng (ôm → ding, thả phao / thổi → whoosh, nhặt → pop, nhai → chomp), ghi vào MP4 đúng lúc.
- **Cách đọc** (`ttsText`, hiện dưới câu có nó — vd. tên 兵十 viết kana ひょうじゅう): VOICEVOX đọc theo ô này. Sửa chữ của
  câu thì `jaPlain` đổi theo, clip cũ thành **♪ cũ** (xem thử phát không tiếng) và ô cách đọc báo đỏ `[ttsText]`: sửa cách
  đọc cho câu mới, hoặc xoá trống để đọc theo chữ; bấm 🔊 khi chưa sửa thì Studio hỏi (OK = bỏ cách đọc cũ), không bao
  giờ gửi cách đọc của câu cũ cho VOICEVOX. Câu nhớ cách đọc làm cho chữ nào (`ttsFor`): **Lưu** khi chữ đã đổi vẫn được,
  nhưng giọng cũ bị gỡ khỏi câu (thanh trạng thái báo "gỡ giọng cũ của N câu"), nên mở lại bài không bao giờ phát câu cũ
  dưới phụ đề mới — sửa cách đọc rồi bấm 🔊 để có giọng mới.
- **Nháp** (trong trình duyệt, theo từng bài **và từng tab**): hai tab sửa cùng một bài giữ hai bản nháp riêng, không đè
  nhau; mở lại bài có nhiều nháp thì Studio liệt kê từng bản (giờ sửa, câu đã đổi) để chọn bản khôi phục, mở bản đã lưu,
  hoặc bỏ cả. Khôi phục nháp của tab khác, hay "Mở bản trên đĩa (giữ các nháp)", không mất nháp của tab này: nó nằm
  yên chỗ cũ ("bản trước của tab này"), tab ghi các sửa đổi mới vào một nháp khác; phần tab kia gõ thêm trong lúc đang
  chọn vẫn còn. Bộ nhớ trình duyệt đầy thì Studio báo không giữ được nháp, và không ghi đè bản nào; khi đó chuyển sang
  bài khác (hay đóng tab trên web) với sửa đổi chưa lưu thì Studio **hỏi trước** — Huỷ là ở lại bài để Lưu / Tải
  story.json. Mỗi tab chỉ xoá nháp do chính nó ghi (hoặc đã khôi phục), hay nháp người soạn chọn bỏ. Chữ gõ trong lúc
  đang mở bài khác vẫn vào nháp của bài cũ trước khi màn hình đổi sang bài mới. Nháp nhớ nó được làm trên
  `story.json` nào: khôi phục nháp cũ hơn bản trên đĩa (dù khôi phục lần thứ hai, sau một lần Lưu đã huỷ) thì Lưu luôn
  hỏi trước khi ghi đè phần tab / cửa sổ khác đã lưu, và liệt kê chỗ sẽ đổi trên đĩa. Nháp nhớ
  clip nào làm cho chữ nào, nên khôi phục nháp không làm sống lại clip của chữ cũ. Lưu, Kiểm tra, 🔊, 📦 trả lời muộn sau
  khi đã mở bài khác (hay mở lại bài này) thì bị bỏ qua, chỉ báo ở thanh trạng thái — không hộp thoại, không đè nội dung
  bài đang mở; kết quả Kiểm tra luôn gắn với đúng nội dung đã gửi (sửa trong lúc chờ → "kết quả cũ").
- Màn hình điện thoại (390 px): thanh trên cùng gói lại, nút **Lưu** luôn ở đó (trong tab Bài học nó lưu bài).
- **Ghi công** (cột trái, dưới danh sách cảnh): Tác giả / Giấy phép / Nguồn → `story.author` / `story.license` /
  `story.source`; đi vào gói bài, `CREDITS.md` và MP4. Giọng tự ghi `VOICEVOX:<nhân vật>` theo giọng từng câu.
- **Đạo diễn** (dưới Ghi công): Phong cách → `story.direction` (cỡ cảnh từng câu, chuyển cảnh, nhịp chuyển động theo
  preset của `web/src/engine/direction/`), Vào cảnh này → `scene.transition` của cảnh đang chọn.
- **📦 Xuất gói** (cần `studio_server.py`, `POST /api/story/package`): `<bài>.lesson.zip` của **bản đang sửa** (lưu hay
  chưa) — `manifest.json` (sha256 từng file, ghi công, giấy phép), `CREDITS.md`, `story.json`, mọi file giọng / hình bài
  dùng, và các động tác / khách mời bài dùng đúng như trong Studio lúc đó (sửa chưa lưu cũng vào: `story.mascotMotions`). Câu đã đổi chữ mà chưa tạo giọng lại thì hỏi trước (trong gói câu đó không có giọng); còn lỗi `content_validator`
  thì hỏi trước khi xuất. Mở gói trên trang chủ bằng **📦 Mở gói bài** (không cần server), xuất MP4 bằng
  `exporter --package`.
- **Lưu bài** (Ctrl+S): qua server thì kiểm tra rồi ghi `story.json` giữ nguyên thụt lề của file (còn lỗi thì hỏi lại);
  trên web thì tải `story.json` về. Sau khi lưu, server chỉ xoá clip Studio mà **bản đã lưu trước đó** dùng và bản mới bỏ
  — clip vừa tạo cho nháp của tab / cửa sổ khác (chưa lưu) không bị xoá. Bài sinh từ script (`art-src/<bài>/build_story.py`, vd. お月見) có ghi chú vàng: thử ở
  đây được nhưng phải chép thay đổi vào script, vì lần build sau ghi đè file.

### Tham khảo các công cụ tương tự

| Công cụ | Lấy ý gì |
| :-- | :-- |
| [Theatre.js](https://github.com/theatre-js/theatre) (`@theatre/studio` + `@theatre/core`) | tách *studio* (chỉnh, chỉ dùng lúc làm) khỏi *core* (phát dữ liệu): ở đây `studio.html` sửa JSON, các trang demo chỉ đọc |
| [Motion Canvas](https://github.com/motion-canvas/motion-canvas) | xem trước trực tiếp cạnh dữ liệu/mã, dòng thời gian để tua |
| [Apple Keyframer](https://arxiv.org/abs/2402.06071) | LLM viết dữ liệu hoạt hình, **nhiều bản song song** để chọn, rồi chỉnh tay từng giá trị |
| [AnimatedDrawings](https://github.com/facebookresearch/AnimatedDrawings) (Meta) | tách cấu hình *nhân vật* / *chuyển động* / *ánh xạ*: một động tác chạy cho mọi nhân vật |
| [Universal LPC Spritesheet Generator](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator) | ghép nhân vật từ lựa chọn rồi xuất sprite sheet + JSON |
| [Stretchy Studio](https://github.com/MangoLion/stretchystudio) | trình rig 2D chạy trên trình duyệt, xuất JSON cho engine khác |

Khác biệt chính: các công cụ trên chỉnh **ảnh đã vẽ** (lưới, xương gắn ảnh); ở đây nhân vật được vẽ lại từ hình khối
mỗi khung, nên một động tác (kể cả do AI viết) chạy ngay trên mọi nhân vật, phóng to vẫn nét, và bộ kiểm tra
biết rõ giới hạn của từng khớp.

## お月見 trên engine chính — dàn mascot trong bài học

Tập お月見 đã có bản **bài học** `web/public/stories/tsukimi` (dựng bằng `art-src/tsukimi/build_story.py`): cùng kịch bản,
cùng giọng VOICEVOX (clip của `audio/tsukimi.json` → MP3, `ttsHash` theo `tts_spec`), cùng bối cảnh — `world.js` / `world3.js`
được engine chính nạp **nguyên văn** (`web/src/engine/proc/labsWorlds.ts`), dàn nhân vật vẽ bằng **chính** lõi mà Studio nạp
(`web/src/engine/mascot/` → `mm_core.js`; `web/tests/mascot_golden.test.mjs`, `mascot_parity.test.mjs`) và mọi động tác của `motions.json` có sẵn trong mọi bài học.
Vì vậy:

- `world*.js` phải là hàm thuần của (thời gian, trạng thái) — không `Math.random`, không đọc đồng hồ — vì video xuất từ bài
  học phải tất định.
- Lõi mascot chỉ có một nơi: sửa `web/src/engine/mascot/*.ts`, chạy `cd web && npm run gen:labs-core` rồi `npm test`
  (`mm_core.js` cũ → test báo; nét vẽ đổi → test golden báo; `UPDATE_GOLDEN=1` chỉ khi cố ý đổi).
- Động tác mới trong Studio (lưu vào `motions.json`) dùng được trong `story.json` bằng `{"who": "tanu", "do": "<tên>"}`.


## Trao đổi động tác với AI khác — thẻ động tác (`tanu-motion/1`)

Một động tác của `motions.json` có thể đưa cho **bất kỳ AI nào** (ChatGPT, Claude, Gemini…) hoặc một người sửa, rồi nhập lại
có kiểm tra. Thẻ là một JSON tự giải thích: `motion` (đúng mục của motions.json), `timeline` (từng key bằng lời: "t=0.18 ·
ease back · R arm 2.85 (straight up)…"), `guide` (mọi thông số kèm giới hạn và ý nghĩa, mắt / miệng / ease / động tác nền,
quy tắc, số đo cơ thể từng nhân vật), và `motion.checks` — **điều động tác phải làm**, kiểm trên nhân vật đã vẽ:

```json
{ "at": [0.4, 0.6], "expect": "handR.y > mouth.y", "why": "giơ tay qua miệng" }
{ "at": "end", "expect": "hop == 0" }      { "at": "all", "any": true, "expect": "eyes == happy" }
```
Toạ độ theo đơn vị thân tính từ bàn chân (x về phía nhìn, y lên trên; nhân vật cao ~34). Mốc: `handR handL top mouth eyeL
eyeR shR shL feet`, mọi thông số tư thế, `gap` (động tác đôi). Tay rất ngắn: giơ cao nhất cũng chỉ tới ngang mắt.

- **Studio** (thẻ *Trao đổi với AI khác*): *Xuất thẻ cho AI* tải `<tên>.motion.json`, `<tên>.frames.png` (nhân vật ở các mốc
  thời gian, cho AI đọc ảnh) và `<tên>.prompt.md` (đã chép sẵn); dán thẻ AI trả về → *Kiểm tra & so sánh* (giới hạn, vòng lặp
  không giật, từng `check`, khác biệt từng key) → *Áp dụng*. Các `checks` của động tác đang chọn hiện ở thẻ *Kiểm tra*.
- **AI trong Studio** cũng viết `checks` cho động tác nó tạo; cái gì không đạt được gửi lại cho AI sửa, tối đa 3 vòng.
- **Dòng lệnh** (cùng mã `motioncard.js`):
  ```bash
  node labs/mascot-motion/motion_card.mjs export count_up --out /tmp/cards --request "giơ tay cao hơn"
  node labs/mascot-motion/motion_card.mjs check  /tmp/cards/count_up.motion.json
  node labs/mascot-motion/motion_card.mjs import /tmp/cards/count_up.motion.json     # từ chối khi còn ✗ (trừ --force)
  ```
- **MCP** cho agent: `mascot_export_motion` / `mascot_import_motion`.

Xuất sprite sheet giờ kèm `aseprite.json` (mảng `frames` + `meta.frameTags`, đọc được bằng Aseprite / Phaser / Godot); trên
web mọi file nằm trong **một** `.zip`.
