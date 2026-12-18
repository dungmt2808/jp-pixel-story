# Nguồn, ghi công và quyền phân phối

`LICENSE` (MIT) chỉ áp dụng cho **mã nguồn** của repo. Media và nội dung bài học có nguồn và quyền riêng, ghi theo
từng nhóm dưới đây. Khi phát hành bài, gói bài (`.lesson.zip`) hay video MP4, giữ phần ghi công của nhóm tương ứng.

Mỗi gói bài tự mang ghi công của nó (`manifest.json` → `credits`, và `CREDITS.md` trong gói, do
`mcp-server/lesson_package.py` tạo); app hiện dòng **Giọng đọc: VOICEVOX:…** dưới khung chơi; MP4 do exporter xuất có
cùng ghi công trong metadata (`title` / `artist` / `comment` / `copyright`) và tệp `<video>.credits.txt`.

| Nhóm | Ở đâu | Nguồn | Ghi công khi phát hành | Quyền phân phối |
|---|---|---|---|---|
| Mã nguồn | `web/`, `exporter/`, `mcp-server/`, `labs/`, script trong `art-src/` | jp-pixel-story | `jp-pixel-story (MIT)` | MIT (`LICENSE`) |
| Dàn mascot, cảnh `set:*`, động tác | vẽ bằng mã (`labs/mascot-motion/*.js`, `web/src/engine/`) | jp-pixel-story | như mã nguồn | MIT |
| Nhạc nền và hiệu ứng (chiptune, koto, ukulele, hộp nhạc, nhịp jersey club `club.mp3`) | tổng hợp bằng mã: `web/scripts/audio_synth.mjs` → `web/public/audio/`; `labs/mascot-motion/gen_sfx*.py`, `gen_bgm_*.py` (không dùng mẫu âm thanh của ai) | jp-pixel-story | như mã nguồn | MIT |
| Bài hát gốc 「ようびの うた」 (lời, giai điệu, phối khí) | `art-src/youbi-uta/song.py` → `web/public/stories/youbi-uta/audio/song_*.mp3` | jp-pixel-story — sáng tác mới; giọng hát VOICEVOX (giọng **hát** của ずんだもん, 春日部つむぎ, もち子さん), nhạc đệm tổng hợp bằng numpy (không dùng mẫu âm thanh của ai) | `jp-pixel-story` + `VOICEVOX:<nhân vật>` cho mỗi giọng hát | lời, giai điệu, nhạc đệm theo giấy phép của bài (`story.license`: CC BY 4.0); giọng hát theo điều khoản VOICEVOX và từng nhân vật như giọng đọc |
| Bài hát gốc 「だんごの かぞえうた」 (lời, giai điệu, phối khí) trong bài `nichiyoubi-mura` | bản nhạc (`songScore` của dòng hát, `mcp-server/song_maker.py`) → `web/public/stories/nichiyoubi-mura/audio/l49-*.mp3` | jp-pixel-story — sáng tác mới; giọng hát VOICEVOX (giọng **hát** của ずんだもん, 春日部つむぎ, 冥鳴ひまり, もち子さん), nhạc đệm ukulele tổng hợp bằng numpy | `jp-pixel-story` + `VOICEVOX:<nhân vật>` cho mỗi giọng hát | như 「ようびの うた」: CC BY 4.0 (`story.license`); giọng hát theo điều khoản VOICEVOX |
| Bài hát gốc 「おだいじにの うた」 (lời, giai điệu, phối khí) trong bài `yuki-omimai` | bản nhạc (`songScore` của dòng hát, ♪ Bài hát của タヌ Studio → `mcp-server/song_maker.py`) → `web/public/stories/yuki-omimai/audio/l28-*.mp3` | jp-pixel-story — sáng tác mới; giọng hát VOICEVOX (giọng **hát** của 春日部つむぎ, もち子さん), nhạc đệm `lullaby` tổng hợp bằng numpy | `jp-pixel-story` + `VOICEVOX:<nhân vật>` cho mỗi giọng hát | như 「ようびの うた」: CC BY 4.0 (`story.license`); giọng hát theo điều khoản VOICEVOX |
| Bài hát gốc 「つりの うた」 (lời, giai điệu, phối khí) trong bài `ike-tsuri-taikai` | bản nhạc (`songScore` của dòng hát, `song_check` → `lesson_song`) → `web/public/stories/ike-tsuri-taikai/audio/l18-*.mp3` | jp-pixel-story — sáng tác mới; giọng hát VOICEVOX (giọng **hát** của ずんだもん, 春日部つむぎ), nhạc đệm ukulele tổng hợp bằng numpy | `jp-pixel-story` + `VOICEVOX:<nhân vật>` cho mỗi giọng hát | như 「ようびの うた」: CC BY 4.0 (`story.license`); giọng hát theo điều khoản VOICEVOX |
| Điệu nhảy (`dance_wassup`, `sing_sway`, `labs/mascot-motion/dances.mjs`) | động tác viết theo phách | jp-pixel-story — động tác tự biên, chỉ lấy *tinh thần* trend "wassup" 2026, không chép vũ đạo hay nhạc của ai | như mã nguồn | MIT. Nhạc trend **không** có trong repo hay video xuất ra: đăng TikTok thì chọn âm thanh trong app (bản `--voice-only` chỉ có giọng) |
| Giọng đọc | `web/public/stories/*/audio/`, `labs/mascot-motion/audio/vv_*` | [VOICEVOX](https://voicevox.hiroshiba.jp/) (máy tổng hợp giọng chạy trên máy) | **`VOICEVOX:<tên nhân vật>`** cho mỗi giọng (bảng dưới) | theo điều khoản phần mềm VOICEVOX **và điều khoản riêng của từng nhân vật** (thương mại, nội dung nhạy cảm…: xem trang của nhân vật) |
| Hình pixel của bài (nền, nhân vật, đồ vật) | `web/public/stories/*/assets/`, `web/public/shared/` | vẽ bằng AI tạo ảnh rồi xử lý pixel bằng Mini-PixelLab (`mcp-server/pixel_*.py`); nguồn và từng bước ở `provenance.json` cạnh ảnh (ảnh lấy từ PixelLab API: `art-src/<bài>/pixellab/*.source.json`, và `raw_source` trong provenance) | `jp-pixel-story pixel art` | do chủ repo phát hành cùng app; điều khoản của dịch vụ AI đã dùng áp dụng cho ảnh gốc — **chủ repo cần xác nhận** trước khi cho dùng lại ngoài app |
| Phông chữ | Google Fonts (`web/index.html`); `labs/mascot-motion/fonts/` | Be Vietnam Pro, DotGothic16, Noto Sans JP, Shippori Mincho, Press Start 2P, VT323, JetBrains Mono | tên phông | SIL Open Font License 1.1 (bản OFL kèm phông trong `labs/mascot-motion/fonts/`) |
| Truyện dân gian Nhật (かさじぞう, おむすびころりん, つるの恩返し…) | `web/public/stories/*/story.json` | truyện dân gian, kể lại bằng lời của jp-pixel-story | `jp-pixel-story` | phạm vi công cộng (cốt truyện); lời kể như mã nguồn |
| ごんぎつね | `web/public/stories/gongitsune/` | 新美南吉 (1913–1943), kể lại rút gọn | `新美南吉「ごんぎつね」` | nguyên tác đã thuộc phạm vi công cộng ở Nhật; bản kể lại như trên |
| Bài chuyển thể từ đề JLPT (`jlpt-n4-*`: đọc hiểu, từ vựng – ngữ pháp, bài `story.json` "Chuyển thể bài đọc thật") | `web/public/stories/jlpt-*` | đề thi JLPT các kỳ | `JLPT (JEES / The Japan Foundation)` | **không thuộc MIT** — bản quyền đề thi thuộc JEES và Japan Foundation; chỉ dùng để học. Phát hành lại cần chủ repo tự xác nhận quyền |
| Âm thanh nghe hiểu JLPT (`jlpt-*-choukai/audio/`) | cắt từ bản ghi âm gốc phòng thi (`audioSourceNote` trong `choukai.json`) | JEES / The Japan Foundation | `JLPT (JEES / The Japan Foundation)` | **không thuộc MIT**, như trên |
| Bài do người dùng làm trong タヌ Studio | gói `.lesson.zip`, `web/public/stories/<id>/` | tác giả bài | `story.author` (+ giọng VOICEVOX) — ô **Ghi công** của Studio | tác giả giữ quyền nội dung; ghi giấy phép vào ô Giấy phép (`story.license`) nếu muốn cho dùng lại |

## Giọng VOICEVOX đang dùng

Mã style (`speakerId`) → nhân vật: `web/src/data/voicevox_characters.json` — một bảng cho app, gói bài và
`content_validator` (`[Credit]`: một `speakerId` không có trong bảng thì bài không qua kiểm tra, vì không ghi công được).

| Ghi công | Style (speakerId) | Số bài dùng |
|---|---|---|
| VOICEVOX:青山龍星 | ノーマル (13), しっとり (84) | 19 |
| VOICEVOX:玄野武宏 | ノーマル (11), 悲しみ (41) | 13 |
| VOICEVOX:小夜/SAYO | ノーマル (46) | 12 |
| VOICEVOX:WhiteCUL | ノーマル (23), かなしい (25) | 8 |
| VOICEVOX:春日部つむぎ | ノーマル (8); hát: ノーマル (3008) | 6 + tập mascot |
| VOICEVOX:No.7 | 読み聞かせ (31) | 3 |
| VOICEVOX:もち子さん | ノーマル (20), のんびり (80), 泣き (77); hát: のんびり (3080) | 5 + tập mascot |
| VOICEVOX:ちび式じい | ノーマル (42) | 2 + tập mascot |
| VOICEVOX:白上虎太郎 | ふつう (12) | 2 |
| VOICEVOX:ずんだもん | ノーマル (3), なみだめ (76); hát: ノーマル (3003) | 3 + tập mascot |
| VOICEVOX:四国めたん | ノーマル (2) | 1 |
| VOICEVOX:剣崎雌雄 | ノーマル (21) | 1 |
| VOICEVOX:雀松朱司 | ノーマル (52) | 1 |
| VOICEVOX:麒ヶ島宗麟 | ノーマル (53) | 1 |
| VOICEVOX:冥鳴ひまり | ノーマル (14) | tập mascot (`labs/mascot-motion`) |
| VOICEVOX:猫使アル | おちつき (56), うきうき (57) | 1 + tập mascot (`labs/mascot-motion`) |

Giọng hát (style 3000–3085) nằm cùng bảng: một dòng hát ghi `speakerId` của giọng chính và `singers` của những người
hát cùng (`{ "tanu": 3003 }`), nên app, gói bài và MP4 ghi công cả họ. Style 6000 (波音リツ) chỉ là "giáo viên" của
API hát — nó biến nốt nhạc thành cao độ và nhịp âm vị; giọng của nó **không** có trong tệp âm thanh.

## Việc chủ repo nên tự xác nhận

Phần dưới là ghi chú, không phải tư vấn pháp lý:

- Điều khoản riêng của từng nhân vật VOICEVOX trong bảng trên (một số nhân vật có điều kiện riêng cho dùng thương mại).
- Bài hát 「ようびの うた」: có cần ghi thêm `VOICEVOX:波音リツ` (mô hình "giáo viên" của API hát, style 6000) không, và
  giấy phép CC BY 4.0 đặt cho bài (`story.license`) có đúng ý chủ repo không.
- Đề JLPT và bản ghi âm nghe hiểu: quyền phát hành lại trên trang công khai.
- Điều khoản của dịch vụ AI tạo ảnh đã dùng cho hình gốc của bài.
