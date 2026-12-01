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
