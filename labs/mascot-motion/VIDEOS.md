# Video tham khảo — dàn mascot vẽ bằng code

Đây là **chuẩn để so** khi làm video mascot mới (người hay AI agent như Antigravity / Claude Code). Mỗi video được
ghi từ đúng trang HTML trong thư mục này bằng `record.cjs` (đồng hồ ảo 30 fps, tất định), nên chạy lại là ra cùng
hình. Các video **chỉ để tham khảo, không đưa lên web**; xem cả bộ bằng `gallery.html` qua một server tĩnh
(`python3 -m http.server -d labs/mascot-motion 8000` → `http://127.0.0.1:8000/gallery.html`).

Trên web (GitHub Pages) chỉ có **5 tập tương tác** (お月見, またね, タヌ劇場, ころころ村, 編む・釣る), ở mục
*Tập mascot tương tác* của trang chính → `labs/mascot-motion/<tập>.html?interactive=1`. Clip Veo, bản so sánh và
tập ngắn ぎゅっ không deploy (xem `.github/workflows/deploy-pages.yml`).

AI agent không xem được MP4 thì mở ảnh `videos/<tên>_sheet.jpg`: 12 khung cắt đều theo thời gian của cả video.

| Video | Trang | Nguồn chính | Cho thấy |
| :-- | :-- | :-- | :-- |
| `videos/korokoro_mura.mp4` | `index.html` | `demo.js`, `world.js`, `mm_core.js` | nền parallax sống, ngày → đêm, chạm / kéo-thả, người nghe phản ứng |
| `videos/tanu_gekijo_tsuru.mp4` | `theater.html` | `theater_src.js`, `world2.js`, `MM.COSTUMES` | dàn cố định đóng vai (trang phục, ぽん, khách mời), 8 giọng VOICEVOX |
| `videos/amu_tsuru.mp4` | `crafts.html` | `crafts_src.js`, `props.js`, `motions.json` | hành động khó = keyframe + đạo cụ + trạng thái đạo cụ + vật lý dây |
| `videos/gyu_hug.mp4` | `hug.html` | `hug_src.js`, `hug_duet` trong `motions.json` | chuyển động lấy từ clip Veo, tay chính trước / tay phụ sau, điểm chạm |
| `videos/gyu_hug_vs_veo.mp4` | — | (ghép) | mascot bên trái, hai clip Veo làm mẫu bên phải |
| `videos/tsukimi.mp4` | `tsukimi.html` | `tsukimi_src.js`, `world3.js` | một tập mới trọn quy trình, kéo-thả đếm đồ vật (N5) |
| `videos/matane.mp4` | `matane.html` | `matane_src.js`, `world3.js` | cảm xúc mạnh: nén khóc, nức nở, nước mắt, viết thư (N4) |

Ghi lại một video: `PAGE=tsukimi.html node record.cjs out.mp4` (trong `labs/mascot-motion`, cần `ffmpeg` và `uv`
cho bước trộn tiếng). Duyệt nhanh trước khi ghi: `PAGE=tsukimi.html node record.cjs --sample <thư mục> 1.5`.

## Thế nào là “đúng ý” (chủ repo đã duyệt qua nhiều vòng)

1. **Dàn nhân vật cố định, dễ thương, vẽ bằng code.** タヌ, ピヨ, ダイフク và khách dựng từ spec
   (`MM.makeBiped` / `MM.makeBird`, `characters.json`). Không tạo ảnh AI mới cho dàn chính mỗi tập; tư thế là số
   (`MM.BASE`, `MM.RANGE`), nên mọi tư thế trộn mượt và phóng to vẫn nét.
2. **Nhân vật luôn chuyển động.** Thở, chớp mắt, người nghe quay về người nói và gật đầu, đi có bước chân và bụi.
   Chạm đất = bóng elip mềm + vài cụm bụi tròn (`MM.groundShadow`, `MM.dustPuffs`), **không** phải một vạch ngang.
3. **Nền sống.** Nhiều lớp parallax, mây trôi, chim, cỏ đung đưa, giờ trong ngày đổi, tuyết / mưa / đom đóm.
   Ánh sáng là gradient mềm, không chấm Bayer.
