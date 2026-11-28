# おむすびころりん — kịch bản (bản nháp v1)

> **Truyện mới đầu tiên theo style v2** (`art-src/STYLE-v2.md`). Dữ liệu chạy được nằm ở
> [`story.draft.json`](./story.draft.json) (schema cinema, đầy đủ lời thoại, tương tác, mẹo StackChan, bài đọc,
> từ vựng, ngữ pháp, quiz). File này là bản đọc để duyệt; **sửa nội dung thì sửa JSON**.
> Chưa đặt vào `web/public/stories/` vì chưa có tranh và âm thanh (thư mục đăng ký mà thiếu file thì CI fail).

## Tổng quan

| | |
| :--- | :--- |
| Thể loại | Cổ tích Nhật (dân gian, không bản quyền) · JLPT N4 · engine `cinema` |
| Độ dài | **11 cảnh · 36 câu thoại · 7 tương tác** — ước tính **~5 phút** (đo theo tốc độ đọc thật của 笠地蔵; đo lại khi có âm thanh) |
| Ngữ pháp N4 (6) | 〜てしまう · 〜たら · 〜てみる · 〜ながら · 〜てくれる / 〜てもらう · 〜たがる — **không trùng** 5 mẫu của 笠地蔵 (〜てくる, 〜のに, 〜てあげる, 〜かわりに, 〜ようになる); 〜てくれる/〜てもらう nối tiếp 〜てあげる của 笠地蔵 thành bộ cho–nhận |
| Từ vựng (12) | おむすび · 転がる · 穴 · 落ちる / 落とす (cặp tự–tha động từ) · 聞こえる · お餅 · お礼 · おみやげ · 小判 · 欲ばり · まっくら |
| Bài đọc | 4 chương · 15 câu · 6 câu quiz · Daily Dictation tự sinh từ lời thoại |
| Thông điệp | Lòng tốt được đáp lại; tham lam thì mất cả — kể nhẹ nhàng cho thiếu nhi (ông hàng xóm chỉ bị lấm lem đất và về tay không) |

### Mạch truyện (một câu mỗi cảnh)

| # | Cảnh | Chuyện gì xảy ra | Ngữ pháp | Tương tác |
| :-: | :--- | :--- | :--- | :--- |
| 0 | `intro` | Màn mở đầu: hai ông bà chăm chỉ sống dưới chân núi. | — | — |
| 1 | `make_omusubi` | Bà nắm ba nắm cơm; ông vẫy tay ra cửa「いってきます」. | — | GIỮ |
| 2 | `lunch_roll` | Trưa trên núi, ông mở gói cơm — một nắm tuột tay lăn xuống dốc, rơi vào hang. | 〜てしまう | CHẠM |
| 3 | `song_from_hole` | Ông áp tai vào hang: tiếng hát「おむすびころりん すっとんとん」; ô tưởng tượng hé lộ bầy chuột nhảy múa. | 〜たら (phát hiện) | CHẠM |
| 4 | `more_omusubi` | Ông thả nốt hai nắm cơm, nghe hát tiếp, cúi gần hơn… trượt chân rơi xuống hang. | 〜てみる | KÉO |
| 5 | `mouse_house` | Nhà chuột: chào đón, vừa hát vừa giã bánh mochi; tặng ông hộp quà mang về. | 〜ながら · 〜てくれる | BẤM THEO NHỊP ⭐ mới |
| 6 | `open_box` | Về nhà, ông bà mở hộp: đầy tiền vàng 小判; hai ông bà cúi chào về phía núi. | 〜てもらう | TRƯỢT |
| 7 | `greedy_neighbor` | Ông hàng xóm tham lam nghe chuyện, thèm vàng; cắt cảnh lên núi nhét cơm vào hang rồi nhảy xuống. | 〜たがる | — |
| 8 | `cat_cry` | Ông hàng xóm giả tiếng mèo「ニャーオ」để dọa chuột lấy hết vàng — chuột chạy, đèn tắt. | 〜たら (nếu) | — |
| 9 | `in_the_dark` | Bóng tối: bò tìm lối ra (vách đất, hòm vàng trống trơn, ánh sáng) — về tay không. | bonus 〜ずに | CHẠM |
| 10 | `outro` | Ông bà bên bếp: tấm lòng tốt là báu vật; StackChan tổng kết. | ôn tập | — |

## Kịch bản từng cảnh

