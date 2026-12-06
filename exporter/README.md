# Video Exporter & Stage E2E (`Playwright` virtual clock + `FFmpeg`)

Xuất bất kỳ bài học hoạt hình nào sang `.mp4` 960×600 (đúng 3× canvas 320×200), **tất định** và **đồng bộ tiếng–hình chính xác từng frame**.

## Cách hoạt động
1. Mở `?story=<id>&autoplay=true&record=1` với **đồng hồ ảo** của Playwright đang dừng.
2. Ở `record=1`, stage không phát audio trong trình duyệt: mỗi câu giữ đúng `durationSec` (không phụ thuộc chính sách autoplay).
3. Tua đồng hồ từng frame (1/fps giây) → chụp `.canvas-viewport` (canvas + phụ đề) → pipe vào FFmpeg.
4. Mỗi câu thoại ghi `perfMs` trên cùng đồng hồ ảo → FFmpeg đặt file MP3/WAV gốc đúng mốc thời gian.

Bản cũ quay thời gian thực: Chromium headless chặn `audio.play()` nên mỗi câu chỉ “dài” 2 giây → các câu 9–15 s bị trộn chồng lên nhau, và tiếng bị lệch sớm ~0.7 s.

## Cài đặt lần đầu
```bash
cd exporter
npm ci                            # đúng phiên bản trong package-lock.json (Playwright ghim 1.65.2, như CI)
npx playwright install chromium   # cần thêm ffmpeg trong PATH
```

## Lệnh
```bash
node export_video.mjs --story hanami-first [--fps 30] [--width 960] [--out out/x.mp4] [--url http://127.0.0.1:4173]
node export_video.mjs --story hanami-first --check   # chạy hết truyện thật nhanh, không xuất video
node export_video.mjs --story yo-hisashiburi --aspect 9:16 [--voice-only]  # video DỌC 1080×1920 (TikTok / Reels / Shorts)
npm run check:all -- --url http://127.0.0.1:4173       # mọi truyện kind=engine trong index.json
npm test                                               # unit test timeline/audio plan
npm run test:e2e -- --url http://127.0.0.1:4173        # xuất MP4 thật rồi đo lệch tiếng-hình (≤ 50 ms)
```
Không truyền `--url` thì script tự `npm run build` và mở `vite preview`.
Máy đã có Google Chrome mà chưa tải trình duyệt của Playwright: thêm `PW_CHANNEL=chrome` trước lệnh.
Có sẵn một Chromium của bản Playwright khác (môi trường cloud): `PW_EXECUTABLE=/opt/pw-browsers/chromium`.

Kết quả: `out/<id>.mp4` + `out/<id>.mp4.timeline.json` (mốc từng cảnh và từng câu thoại, cảnh báo chồng tiếng / thiếu
file / lỗi trang, phụ đề phải thu nhỏ hay bị cắt) + `out/<id>.mp4.credits.txt` + `out/<id>.mp4.description.txt` (đoạn
chữ để đăng kèm video: tên bài, bài dạy gì, ghi công — mọi giọng là `VOICEVOX:<nhân vật>` —, hashtag). Trong lúc bài
chạy không có dòng ghi công nào trên hình: video kết thúc bằng **thẻ ghi công** 4 giây (giọng đọc, tác giả, giấy phép;
`--credits-sec N` đổi độ dài, `--no-end-credits` bỏ thẻ). Phụ đề có chiều cao cố định: câu dài được chia 2–3 trang (cắt ở
dấu câu, đổi trang ở chỗ giọng ngắt hơi: `web/src/engine/captionPages.ts`), trang vẫn dài thì chữ tự thu nhỏ (đến ×0.6);
vẫn không vừa, hay nút TIẾP TỤC / ghi chú nằm ngoài khung hình, thì lần xuất (và `--check`) báo lỗi kèm giây. Khung đầu
tiên đã có sân khấu (ảnh bìa mà các nền tảng hay lấy). タヌ Studio có nút **🎬 Xuất video** làm việc này từ bản đang sửa. Nhạc nền chiptune được dựng lại bằng chính bộ tổng hợp của app
(`web/scripts/audio_synth.mjs`) và trộn cùng giọng đọc, hiệu ứng; `--voice-only` chỉ giữ giọng (đo đồng bộ, lồng tiếng).

## Video dọc 9:16 (TikTok / Reels / Shorts)

