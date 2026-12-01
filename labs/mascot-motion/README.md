# ころころ村 — prototype chuyển động với dàn mascot cố định

Bản thử (không deploy, không nằm trong `web/`) cho hướng **một bộ nhân vật cố định, chuyển động nhiều, nền
chuyển động, nhiều tương tác**. Mọi thứ vẽ bằng code nên không tốn lượt tạo ảnh/clip.

- `index.html`: tự chạy, có con trỏ ảo chơi các tương tác.
- `index.html?interactive=1`: bạn tự chơi (chạm cây, kéo quả hồng, chạm các bạn).
- `node record.cjs out.mp4`: xuất MP4 30 fps theo đồng hồ ảo (tất định như `exporter/`), kèm tiếng.
- `node record.cjs --sample <dir> 2`: mỗi 2 giây chụp một khung để duyệt nhanh.

Mở `index.html` cần một web server tĩnh (font và `audio/manifest.json` tải qua HTTP), ví dụ
`python3 -m http.server -d labs/mascot-motion 8000`.

## Vì sao dàn mascot cố định giải quyết được "ít chuyển động"

| Hiện tại (mỗi truyện nhân vật mới) | Mascot cố định, vẽ lại mỗi khung |
| :-- | :-- |
| mỗi tư thế = 1 ảnh/clip AI, phải đo cỡ, khóa màu | tư thế là **số** (co giãn, nghiêng, tay, chân, đuôi…): vô hạn tư thế, không tốn lượt |
| đổi tư thế = cắt cứng | mọi tư thế **trộn mượt** 0,16 s (các thông số là số nên nội suy được) |
| phóng to = pixel to | cận cảnh vẽ lại ở cỡ ×3: vẫn viền 2 px, mắt có điểm sáng (cùng nhân vật) |
| miệng lặp `[1,0]` | khẩu hình theo nguyên âm của câu + độ to của tiếng (với VOICEVOX: theo mora thật) |
| làm lại cho mỗi truyện | **thư viện hành động dùng mãi**: mỗi tập mới chỉ cần nền + đạo cụ |

## Cấu trúc

- `mascots.js`: 3 mascot gốc (タヌ tanuki, ピヨ gà con, ダイフク bánh daifuku dâu) dựng từ hình elip / viên nang /
  đa giác. Mỗi khung: tính tư thế → **raster lại thành pixel** (đổ bóng 2 tông, viền ngoài + viền chỗ chồng nhau,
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

1. Port `mascots.js` thành `web/src/engine/mascot/cast.ts` (giống `stackchan.ts`): `people` kind `"mascot:<key>"`,
   `cues` gọi hành động (`{"at": ..., "who": "tanu", "do": "bow"}`), `actors` cận cảnh dùng cùng nhân vật ×3.
2. Khẩu hình lấy từ `audio_query` của VOICEVOX (mora + độ dài thật) khi `voicevox_generate_story_audio` chạy.
3. Thiết kế nhân vật: vẽ concept bằng AI (STYLE-v2), rồi dịch sang hình khối trong `mascots.js`
   (mỗi nhân vật ~15 khối); bảng màu khoá theo `palettes.py`.
4. Validator: kiểm tra mọi `do` có trong thư viện hành động, mascot không đè ô tương tác.

## タヌ劇場 — dàn cố định đóng vai (`theater.html`)

Trả lời câu hỏi "dàn cố định thì kể được bao nhiêu chuyện": các bạn là **diễn viên**.

- **Tủ đồ** (`MM.COSTUMES` trong `mascots.js`): `ojiisan` (áo hanten, râu, lông mày bạc, `{kasa: true}` nón rơm),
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

`theater.js` được dựng từ `theater_src.js` + các phần chung của `demo.js`: sửa hai file đó rồi `python3 build_theater.py`.
Ghi hình: `PAGE=theater.html node record.cjs tanu.mp4` (tiếng tự chuẩn hoá -16 LUFS).

## 編む・釣る — hành động khó = 4 lớp (`crafts.html`)

1. **Thân người bằng dữ liệu keyframe** (`motions.json`, chạy bằng `keyframes.js`): `weave_hat`, `hat_up`, `cast`,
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
`"main": "R"` hoặc `"L"` (theo phía màn hình); `keyframes.js` đổi thành `armMain` theo hướng nhân vật đang quay,
`mascots.js` đổi lớp vẽ của hai tay (tay chính mang nhãn `armN` để vẽ đè lên bạn diễn). Ôm (`hug_duet`): タヌ tay
phải chính ôm phía trước ピヨ, tay trái phụ vòng sau lưng; ピヨ ngược lại (`"main": {"A": "R", "B": "L"}`).
`MM.checkMotion` báo lỗi nếu `main` không phải `R`/`L`.