Ký hiệu: `bg:` ảnh nền · `light` màu ánh sáng · *busts* = chân dung bán thân hai bên (cảnh đối thoại) ·
*người* = nhân vật toàn thân diễn bằng tư thế (`people`, sheet `kind: "poses"`) · toạ độ trong khung 320×200,
**tạm thời** — đo lại trên lưới khi có ảnh nền (quy tắc #5 AGENTS.md).

### 0. `intro` — おむすびころりん
`bg:hut_kitchen`· light `morning`· bgm `calm`  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o01` | ナレーター | むかしむかし、ある山（やま）のふもとに、働（はたら）き者（もの）のおじいさんとおばあさんが住（す）んでいました。 | Ngày xửa ngày xưa, dưới chân một ngọn núi nọ, có hai ông bà lão rất chăm chỉ sinh sống. |
| 🤖 | StackChan | おむすびが転（ころ）がるお話（はなし）だよ！ | *Chào cả nhà! Hôm nay StackChan đội nón rơm nghe truyện おむすびころりん — nắm cơm lăn lông lốc. Xem nắm cơm rơi xuống đâu nhé!* |

### 1. `make_omusubi` — 山のふもとの家 · 朝
`bg:hut_kitchen`· light `morning`· bgm `calm`· busts: left, right  
Người trong cảnh: `obaasan_nigiri` (obaasan_poses · tư thế `nigiru` · chỉ lúc tương tác); `ojiisan_wave` (ojiisan_poses · tư thế `wave_loop` · ẩn, hiện bằng cue)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o02` | おばあさん | おじいさん、お昼（ひる）ごはんに、おむすびを作（つく）りますね。 | Ông ơi, để tôi nắm cơm cho ông mang lên núi ăn trưa nhé. |
| 🎮 | **GIỮ** | Giữ tay để bà nắm ba nắm cơm thật tròn | nhãn 「おむすびを作（つく）る」 · điều khiển tư thế `obaasan_nigiri` `nigiru` (holding) |
| ✓ `o03` | おばあさん | はい、大（おお）きなおむすびが三（みっ）つできましたよ。 <br>`emote note · sfx sparkle · telop 「おむすび三（みっ）つ！」` | Xong rồi đây, ba nắm cơm thật to nhé. |
| ✓ `o04` | おじいさん | ありがとう。おばあさんのおむすびは日本一（にっぽんいち）だ。では、いってきます！ <br>`emote heart · ttsText` | Cảm ơn bà. Cơm nắm của bà là ngon nhất Nhật Bản đấy. Thôi, tôi đi đây! |

Diễn xuất (cue): khi `o04` bắt đầu: cảnh rộng · `ojiisan_wave` hiện

### 2. `lunch_roll` — 山の中 · お昼
`bg:mountain_slope`· light `day`· bgm `calm`· busts: không (cảnh rộng)  
Người trong cảnh: `ojiisan_lunch` (ojiisan_poses · tư thế `lunch`)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o05` | ナレーター | おじいさんは山（やま）で一生（いっしょう）けんめい木（き）を切（き）りました。やがて、お昼（ひる）になりました。 | Ông lão hăng say đốn củi trên núi. Chẳng mấy chốc đã đến giờ trưa. |
| `o06` | おじいさん | ああ、おなかがすいた。どれ、おばあさんのおむすびをいただこう。 | Chà, đói bụng quá. Nào, ăn cơm nắm của bà thôi. |
| 🎮 | **CHẠM** | Chạm vào gói khăn trên đùi ông lão để mở cơm trưa |  · điều khiển tư thế `ojiisan_lunch` `lunch` (progress) |
| ✓ `o07` | ナレーター | ところが、おむすびが一（ひと）つ手（て）からすべって、ころころ転（ころ）がってしまいました。 <br>`sfx whoosh` | Nào ngờ, một nắm cơm tuột khỏi tay ông, lăn lông lốc mất rồi. |
| ✓ `o08` | おじいさん | あっ、待（ま）て待（ま）て、おむすび！ <br>`emote shock · camera punch` | Ấy, khoan đã, nắm cơm ơi! |

Diễn xuất (cue): khi `o08` bắt đầu · `ojiisan_lunch` tư thế `lunch_c`

Chuyển động: nắm cơm lăn theo đường dốc xuống hang (`mover`, bắt đầu khi câu ✓ đầu tiên vang lên).

### 3. `song_from_hole` — ふしぎな穴 · 歌ごえ
`bg:mountain_slope`· light `day`· bgm `calm`· busts: left  
Người trong cảnh: `ojiisan_listen` (ojiisan_poses · tư thế `listen` · chỉ lúc tương tác)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| 🤖 | StackChan | おむすびが落（お）ちてしまいました。 | *「Vて + しまう」: việc đã lỡ xảy ra, kèm cảm giác tiếc nuối — nắm cơm lăn mất rồi!* |
| `o09` | おじいさん | おや？穴（あな）の中（なか）から、何（なに）か聞（き）こえるぞ。 <br>`emote question` | Ơ kìa? Hình như có tiếng gì vọng ra từ trong hang. |
| 🎮 | **CHẠM** | Chạm vào miệng hang để ông lão áp tai lắng nghe |  · điều khiển tư thế `ojiisan_listen` `listen` (progress) |
| ↳ hole `o10` | ねずみ | おむすびころりん、すっとんとん。ころころころりん、すっとんとん。 <br>`emote note · 💭 ô tưởng tượng` | Cơm nắm lăn lăn, rơi tõm tòm tom. Lăn lăn lông lốc, rơi tõm tòm tom. |
| ✓ `o11` | ナレーター | おじいさんが穴（あな）に耳（みみ）をあてたら、中（なか）からかわいい歌（うた）が聞（き）こえてきました。 <br>`sfx sparkle` | Khi ông lão áp tai vào miệng hang, từ bên trong vọng ra một bài hát thật dễ thương. |

### 4. `more_omusubi` — もう一つ · すっとんとん
`bg:mountain_slope`· light `day`· bgm `happy`· busts: left  
Người trong cảnh: `ojiisan_toss` (ojiisan_poses · tư thế `toss` · chỉ lúc tương tác); `ojiisan_peer` (ojiisan_poses · tư thế `listen` · ẩn, hiện bằng cue)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| 🤖 | StackChan | 耳（みみ）をあてたら、歌（うた）が聞（き）こえました。 | *「Vたら、…た」: làm A thì bất ngờ thấy B (vế sau ở quá khứ).* |
| `o12` | おじいさん | なんと楽（たの）しい歌（うた）だろう。もう一（ひと）つ落（お）としてみよう。 <br>`emote sparkle` | Bài hát mới vui làm sao! Thử thả thêm một nắm nữa xem nào. |
| 🤖 | StackChan | もう一（ひと）つ落（お）としてみよう。 | *「Vて + みる」: thử làm xem sao. 〜てみよう = mình thử… xem nào!* |
| 🎮 | **KÉO** | Kéo hai nắm cơm còn lại thả xuống hang |  · điều khiển tư thế `ojiisan_toss` `toss` (step) |
| ✓ `o13` | ねずみ | おむすびころりん、すっとんとん！ <br>`telop 「すっとんとん！」` | Cơm nắm lăn lăn, rơi tõm tòm tom! |
| ✓ `o14` | おじいさん | いい歌（うた）だなあ。もっと近（ちか）くで聞（き）いてみよう。 | Bài hát hay quá. Lại gần nghe thử xem nào. |
| ✓ `o15` | ナレーター | すると、足（あし）がすべって…すってんころりん！おじいさんも穴（あな）に落（お）ちてしまいました。 <br>`camera shake · sfx boing · telop 「すってんころりん！」` | Bỗng ông trượt chân… lăn đùng! Thế là ông cũng rơi tuột xuống hang luôn. |

Diễn xuất (cue): khi `o14` bắt đầu: cảnh rộng · `ojiisan_peer` hiện; khi `o15` bắt đầu +1.4s · `ojiisan_peer` nhảy, mờ dần

### 5. `mouse_house` — ねずみの家 · おもてなし
`bg:mouse_house`· light `warm`· bgm `happy`· busts: left, right· đổi vai: right = nezumi  
Người trong cảnh: `mice_pound` (mochi_pound · tư thế `pound` · chỉ lúc tương tác)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o16` | ねずみ | ようこそ、ねずみの家（いえ）へ！おむすびを三（みっ）つもありがとうございました。 <br>`emote sparkle` | Chào mừng ông đến nhà chuột! Cảm ơn ông đã cho chúng cháu tận ba nắm cơm ạ. |
| `o17` | ナレーター | ねずみたちはお礼（れい）に、歌（うた）いながらお餅（もち）をつき始（はじ）めました。 | Để đáp lễ, bầy chuột vừa hát vừa bắt đầu giã bánh mochi. |
| 🤖 | StackChan | 歌（うた）いながら、お餅（もち）をつきます。 | *「Vます + ながら」: vừa… vừa…. Hành động chính đứng sau (giã bánh).* |
| 🎮 | **BẤM THEO NHỊP ⭐ mới** | Bấm theo nhịp để cùng bầy chuột giã bánh mochi: ぺったん! (6 nhịp) | nhãn 「ぺったん」 · điều khiển tư thế `mice_pound` `pound` (step) |
| ✓ `o18` | おじいさん | やわらかくて、おいしいお餅（もち）だ！こんなごちそうは初（はじ）めてだよ。 <br>`emote heart` | Bánh mochi vừa mềm vừa ngon! Lần đầu tiên tôi được ăn món ngon thế này đấy. |
| ✓ `o19` | ねずみ | これはおみやげです。家（いえ）に帰（かえ）ってから開（あ）けてくださいね。 | Đây là quà mang về ạ. Về đến nhà rồi ông hãy mở ra nhé. |

### 6. `open_box` — 家に帰って · おみやげの箱
`bg:hut_kitchen`· light `dusk`· bgm `tender`· busts: left, right  
Người trong cảnh: `gift_box` (gift_box · tư thế `open` · chỉ lúc tương tác); `ojiisan_bow` (ojiisan_poses · tư thế `bow` · ẩn, hiện bằng cue); `obaasan_bow` (obaasan_poses · tư thế `bow` · ẩn, hiện bằng cue)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o20` | おじいさん | ただいま。ねずみさんたちにお餅（もち）をついてもらって、おみやげまでもらったんだよ。 <br>`emote note` | Tôi về rồi đây. Bầy chuột giã bánh mochi đãi tôi, lại còn tặng cả quà mang về nữa đấy. |
| 🤖 | StackChan | ねずみたちにお餅（もち）をついてもらいました。 | *ねずみがくれました = ねずみにもらいました: một món quà, hai cách nói. Được làm giúp: 〜てくれる / 〜てもらう.* |
| 🎮 | **TRƯỢT** | Kéo nắp hộp sang phải để mở quà của bầy chuột | nhãn 「ふたを開（あ）ける」 · điều khiển tư thế `gift_box` `open` (progress) |
| ✓ `o21` | おばあさん | まあ！小判（こばん）がこんなにたくさん！ <br>`emote shock · camera push · sfx sparkle · telop 「小判（こばん）ざくざく！」` | Trời ơi! Bao nhiêu là tiền vàng! |
| ✓ `o22` | おじいさん | ねずみさんたちが、おむすびのお礼（れい）にくれたんだね。ありがたいことだ。 <br>`emote heart` | Ra là bầy chuột tặng để cảm ơn mấy nắm cơm. Thật đáng quý biết bao. |

Diễn xuất (cue): khi `o22` bắt đầu: cảnh rộng · `ojiisan_bow` hiện · `obaasan_bow` hiện

### 7. `greedy_neighbor` — となりのおじいさん
`bg:hut_kitchen`· light `dusk`· bgm `calm`· busts: left, right· đổi vai: right = tonari  
Người trong cảnh: `tonari_shove` (tonari_poses · tư thế `shove` · ẩn, hiện bằng cue)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o23` | ナレーター | この話（はなし）を聞（き）いて、となりの欲（よく）ばりなおじいさんがやってきました。 | Nghe được chuyện này, ông lão hàng xóm tham lam liền tìm sang. |
| `o24` | となりのおじいさん | なに、ねずみが小判（こばん）をくれた？わしも小判（こばん）がほしい！ <br>`emote sparkle · 💭 ô tưởng tượng` | Cái gì, chuột cho tiền vàng á? Ta cũng muốn có tiền vàng! |
| `o25` | ナレーター | となりのおじいさんは小判（こばん）をほしがって、すぐに山（やま）へ行（い）きました。 | Ông hàng xóm thèm tiền vàng, liền lên núi ngay. |
| 🤖 | StackChan | となりのおじいさんは小判（こばん）をほしがっています。 | *「〜たい / ほしい」 chỉ nói về mình. Nói về người khác → 「〜たがる / ほしがる」.* |
| `o26` | となりのおじいさん | ほら、おむすびだ！早（はや）く歌（うた）え！わしも中（なか）に入（はい）るぞ！ <br>`emote anger · camera shake` | Này, cơm nắm đây! Hát mau lên! Ta cũng vào trong đây! |

Diễn xuất (cue): khi `o26` bắt đầu: cắt sang `bg:mountain_slope`: cảnh rộng · `tonari_shove` hiện; khi `o26` bắt đầu +1.0s · `tonari_shove` tư thế `shove_b`; khi `o26` bắt đầu +3.2s · `tonari_shove` nhảy, mờ dần

### 8. `cat_cry` — ねずみの家 · ニャーオ！
`bg:mouse_house`· light `warm`· bgm `calm`· busts: không (cảnh rộng)  
Người trong cảnh: `tonari_meow` (tonari_poses · tư thế `scheme`); `mice_flee` (nezumi_poses · tư thế `bow`)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o27` | となりのおじいさん | ねこのまねをしたら、ねずみたちはにげるだろう。そうしたら、小判（こばん）はみんなわしのものだ。 <br>`emote dots` | Nếu ta giả tiếng mèo, lũ chuột sẽ chạy mất. Thế là tiền vàng sẽ là của ta hết. |
| 🤖 | StackChan | ねこのまねをしたら、にげるだろう。 | *Lại là 「〜たら」 nhưng lần này nghĩa là 'nếu': vế sau là dự đoán (〜だろう), chưa xảy ra.* |
| `o28` | となりのおじいさん | ニャーオ！ニャーオ！ <br>`camera shake · sfx shock · telop 「ニャーオ！」` | Meo meo! Meo meo! |
| `o29` | ナレーター | ねずみたちはにげ出（だ）し、あかりが消（き）えて、まっくらになってしまいました。 <br>`sfx gloom` | Bầy chuột bỏ chạy, đèn tắt phụt, mọi thứ tối om như mực. |

Diễn xuất (cue): khi `o28` bắt đầu · `tonari_meow` tư thế `meow`; khi `o28` bắt đầu +0.6s · `mice_flee` tư thế `flee`, mờ dần

### 9. `in_the_dark` — まっくらな穴の中
`bg:mouse_house`· light `dark`· bgm `night`· busts: không (cảnh rộng)  
Người trong cảnh: `tonari_crawl` (tonari_poses · tư thế `crawl`)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `o30` | となりのおじいさん | うわあ、何（なに）も見（み）えない！出口（でぐち）はどこだ？ <br>`emote sweat` | Ối, chẳng thấy gì cả! Lối ra ở đâu thế này? |
| 🎮 | **CHẠM** | Chạm vào 3 chỗ trong bóng tối để giúp ông hàng xóm tìm lối ra |  · điều khiển tư thế `tonari_crawl` `crawl` (step) |
| ↳ wall `o31` | となりのおじいさん | いたた！ここはかべだ。 <br>`emote sweat · sfx thud` | Ui da! Chỗ này là vách đất. |
| ↳ empty_box `o32` | となりのおじいさん | 小判（こばん）の箱（はこ）は…からっぽだ！ <br>`emote gloom` | Hòm tiền vàng… trống trơn rồi! |
| ↳ exit `o33` | となりのおじいさん | あっ、光（ひかり）だ！やっと出（で）られる…。 <br>`emote sparkle` | A, có ánh sáng! Cuối cùng cũng ra được rồi… |
| ✓ `o34` | ナレーター | 欲（よく）ばりなおじいさんは土（つち）だらけになって、小判（こばん）を一（ひと）つも持（も）たずに帰（かえ）りました。 <br>`sfx gloom` | Ông lão tham lam người lấm lem đất cát, trở về mà chẳng mang theo được lấy một đồng vàng. |

### 10. `outro` — おむすびころりん · おしまい
`bg:hut_kitchen`· light `golden`· bgm `happy`· busts: left, right  
Người trong cảnh: `bot` (stackchan)  

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| 🤖 | StackChan | 何（なに）も持（も）たずに帰（かえ）りました。 | *Bonus: 「Vずに」=「Vないで」. 持（も）たずに帰（かえ）る = về tay không. する → せずに.* |
| `o35` | おばあさん | やっぱり、やさしい心（こころ）がいちばんの宝物（たからもの）ですね。 <br>`emote heart` | Đúng là tấm lòng tốt bụng mới là báu vật quý nhất ông nhỉ. |
| `o36` | おじいさん | そうだね。明日（あした）もおむすびを持（も）って、ねずみさんたちに会（あ）いに行（い）こう。 <br>`emote note` | Đúng thế. Ngày mai mình lại mang cơm nắm đi thăm bầy chuột nào. |
| 🤖 | StackChan | おむすびころりん、すっとんとん！ | *Xong rồi! Vào Phòng đọc ôn 6 mẫu ngữ pháp N4, rồi hát lại すっとんとん cùng StackChan nhé!* |

Tổng kết: *Hoàn thành 11 cảnh · 6 mẫu ngữ pháp N4 · 12 từ vựng cổ tích!*

## Bài đọc (Phòng đọc)

**おばあさんのおむすび** — Nắm cơm của bà (cảnh `make_omusubi`)

- `r01` むかしむかし、ある山（やま）のふもとに、やさしいおじいさんとおばあさんが住（す）んでいました。  
  Ngày xửa ngày xưa, dưới chân một ngọn núi có hai ông bà lão hiền lành sinh sống.
- `r02` ある日（ひ）、おばあさんはおじいさんのお昼（ひる）ごはんに、大（おお）きなおむすびを三（みっ）つ作（つく）りました。  
  Một hôm, bà nắm ba nắm cơm thật to cho ông ăn trưa.
- `r03` 山（やま）でお昼（ひる）ごはんを食（た）べるとき、おむすびが一（ひと）つ、ころころと坂（さか）を転（ころ）がってしまいました。  
  Trên núi, lúc ông ăn trưa thì một nắm cơm lăn lông lốc xuống dốc mất.
- `r04` おむすびは、坂（さか）の下（した）の小（ちい）さな穴（あな）に落（お）ちてしまいました。  
  Nắm cơm rơi xuống một cái hang nhỏ dưới chân dốc mất rồi.

**穴（あな）の中（なか）の歌（うた）** — Bài hát dưới hang (cảnh `song_from_hole`)

- `r05` おじいさんが穴（あな）に耳（みみ）をあてたら、「おむすびころりん、すっとんとん」と、かわいい歌（うた）が聞（き）こえてきました。  
  Khi ông áp tai vào miệng hang, có tiếng hát dễ thương vọng lên: “Cơm nắm lăn lăn, rơi tõm tòm tom”.
- `r06` おじいさんはうれしくなって、残（のこ）りのおむすびも穴（あな）に落（お）としてみました。  
  Ông vui quá, thử thả nốt mấy nắm cơm còn lại xuống hang.
- `r07` そして、穴（あな）をのぞいたとき、足（あし）がすべって、おじいさんも穴（あな）の中（なか）へ落（お）ちてしまいました。  
  Rồi khi ông cúi nhìn vào hang, ông trượt chân và cũng rơi tuột xuống hang luôn.

**ねずみのお礼（れい）** — Món quà cảm ơn của bầy chuột (cảnh `mouse_house`)

- `r08` 穴（あな）の中（なか）は、ねずみたちの家（いえ）でした。ねずみたちは、おむすびのお礼（れい）を言（い）いました。  
  Dưới hang là nhà của bầy chuột. Bầy chuột cảm ơn ông vì mấy nắm cơm.
- `r09` そして、歌（うた）いながらお餅（もち）をついて、おじいさんにごちそうしてくれました。  
  Rồi chúng vừa hát vừa giã bánh mochi, đãi ông một bữa thịnh soạn.
- `r10` 帰（かえ）るとき、おじいさんはねずみたちに小（ちい）さなおみやげの箱（はこ）をもらいました。  
  Lúc ra về, ông được bầy chuột tặng một chiếc hộp quà nhỏ.
- `r11` 家（いえ）で箱（はこ）を開（あ）けてみると、中（なか）には小判（こばん）がたくさん入（はい）っていました。  
  Về nhà mở hộp ra xem, bên trong có rất nhiều tiền vàng.

**欲（よく）ばりなおじいさん** — Ông hàng xóm tham lam (cảnh `cat_cry`)

- `r12` となりの欲（よく）ばりなおじいさんは、その話（はなし）を聞（き）いて、小判（こばん）をほしがりました。  
  Ông lão hàng xóm tham lam nghe chuyện liền thèm muốn tiền vàng.
- `r13` となりのおじいさんは、穴（あな）の中（なか）でねこのまねをして、ねずみたちをおどかしました。  
  Ông hàng xóm xuống hang, giả tiếng mèo để dọa bầy chuột.
- `r14` すると、ねずみたちはにげて、あかりが消（き）え、まっくらになってしまいました。  
  Thế là bầy chuột bỏ chạy, đèn tắt phụt, tối om như mực.
- `r15` 欲（よく）ばりなおじいさんは土（つち）だらけになって、小判（こばん）を一（ひと）つも持（も）たずに帰（かえ）りました。  
  Ông lão tham lam người lấm lem đất cát, trở về tay trắng không một đồng vàng.

### Từ vựng

| Từ | Đọc | Hán Việt | Nghĩa | Ghi chú |
| :-- | :-- | :-- | :-- | :-- |
| おむすび | おむすび | — | Cơm nắm | Cách gọi mềm mại của おにぎり, hay gặp trong cổ tích. Chữ Hán ít dùng: お結び (KẾT). |
| 転がる | ころがる | CHUYỂN | Lăn | ころころ転がる: lăn lông lốc. Tha động từ: 転がす (làm lăn). |
| 穴 | あな | HUYỆT | Cái hang, cái lỗ | ねずみの穴: hang chuột. 穴をのぞく: nhòm vào lỗ. |
| 落ちる | おちる | LẠC | Rơi, rớt | Cặp tự / tha động từ: 落ちる (tự rơi) ↔ 落とす (làm rơi, thả xuống). |
| 落とす | おとす | LẠC | Làm rơi, thả xuống | 財布を落とした: đánh rơi ví. Có tân ngữ đi với を. |
| 聞こえる | きこえる | VĂN | Nghe thấy (âm thanh tự lọt vào tai) | 聞く: chủ động lắng nghe; 聞こえる: tự nhiên nghe thấy. Chủ ngữ là âm thanh: 歌が聞こえる. |
| お餅 | おもち | BÍNH | Bánh dày mochi | Giã gạo nếp trong 臼 (cối) bằng 杵 (chày): お餅をつく. Tiếng giã: ぺったん. |
| お礼 | おれい | LỄ | Sự cảm ơn; quà đáp lễ | お礼に〜: để đáp lễ thì…; お礼を言う: nói lời cảm ơn. |
| おみやげ | おみやげ | — | Quà (mang về, mang biếu) | Chữ Hán: お土産 (THỔ SẢN) — quà đặc sản mang về từ nơi mình đã đến. |
| 小判 | こばん | TIỂU PHÁN | Đồng tiền vàng hình bầu dục thời xưa | Tiền vàng thời Edo. Thành ngữ 猫に小判: cho mèo tiền vàng — như 'đàn gảy tai trâu'. |
| 欲ばり | よくばり | DỤC | Tham lam; người tham lam | Viết đầy đủ: 欲張り. 欲ばりなおじいさん: ông lão tham lam. |
| まっくら | まっくら | — | Tối om, tối như mực | Chữ Hán: 真っ暗 (CHÂN ÁM). まっ〜 nhấn mạnh: まっ白 (trắng toát), まっ赤 (đỏ rực). |

### Ngữ pháp

- **Vて + しまう** — (Lỡ) … mất rồi. Việc đã xảy ra ngoài ý muốn, kèm cảm giác tiếc nuối (nắm cơm lăn mất); cũng dùng khi làm xong hẳn một việc.  
  例: おむすびが穴（あな）に落（お）ちてしまいました。 — Nắm cơm rơi xuống hang mất rồi.
- **Vた + ら** — Khi … thì (bất ngờ) / Nếu … thì. Vế sau ở quá khứ: làm A rồi phát hiện ra B (耳をあてたら、歌が聞こえた). Vế sau chưa xảy ra: điều kiện 'nếu' (まねをしたら、にげるだろう).  
  例: 穴（あな）に耳（みみ）をあてたら、歌（うた）が聞（き）こえてきました。 — Khi áp tai vào hang thì nghe thấy tiếng hát vọng ra.
- **Vて + みる** — Thử làm (xem sao). Làm thử để biết kết quả. 〜てみよう: mình thử… xem nào; 〜てみると: thử làm thì…  
  例: もう一（ひと）つ落（お）としてみよう。 — Thử thả thêm một nắm nữa xem nào.
- **Vます + ながら** — Vừa … vừa …. Hai hành động cùng lúc của cùng một người. Hành động chính đứng sau: giã bánh là chính, hát là phụ.  
  例: ねずみたちは歌（うた）いながらお餅（もち）をつきました。 — Bầy chuột vừa hát vừa giã bánh mochi.
- **Vて + くれる / Vて + もらう** — (Ai đó) làm cho mình / Mình được (ai đó) làm cho. Nhận một việc tốt. 〜てくれる: người làm là chủ ngữ (ねずみが…てくれた). 〜てもらう: mình là chủ ngữ, người làm đi với に (ねずみに…てもらった).  
  例: ねずみたちがお餅（もち）をついてくれました。 — Bầy chuột đã giã bánh mochi cho (ông).
- **Vます + たがる / ほしがる** — (Người khác) muốn …. 〜たい / ほしい chỉ nói về mong muốn của mình. Nói về người thứ ba thì đổi thành 〜たがる / ほしがる (thường ở dạng 〜たがっている).  
  例: となりのおじいさんは小判（こばん）をほしがりました。 — Ông lão hàng xóm thèm muốn tiền vàng.

### Quiz

q1. おむすびはどこに落（お）ちましたか。 (Nắm cơm rơi xuống đâu?)  
   川（かわ）の中（なか） / **坂（さか）の下（した）の小（ちい）さな穴（あな）** / おばあさんの家（いえ） / 高（たか）い木（き）の上（うえ）
q2. 穴（あな）の中（なか）から、どんな歌（うた）が聞（き）こえましたか。 (Từ trong hang vọng ra bài hát nào?)  
   ぺったん、ぺったん / ニャーオ、ニャーオ / いってきます / **おむすびころりん、すっとんとん**
q3. 「ためしに、もう一（ひと）つ落（お）として＿＿。」 (Chọn từ đúng: “Thử thả thêm một nắm nữa xem nào.”)  
   **みよう** / しまう / くれる / ながら
q4. ねずみたちは、おじいさんに何（なに）をしてくれましたか。 (Bầy chuột đã làm gì cho ông lão?)  
   家（いえ）まで送（おく）ってくれました / 木（き）を切（き）ってくれました / **歌（うた）いながらお餅（もち）をついてくれました** / おむすびを作（つく）ってくれました
q5. 「となりのおじいさんは小判（こばん）を＿＿。」 (Chọn cách nói đúng về mong muốn của ông hàng xóm (người thứ ba).)  
   ほしいです / **ほしがりました** / ほしかったです / ほしくないです
q6. となりのおじいさんは、どうして小判（こばん）をもらえませんでしたか。 (Vì sao ông hàng xóm không nhận được đồng vàng nào?)  
   おむすびを持（も）っていかなかったから / 山（やま）への道（みち）がわからなかったから / おばあさんが行（い）かないでと言（い）ったから / **ねこのまねをして、ねずみたちをおどかしたから**

## Giọng đọc (VOICEVOX — cần nghe thử trên máy có engine)

| voice | Nhân vật | speakerId đề xuất | Ghi chú |
| :-- | :-- | :-- | :-- |
| narrator | Người kể | 31 (No.7 読み聞かせ) | giống 笠地蔵 — giọng kể của cả series |
| ojiisan | Ông lão | 42 (ちび式じい) | giống 笠地蔵 |
| obaasan | Bà lão | 20 (もち子さん) | giống 笠地蔵 |
| tonari | Ông hàng xóm | 53 (麒ヶ島宗麟) — dự phòng 21 (剣崎雌雄) | cần khác hẳn ông lão hiền: trầm, gắt hơn |
| nezumi | Chuột trưởng + tiếng hát | 8 (春日部つむぎ), pitch +0.04 — dự phòng 10, 43 | câu hát `o10`, `o13` đọc nhanh hơn (speedScale 1.0) |

Kiểm tra trước khi tạo: `voicevox_health` + `voicevox_list_speakers` (ID có thể khác theo phiên bản engine);
`日本一` có `ttsText` đọc にっぽんいち. Nghe thử 2–3 câu mỗi giọng trước khi tạo cả truyện.

## Tương tác mới: `pump` (giã bánh mochi theo nhịp)

```json
"interaction": { "type": "pump", "hint": "Bấm theo nhịp để cùng bầy chuột giã bánh mochi: ぺったん! (6 nhịp)",
  "pump": { "x": 164, "y": 112, "r": 16, "count": 6, "label": "ぺったん", "sfx": "thud", "beatSec": 0.8 },
  "drive": { "who": "mice_pound", "pose": "pound", "by": "step", "stepSec": 0.3, "flash": [164, 150] } }
```
- Mỗi lần bấm (chuột / chạm / phím cách) = một nhịp giã: tư thế `pound` chạy các khung (chày giơ lên → nện xuống),
  bật chữ 「ぺったん！」 và tiếng `thud`; đồng hồ nhịp đếm `n/6`.
- Vòng tròn đập theo `beatSec` để gợi nhịp, nhưng **không phạt** khi lệch nhịp (truyện cho thiếu nhi).
- Autoplay / video: con trỏ pixel bấm đều mỗi `beatSec`.
- Cần làm: kiểu trong `story.ts`, vẽ + xử lý trong `CinemaStage`, autoplay, validator, test chạm mặt, `test:input`.

## Danh sách tranh cần vẽ (style v2) — prompt chi tiết viết ở bước sau

| Loại | Key | Nội dung | Ghi chú bố cục (để khớp toạ độ kịch bản) |
| :-- | :-- | :-- | :-- |
| Nền | `hut_kitchen` | Nhà tranh bên trong: bếp đất, nồi cơm (trái), sàn gỗ + 囲炉裏 (giữa), cửa ra vào (phải) | nồi cơm ~(58,112); cửa ~(272,…); sàn đứng y≈182 |
| Nền | `mountain_slope` | Sườn núi ban ngày: gốc cây + bó củi (trái), con dốc xuống phải, **hang chuột** dưới rễ cây | gốc cây ~(72,178); hang ~(264,166); đường lăn (92,140)→(256,168) |
| Nền | `mouse_house` | Nhà chuột dưới đất ấm áp: vách đất tròn, đèn lồng nhỏ, 臼 giữa phòng, hòm vàng (phải), đường hầm có ánh sáng (trái trên) | 臼 ~(164,150); hòm ~(254,144); lối ra ~(40,50) |
| Bán thân ×4 | `ojiisan` `obaasan` `tonari` `nezumi` | 4 biểu cảm (thường, nói, chớp mắt, vui) — ông/bà đã có thẻ nhân vật v2 | `frame_regions` khoá mắt (quy tắc #1) |
| Tư thế | `ojiisan_poses` | `wave`, `lunch` (+`_b` mở gói, +`_c` với tay), `listen` (+`_b`), `toss` (+`_b`), `bow` | một `pixel_pitch`, ~104 px |
| Tư thế | `obaasan_poses` | `nigiru` (+`_b`), `bow` | |
| Tư thế | `tonari_poses` | `shove` (+`_b`), `scheme`, `meow`, `crawl` (+`_b`) | thiết kế nhân vật mới |
| Tư thế | `nezumi_poses` | `dance` (khung 0 dùng cho ô tưởng tượng), `bow`, `flee` | chuột cao ~40 px |
| Tư thế | `mochi_pound` | 2 chú chuột + 臼杵: `pound` (+`_b` chày giơ, +`_c` nện) | |
| Đồ vật có trạng thái | `gift_box` | hộp quà: `open` (+`_b` hé nắp, +`_c` mở, vàng lấp lánh) | |
| Đồ vật | `onigiri`, `koban_pile` | nắm cơm (kéo + lăn), đống tiền vàng (ô tưởng tượng) | |

## Việc tiếp theo

1. **Bạn duyệt kịch bản** (lời thoại, tình tiết, độ khó N4, giọng điệu tiếng Việt).
2. Prompt tranh style v2 + `art.json` (bảng màu riêng `omusubi_kororin` qua `palette_build`).
3. Làm tương tác `pump`.
4. Có tranh → đo lại toạ độ trên lưới, chạy test chạm mặt; có VOICEVOX → tạo âm thanh, chỉnh `delay` của cue theo độ dài câu.
5. Chuyển `story.draft.json` → `web/public/stories/omusubi-kororin/story.json` + đăng ký `index.json` (mục `_catalogEntry`), chạy toàn bộ cổng kiểm tra.