`--aspect 9:16` quay trình phát dạng điện thoại (`?aspect=9:16` của app, `web/src/engine/portrait.ts`): tên bài trên cùng,
khung sân khấu, phụ đề JA + VI **dưới** khung, dưới cùng để trống (chỗ chữ mô tả và nút của TikTok / Reels). Nút TIẾP
TỤC và ghi chú nằm trong phần sân khấu đang thấy, không bị cắt khi cảnh phóng to. Mỗi cảnh tự cắt một
vùng của sân khấu 320×200 quanh các nhân vật (đủ đầu và chân, mỗi điểm ảnh của sân khấu là số nguyên điểm ảnh video,
cảnh có trò chơi / thẻ tiêu đề / không có ai thì hiện cả sân khấu); cảnh muốn khác thì ghi `portrait: { x, w, y }`
(`story-schema.md`). Phụ đề kết thúc ở ~85% chiều cao: chữ mô tả và nút của app không che chân nhân vật hay phụ đề.
`--width` là bề rộng video (mặc định 1080; 720 → 720×1280).

Nhảy theo trend: cảnh có `bgm: "club"` (nhịp 140 BPM tự tổng hợp) và nhân vật `pose: "dance_wassup"` thì nhạc và điệu
nhảy cùng bắt đầu với cảnh, nên đúng phách suốt cảnh. Muốn dùng âm thanh trend của TikTok: xuất thêm bản `--voice-only`
(chỉ giọng, không nhạc) rồi chọn âm thanh trong app TikTok — nhạc có bản quyền không nằm trong video hay repo. Bài mẫu:
`yo-hisashiburi` (よっ、久しぶり！).

## Gói bài `.lesson.zip` → MP4
```bash
node export_video.mjs --package e2e-goi-bai.lesson.zip [--url http://127.0.0.1:4173] [--out out/x.mp4]
```
- Gói (từ タヌ Studio **📦 Xuất gói**, hoặc `cd mcp-server && uv run python lesson_package.py build <id>`) được kiểm tra
  như app kiểm tra (định dạng, đường dẫn, sha256 từng file, media bài dùng phải có trong gói), rồi giao cho trang qua
  `?package=` — site chỉ cần bản build, **không cần có bài đó**; giọng đọc trộn từ chính các file trong gói.
- Ghi công đi vào MP4: metadata `title` / `artist` (`VOICEVOX:<nhân vật>`, …) / `comment` / `copyright` (giấy phép nội
  dung của bài) và tệp `<mp4>.credits.txt`; `timeline.json` có `package` (tên, sha256) và `credits`.

## Kiểm thử E2E
```bash
cd web && npm run build:site && cd ../exporter         # site như trên GitHub Pages (app + labs/, WAV → MP3)
npm run test:site      # trang chủ dưới /jp-pixel-story/ không thiếu file; "Mở Studio" mở タヌ Studio; vite preview phục vụ labs/
npm run test:package   # bản nháp trong Studio (+ động tác sửa chưa lưu) → 📦 gói → trình duyệt sạch chơi hết (chuột + cảm ứng), Nghe chép của gói → MP4 từ gói
npm run test:studio && npm run test:authoring && npm run test:props   # タヌ Studio: sửa động tác, soạn bài mới, ôm + thả phao → MP4
npm run test:media     # タヌ Studio ♪ Bài hát (kiểm tra, hát thử, hát vào bài, hát lại từ bản nhạc đã lưu) + 🎬 video dọc của bản đang sửa
npm run test:drafts    # タヌ Studio không mất / lẫn bản soạn: 2 tab một bài (nháp riêng, chọn bản khôi phục), chữ gõ lúc đổi bài, lưu / kiểm tra trả lời muộn, ttsText, nháp + clip, lưu chữ mới thì gỡ giọng cũ, nháp khôi phục hai lần vẫn hỏi trước khi ghi đè, bộ nhớ đầy thì hỏi trước khi đổi bài, bài id "constructor"
```
`test:package` so MP4 làm từ gói với MP4 làm từ thư mục bài của Studio: cùng mốc cảnh và mốc câu, khung hình bằng nhau
ở các cue quan trọng (đầu mỗi cảnh, mỗi câu, lúc thắng trò chơi, khoá ôm — có tim), mỗi câu bắt đầu nói lệch ≤ 50 ms.