4. **Nhiều tương tác, và nhân vật luôn phản ứng.** Chạm, nhấn giữ, kéo-thả; bản tự chạy có con trỏ ảo làm thay.
5. **Tay đúng khung xương.** Mọi động tác dùng cùng vai `MM.SHOULDER` (vai trái là đối xứng). Tay chính vẽ trước thân,
   tay phụ sau thân (`"main": "R" | "L"` theo phía màn hình); việc hai tay dùng `armFront`. Tay cùng màu thân với bàn
   tay tròn sẫm, đuôi khác màu tay để không đọc nhầm đuôi thành tay.
6. **Hành động khó = 4 lớp**: thân bằng keyframe (`motions.json`), đạo cụ gắn điểm neo (tay, đùi, đầu), trạng thái đạo
   cụ (tiến độ, độ cong), vật lý nhỏ (dây verlet, gợn nước). Tiếp xúc hai người (ôm): lấy nhịp từ một clip AI (Veo)
   thành động tác đôi (`tracks` A/B) + `contact`, vẽ tách lớp tay (`MM.drawDuet`).
7. **Giọng VOICEVOX local, khẩu hình theo mora** (`mcp-server/lipsync.py`). Bỏ dấu cách 分かち書き trước khi gửi TTS;
   nghe lại cách đọc qua trường `kana` của `audio_query`.
8. **Chữ trên hình**: phụ đề furigana + tiếng Việt, nhãn từ vựng có đường dẫn, thẻ tiêu đề không tràn khung, thẻ cuối.
9. **Tiếng**: hiệu ứng theo sự kiện, nhạc nền nhỏ đi khi có thoại, chuẩn hoá −16 LUFS, không hai câu thoại chồng nhau
   (kiểm tra `out.events.json`).
10. **Ghi tất định** bằng `record.cjs`; duyệt khung bằng `--sample` trước, so với `videos/*_sheet.jpg`.

## Quy trình một tập mới (như `tsukimi.html`)

1. Bối cảnh + đạo cụ mới (một file `world*.js`), thêm vào Studio (`studio.html`) để dàn cảnh trên lưới 320×200.
2. Động tác mới viết bằng dữ liệu trong `motions.json` (Studio, hoặc AI trong Studio), qua `MM.checkMotion`.
3. Kịch bản `<tập>_src.js` → `python3 build_theater.py <tập>`; mỗi câu là một `say(...)` viết thẳng.
4. Giọng: `cd mcp-server && uv run python ../labs/mascot-motion/gen_voices_vv.py <tập>` (VOICEVOX ở cổng 50021).
5. `--sample` để duyệt, rồi ghi MP4; thêm video + ảnh sheet vào `videos/` và một thẻ trong `gallery.html`.
6. Tập có tương tác thì thêm vào `MASCOT_EPISODES` trong `web/src/components/StoryLibrary.tsx` để lên web.
7. Muốn tập thành **bài học** (ふりがな / Dịch / đọc bài / quiz / Daily Dictation / xuất MP4 bằng `exporter`): port sang
   `story.json` như お月見 — `art-src/tsukimi/build_story.py` dựng truyện từ chính kịch bản, giọng và bối cảnh của tập
   (`set:village` / `set:engawa` / `set:moon_close` vẽ bằng `world*.js` của thư mục này). Sửa `world*.js` / lõi mascot
   (`web/src/engine/mascot/`, trang lab nạp bản dựng `mm_core.js`: `cd web && npm run gen:labs-core`) là sửa luôn bài học:
   chạy `cd web && npm test` (test golden giữ từng pixel của lõi đã duyệt) và `exporter` `check:all`.

## Lỗi đã gặp, đừng lặp lại

- Tay mọc từ vai bên kia, hoặc “một tay trước một tay sau” khi làm việc bằng hai tay → dùng `armFront` / `main`.
- Đuôi cùng màu tay nên nhìn như tay thứ ba.
- Tiêu đề có furigana tràn khỏi khung; nhãn lơ lửng lệch khỏi đường dẫn khi phóng to.
- Hiệu ứng chạm đất là một thanh ngang chắn chân.
- Chấm Bayer cho ánh sáng / góc tối.
- Lông mày buồn xếch xuống mũi (trông như giận): buồn là đầu trong lông mày nhướng lên (`worry`).
