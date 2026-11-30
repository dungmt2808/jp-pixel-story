# ごんぎつね — kịch bản (bản nháp v1, để duyệt)

> Truyện thứ hai theo style v2 và **truyện đầu tiên làm theo quy trình mới** (`art-src/PROMPTS-TEMPLATE.md`:
> tư thế có chuyển động lấy từ clip video, `prescale: auto`, ảnh xếp hàng kiểm tra cỡ).
> Nguyên tác: 新美南吉「ごんぎつね」(1932; tác giả mất 1943 → phạm vi công cộng). Lời thoại dưới đây là bản
> **kể lại đơn giản ở trình độ N4**, không chép nguyên văn (trừ câu kết nổi tiếng, cũng thuộc phạm vi công cộng).
> Sau khi bạn duyệt: viết `story.draft.json` (schema cinema), rồi `PROMPTS.md` + `art.json`.

## Tổng quan

| | |
| :--- | :--- |
| Thể loại | Truyện thiếu nhi Nhật (sách giáo khoa lớp 4) · **buồn** · JLPT N4 · engine `cinema` |
| Độ dài | **12 cảnh · ~45 câu thoại · 8 tương tác** — ước ~6–7 phút |
| Ngữ pháp N4 (6) | 〜ようとする · 〜そうだ (vẻ ngoài) · 〜(さ)せる (sai khiến) · 〜ばよかった · 〜(ら)れる (bị động) · 〜ことにする — **không trùng** 笠地蔵 (〜てくる, 〜のに, 〜てあげる, 〜かわりに, 〜ようになる) và おむすびころりん (〜てしまう, 〜たら, 〜てみる, 〜ながら, 〜てくれる/〜てもらう, 〜たがる) |
| Từ vựng (12) | きつね · いたずら · ひとりぼっち · 網 · うなぎ · お葬式 · いわし · 栗 · 松たけ · 神さま · 鉄砲 · けむり |
| Bài đọc | 4 chương · ~15 câu · 6 câu quiz · Daily Dictation tự sinh |
| Thông điệp | Một lời xin lỗi bằng việc làm; hiểu lầm có thể không kịp sửa — **nói ra khi còn có thể**. Kể nhẹ nhàng: tiếng súng chỉ là âm thanh + màn hình tối, không máu; Gon gật đầu, khói xanh bay lên. |

### Mạch truyện (một câu mỗi cảnh)

| # | Cảnh | Chuyện gì xảy ra | Ngữ pháp | Tương tác |
| :-: | :--- | :--- | :--- | :--- |
| 0 | `intro` | Chú cáo nhỏ Gon sống một mình trong hang; ngày nào cũng xuống làng nghịch phá. | — | — |
| 1 | `pranks` | Gon đào khoai, giật ớt phơi của dân làng. | — | CHẠM (2 chỗ) |
| 2 | `river_eel` | Sau mưa, Hyōjū giăng lưới bắt cá. Gon thả cá về sông, ngậm con lươn — lươn quấn cổ, Hyōjū quát, Gon bỏ chạy. | 〜ようとする | KÉO (3 con cá) |
| 3 | `funeral` | Mười ngày sau, đám tang đi qua giữa hoa bỉ ngạn đỏ: mẹ Hyōjū đã mất. | 〜そうだ | CHẠM (người ôm bài vị) |
| 4 | `regret` | Đêm trong hang: mẹ muốn ăn lươn, Hyōjū muốn cho mẹ ăn — mà mình lại lấy mất. | 〜させる · 〜ばよかった | — |
| 5 | `sardines` | "Hyōjū cũng một mình như mình." Gon lấy cá mòi của người bán ném vào nhà Hyōjū — hôm sau Hyōjū bị đánh vì bị tưởng là kẻ trộm. | 〜(ら)れる | KÉO (cá mòi qua cửa sổ) |
| 6 | `forest` | Gon quyết định ngày nào cũng mang hạt dẻ đến; nhặt hạt dẻ và nấm tùng. | 〜ことにする | CHẠM (3 chỗ) |
| 7 | `chestnuts` | Gon lén đặt hạt dẻ ở cửa nhà Hyōjū, ngày này qua ngày khác. | (ôn) | KÉO |
| 8 | `moon_night` | Đêm trăng, Gon rón rén theo Hyōjū và Kasuke… | — | BẤM THEO NHỊP (bước chân) |
| 9 | `god_talk` | Kasuke: "Đó là ơn thần linh." Gon buồn: "Là mình mà…" | (ôn 〜そうだ) | — |
| 10 | `last_visit` | Hôm sau Gon lại mang hạt dẻ vào nhà; Hyōjū tưởng cáo đến phá, bắn. | 〜ようとする (ôn) | KÉO (lần cuối) |
| 11 | `truth` | Hyōjū thấy đống hạt dẻ: 「ごん、お前だったのか。」 Gon gật đầu. Súng rơi, khói xanh. StackChan kết. | ôn tập | — |

**Vì sao nhiều chuyển động hơn:** Gon chạy (lươn quấn cổ), rón rén, mang hạt dẻ, nhảy qua bụi; Hyōjū kéo lưới,
quát, đi trong đám tang, cầm súng, quỳ bên Gon — phần lớn từ **clip video**, mỗi clip một nhân vật (§Tranh).
**Vì sao nhiều tương tác hơn:** 8 tương tác / 12 cảnh, và người chơi tự tay làm cả việc xấu (cảnh 1–2) lẫn việc
chuộc lỗi (5–7, 10) → kết thúc buồn hơn vì chính mình đã cùng Gon mang hạt dẻ.

## Kịch bản từng cảnh

Ký hiệu như おむすびころりん: `bg:` ảnh nền · `light` · *busts* = chân dung hai bên · *người* = nhân vật toàn
thân bằng tư thế (`people`) · toạ độ đo lại trên lưới 320×200 khi có ảnh nền (AGENTS.md #5).

### 0. `intro` — ひとりぼっちのごん
`bg:fox_hole` · light `dusk` · bgm `calm`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g01` | ナレーター | むかし、ある村（むら）の近（ちか）くの山（やま）に、「ごん」という小（ちい）さなきつねが住（す）んでいました。 | Ngày xưa, trên ngọn núi gần một ngôi làng, có một chú cáo nhỏ tên là Gon. |
| `g02` | ナレーター | ごんは、ひとりぼっちでした。だから、毎日（まいにち）村（むら）へ出（で）かけては、いたずらばかりしていました。 | Gon chỉ có một mình. Vì vậy, ngày nào nó cũng xuống làng và chỉ toàn nghịch phá. |
| 🤖 | StackChan | ごんぎつねのお話（はなし）だよ。 | *Hôm nay là ごんぎつね — truyện buồn nổi tiếng nhất trong sách giáo khoa Nhật. Chuẩn bị khăn giấy nhé…* |

### 1. `pranks` — いたずらぎつね
`bg:village_field` · light `day` · bgm `happy` · người: `gon` (chạy, nghịch)

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g03` | ナレーター | 畑（はたけ）のいもをほったり、ほしてあるとうがらしをむしったりしました。 | Nó đào khoai ngoài ruộng, giật mấy chùm ớt đang phơi. |
| 🎮 | **CHẠM** | Chạm 2 chỗ để Gon nghịch: ruộng khoai · dàn ớt phơi | Gon `dig` / `pull` (clip) |
| ✓ `g04` | ごん | へへっ、おもしろいなあ。 <br>`emote note` | Hì hì, vui ghê. |

### 2. `river_eel` — 川のうなぎ
`bg:riverside` · light `day` (sau mưa) · bgm `calm` · busts: right = 兵十 · người: `hyoju_net`, `gon`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g05` | ナレーター | 雨（あめ）があがった日（ひ）、ごんは川（かわ）へ行（い）きました。川（かわ）の中（なか）で、兵十（ひょうじゅう）が網（あみ）で魚（さかな）をとっていました。 | Hôm trời tạnh mưa, Gon ra sông. Dưới sông, anh Hyōjū đang giăng lưới bắt cá. |
| `g06` | 兵十 | よし、大（おお）きなうなぎだ。びくに入（い）れておこう。 | Được rồi, con lươn to đây. Bỏ vào giỏ đã. |
| `g07` | ナレーター | 兵十（ひょうじゅう）がはなれたとき、ごんはまた、いたずらをしようとしました。 | Khi Hyōjū đi ra chỗ khác, Gon lại định giở trò nghịch. |
| 🤖 | StackChan | いたずらをしようとしました。 | *「Vよう + とする」: định làm / sắp làm (mà chưa làm xong).* |
| 🎮 | **KÉO** | Kéo 3 con cá trong giỏ thả lại xuống sông | nhãn 「魚（さかな）を川（かわ）へ」 |
| ✓ `g08` | ナレーター | さいごに、うなぎを取（と）ろうとすると、うなぎがごんの首（くび）にまきついてしまいました。 <br>`sfx whoosh` | Cuối cùng, Gon định bắt con lươn thì con lươn quấn chặt lấy cổ nó. |
| ✓ `g09` | 兵十 | うわあ、ぬすっとぎつねめ！ <br>`emote anger · camera punch` | Á, đồ cáo ăn trộm! |
| ✓ `g10` | ナレーター | ごんは、うなぎを首（くび）にまいたまま、いっしょうけんめいにげました。 | Gon cứ thế chạy trối chết, con lươn vẫn quấn quanh cổ. |

Diễn xuất: `hyoju_net` kéo lưới (clip) · khi `g10`: `gon` chạy ra khỏi khung (clip chạy, `walkTo`).

### 3. `funeral` — ひがんばなの道
`bg:village_road` · light `day` · bgm `sad` · người: đoàn đưa tang (trong ảnh nền), `hyoju_ihai`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g11` | ナレーター | 十日（とおか）ほどたって、村（むら）でお葬式（そうしき）がありました。赤（あか）いひがんばなが、道（みち）にたくさんさいていました。 | Chừng mười ngày sau, trong làng có đám tang. Hoa bỉ ngạn đỏ nở đầy ven đường. |
| 🎮 | **CHẠM** | Chạm vào người mặc áo trắng ôm bài vị để Gon nhìn rõ | spot `ihai` |
| ✓ `g12` | ごん | あ、兵十（ひょうじゅう）だ。いはいを持（も）っている。…死（し）んだのは、兵十（ひょうじゅう）のおっかあだ。 <br>`emote shock` | A, anh Hyōjū. Anh ấy ôm bài vị… Người mất là mẹ của anh ấy. |
| ✓ `g13` | ナレーター | 兵十（ひょうじゅう）の顔（かお）は、いつもとちがって、とても悲（かな）しそうでした。 | Gương mặt Hyōjū không như mọi ngày, trông buồn vô cùng. |
| 🤖 | StackChan | 悲（かな）しそうでした。 | *「Aい bỏ い + そう」: trông có vẻ… (nhìn bề ngoài mà đoán).* |

### 4. `regret` — 穴の中で
`bg:fox_hole` · light `night` · bgm `sad` · busts: left = ごん

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g14` | ごん | 兵十（ひょうじゅう）のおっかあは、病気（びょうき）で、うなぎが食（た）べたいと言（い）ったんだろう。 | Chắc mẹ anh Hyōjū bị ốm, và đã nói muốn ăn lươn. |
| `g15` | ごん | 兵十（ひょうじゅう）は、おっかあにうなぎを食（た）べさせたかったんだ。 | Anh Hyōjū muốn cho mẹ ăn lươn. |
| 🤖 | StackChan | おっかあにうなぎを食（た）べさせたかった。 | *Thể sai khiến 「Vさせる」: cho / bắt ai làm gì. 食べる → 食べさせる (cho ăn).* |
| `g16` | ごん | それなのに、おれがとってしまった…。あんないたずら、しなければよかった。 <br>`emote gloom` | Vậy mà mình lại lấy mất… Giá mà đừng nghịch như thế. |
| 🤖 | StackChan | しなければよかった。 | *「〜ばよかった」: giá mà… (hối tiếc). しない → しなければ + よかった.* |

### 5. `sardines` — いわし売り
`bg:village_road` · light `day` · bgm `calm` · busts: right = 兵十 · người: `iwashi_seller`, `gon`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g17` | ごん | おれと同（おな）じ、ひとりぼっちの兵十（ひょうじゅう）か。 | Anh Hyōjū giờ cũng một mình, giống mình. |
| `g18` | いわし売り | いわしのやすうりだあ！いきのいいいわしだあ！ | Cá mòi bán rẻ đây! Cá mòi tươi rói đây! |
| 🎮 | **KÉO** | Kéo 4 con cá mòi từ giỏ người bán, ném qua cửa sổ nhà Hyōjū | nhãn 「いわし」 |
| ✓ `g19` | ごん | うなぎのつぐないに、まず一（ひと）つ、いいことをしたぞ。 | Coi như chuộc tội con lươn, trước hết làm được một việc tốt. |
| `g20` | ナレーター | つぎの日（ひ）、兵十（ひょうじゅう）のほっぺたには、かすりきずがついていました。 | Hôm sau, trên má Hyōjū có một vết xước. |
| `g21` | 兵十 | だれがいわしなんかを投（な）げこんだんだろう。おれは、いわし屋（や）にどろぼうと思（おも）われて、ぶたれたんだ。 | Ai đã ném cá mòi vào nhà mình nhỉ. Mình bị người bán cá tưởng là kẻ trộm, bị đánh một trận. |
| 🤖 | StackChan | どろぼうと思（おも）われて、ぶたれた。 | *Bị động 「Vれる / られる」: bị (ai) làm gì. 思う → 思われる, ぶつ → ぶたれる.* |
| `g22` | ごん | しまった…。おれのせいで、兵十（ひょうじゅう）がぶたれてしまった。 <br>`emote sweat` | Hỏng rồi… Vì mình mà anh Hyōjū bị đánh. |

### 6. `forest` — 山のくり
`bg:forest` · light `day` · bgm `tender` · người: `gon`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g23` | ナレーター | ごんは、毎日（まいにち）、山（やま）でくりをひろって、兵十（ひょうじゅう）の家（いえ）へ持（も）っていくことにしました。 | Gon quyết định ngày nào cũng nhặt hạt dẻ trên núi mang đến nhà Hyōjū. |
| 🤖 | StackChan | 持（も）っていくことにしました。 | *「Vる + ことにする」: tự mình quyết định làm gì.* |
| 🎮 | **CHẠM** | Tìm 3 chỗ trong rừng: hai bụi hạt dẻ và một cây nấm tùng | spots `kuri1`, `kuri2`, `matsutake` |
| ✓ `g24` | ごん | まつたけもあった。兵十（ひょうじゅう）、よろこぶかなあ。 <br>`emote heart` | Có cả nấm tùng nữa. Không biết anh Hyōjū có vui không. |

### 7. `chestnuts` — まいにちのくり
`bg:hyoju_house` · light `dusk` · bgm `tender` · người: `gon_carry`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g25` | ナレーター | ごんは、だれにも見（み）られないように、そっと兵十（ひょうじゅう）の家（いえ）へ行（い）きました。 | Gon lặng lẽ đến nhà Hyōjū, để không ai nhìn thấy. |
| 🎮 | **KÉO** | Kéo bó hạt dẻ đặt vào cửa nhà Hyōjū | nhãn 「くり」 · điều khiển `gon_carry` |
| ✓ `g26` | ナレーター | つぎの日（ひ）も、そのつぎの日（ひ）も、ごんはくりを持（も）っていきました。まつたけも二（に）、三本（さんぼん）持（も）っていきました。 | Hôm sau, rồi hôm sau nữa, Gon vẫn mang hạt dẻ đến. Có hôm mang cả vài cây nấm tùng. |

### 8. `moon_night` — 月のいいばん
`bg:village_road` · light `night` · bgm `night` · người: `hyoju_walk`, `kasuke_walk`, `gon_sneak`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g27` | ナレーター | 月（つき）のいいばん、兵十（ひょうじゅう）と加助（かすけ）が話（はな）しながら歩（ある）いてきました。ごんは、そっとあとをつけました。 | Một đêm trăng sáng, Hyōjū và Kasuke vừa đi vừa nói chuyện. Gon rón rén đi theo sau. |
| 🎮 | **BẤM THEO NHỊP** | Bấm đúng nhịp bước chân của hai người để Gon đi theo không bị nghe thấy (6 nhịp) | nhãn 「そろり」 · `gon_sneak` |
| ✓ `g28` | 兵十 | このごろ、ふしぎなことがあるんだ。毎日（まいにち）、だれかがくりやまつたけを置（お）いていくんだよ。 | Dạo này có chuyện lạ lắm. Ngày nào cũng có ai đó để hạt dẻ với nấm tùng lại nhà tôi. |

### 9. `god_talk` — 神さまのしわざ
`bg:village_road` · light `night` · bgm `sad` · busts: left = 加助, right = 兵十

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g29` | 加助 | それは、きっと神（かみ）さまのしわざだ。おまえがひとりになったのを、かわいそうに思（おも）って…。 | Chắc chắn là ơn thần linh đấy. Thần thấy cậu giờ chỉ còn một mình, thương cậu nên… |
| `g30` | 加助 | 毎日（まいにち）、神（かみ）さまにお礼（れい）を言（い）うといいよ。 | Ngày nào cậu cũng nên cảm ơn thần linh đi. |
| `g31` | 兵十 | うん、そうするよ。 | Ừ, tôi sẽ làm vậy. |
| `g32` | ごん | へえ、つまらないな。くりを持（も）っていくのは、おれなのに…。 <br>`emote gloom · thought` | Hừm, chán thật. Người mang hạt dẻ đến là mình cơ mà… |

### 10. `last_visit` — そのあくる日
`bg:hyoju_house` · light `day` · bgm `none` → `sad` · người: `gon_carry`, `hyoju_gun`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g33` | ナレーター | そのあくる日（ひ）も、ごんはくりを持（も）って、兵十（ひょうじゅう）の家（いえ）へ出（で）かけました。 | Ngày hôm sau nữa, Gon lại mang hạt dẻ đến nhà Hyōjū. |
| 🎮 | **KÉO** | Kéo hạt dẻ vào trong nhà — lần cuối cùng | nhãn 「くり」 · `gon_carry` |
| ✓ `g34` | ナレーター | そのとき、兵十（ひょうじゅう）がふと顔（かお）をあげました。きつねが家（いえ）の中（なか）に入（はい）っていくのが見（み）えました。 | Đúng lúc đó, Hyōjū ngẩng lên. Anh thấy một con cáo đang đi vào trong nhà. |
| ✓ `g35` | 兵十 | あのごんぎつねめ、またいたずらをしに来（き）たな。 <br>`emote anger` | Lại là con cáo Gon đó, lại đến phá nữa đây. |
| ✓ `g36` | ナレーター | 兵十（ひょうじゅう）は鉄砲（てっぽう）を取（と）って、出（で）ようとするごんを、ドンとうちました。 <br>`sfx bang · light flash → dark 1.2 s` | Hyōjū cầm súng, nhắm vào Gon đang định đi ra, và nổ "đoàng". |

Diễn xuất: `hyoju_gun` giơ súng (clip) · khi `g36`: màn hình tối 1,2 s, không có hình bắn trúng.

### 11. `truth` — ごん、おまいだったのか
`bg:hyoju_house` · light `dusk` · bgm `sad` · người: `hyoju_kneel`, `gon_lying`

| id | Ai | Tiếng Nhật | Tiếng Việt |
| :-- | :-- | :-- | :-- |
| `g37` | ナレーター | 兵十（ひょうじゅう）はかけよってきました。土間（どま）を見（み）ると、くりがかためて置（お）いてありました。 | Hyōjū chạy lại. Nhìn xuống nền đất, anh thấy hạt dẻ được để gọn thành một đống. |
| `g38` | 兵十 | おや…。 | Ơ… |
| `g39` | 兵十 | ごん、おまいだったのか。いつも、くりをくれたのは。 <br>`voice 悲しみ` | Gon, là mày đấy sao. Người lúc nào cũng mang hạt dẻ cho tao. |
| `g40` | ナレーター | ごんは、ぐったりと目（め）をつぶったまま、うなずきました。 | Gon nhắm nghiền mắt, khẽ gật đầu. |
| `g41` | ナレーター | 兵十（ひょうじゅう）は、鉄砲（てっぽう）をばたりと取（と）り落（お）としました。青（あお）いけむりが、まだつつ口（ぐち）から細（ほそ）く出（で）ていました。 | Hyōjū buông rơi khẩu súng. Làn khói xanh vẫn còn bay lên mảnh mai từ nòng súng. |
| 🤖 | StackChan | 「ありがとう」と「ごめんなさい」は、言（い）えるうちに。 | *Gon chuộc lỗi bằng việc làm, nhưng không ai biết. Hãy nói lời cảm ơn và xin lỗi khi còn có thể. Vào Phòng đọc ôn 6 mẫu ngữ pháp nhé.* |

Tổng kết: *Hoàn thành 12 cảnh · 6 mẫu ngữ pháp N4 · 12 từ vựng.* Không có tương tác ở cảnh cuối (để người
xem lặng lại); khói xanh là một `motion` layer nhỏ.

## Giọng VOICEVOX (đề xuất — nghe thử trước khi chốt)

| Vai | Giọng | Lý do |
| :-- | :-- | :-- |
| ナレーター | 青山龍星 しっとり (84) | giọng kể đã kiểm chứng, trầm, hợp truyện buồn |
| ごん | 白上虎太郎 ふつう (12) / びくびく (33) khi sợ, hối hận | giọng cậu bé, khác hẳn người lớn |
| 兵十 | 玄野武宏 ノーマル (11) / 悲しみ (41) ở cảnh cuối | "earnest young male" đã kiểm chứng |
| 加助 | 剣崎雌雄 (21) | giọng nam lớn tuổi hơn |
| いわし売り | 雀松朱司 (52) | rao hàng to |

## Bài đọc (Phòng đọc) — dàn ý

1. **いたずらぎつね** (cảnh 0–2): Gon một mình, nghịch phá; con lươn của Hyōjū.
2. **ひがんばなの道** (3–4): đám tang mẹ Hyōjū; Gon hối hận (〜させる, 〜ばよかった).
3. **くりとまつたけ** (5–7): cá mòi và hiểu lầm (bị động); hạt dẻ mỗi ngày (〜ことにする).
4. **青いけむり** (8–11): thần linh; ngày cuối cùng.

Quiz (6): vì sao Gon thả cá? · Hyōjū muốn làm gì cho mẹ (〜させる)? · vì sao Hyōjū bị đánh (bị động)? ·
Kasuke nghĩ ai mang hạt dẻ? · Gon cảm thấy thế nào khi nghe vậy? · câu 「ごん、おまいだったのか」 nghĩa là gì?

## Từ vựng

| Từ | Đọc | Hán Việt | Nghĩa |
| :-- | :-- | :-- | :-- |
| きつね | きつね | — | con cáo |
| いたずら | いたずら | — | trò nghịch |
| ひとりぼっち | ひとりぼっち | — | một mình, cô độc |
| 網 | あみ | VÕNG | cái lưới |
| うなぎ | うなぎ | — | con lươn |
| お葬式 | おそうしき | TÁNG THỨC | đám tang |
| いわし | いわし | — | cá mòi |
| 栗 | くり | LẬT | hạt dẻ |
| 松たけ | まつたけ | TÙNG | nấm tùng |
| 神さま | かみさま | THẦN | thần linh |
| 鉄砲 | てっぽう | THIẾT PHÁO | khẩu súng |
| けむり | けむり | (煙 YÊN) | khói |

## Tranh — kế hoạch

Chi tiết và prompt: [`PROMPTS.md`](./PROMPTS.md) · bố cục ảnh nền: `layout_<cảnh>.png` / `grid_<cảnh>.png`
(sinh bằng `layout_guides.py` từ toạ độ của bản nháp) · `art.json` (tư thế đo cỡ bằng `prescale: auto`).

| Đợt | Nội dung | Ảnh | Clip |
| :-- | :-- | --: | --: |
| 1 | 4 thẻ nhân vật (ごん, 兵十, 加助, いわし売り) · 3 sheet biểu cảm · 7 ảnh nền (`fox_hole`, `village_field`, `riverside`, `funeral_field`, `village_road` — dùng cả cho hoàng hôn và đêm trăng, `forest`, `hyoju_house`) | 14 | 0 |
| 2 | 9 tư thế tĩnh (ごん ngồi / núp / lươn quấn cổ / nằm; 兵十 lưới / bài vị / súng; 加助 đi; người bán rao) · 1 tấm 5 đồ vật | 10 | 0 |
| 3 | ①ごん chạy · ②ごん rón rén + ngậm hạt dẻ · ③ごん đào + nhặt · ④兵十 đi · quát · quỳ | 0 | 4 |
| | **Tổng** | **24** | **4** |

Ghi chú tranh:
- **Gon là cáo** — `head` đo cỡ đầu bằng màu lông cam ở mặt (lấy từ thẻ nhân vật). Video động vật chạy/nhảy
  là thứ Veo làm tốt nhất.
- Đám tang có **ảnh nền riêng** (`funeral_field`): đoàn người áo trắng vẽ nhỏ ở xa trong ảnh, để khỏi làm thêm
  nhân vật và không lộ sang các cảnh khác; chỉ 兵十 ôm bài vị là người (`people`) để chạm vào.
- Hoa bỉ ngạn đỏ (ひがんばな) là hình ảnh đặc trưng: ở `riverside` và `funeral_field`.
- Cảnh 10–11 không vẽ cảnh bắn trúng hay máu: tiếng nổ, rung màn hình, Gon mờ đi; rồi Gon nằm nhắm mắt.

## Đã chốt (29/11/2026)

Kết thúc nhẹ (không có chữ 死ぬ cho Gon) · 12 cảnh · 8 tương tác · giọng như bảng trên (nghe thử khi tạo).

## Cần bạn quyết (đã chốt — giữ để tham khảo)

1. Giữ kết thúc theo nguyên tác (Gon chết, chỉ gợi ý nhẹ) — hay nhẹ hơn nữa (để mở: Gon nhắm mắt, không nói chết)?
   Bản nháp đang theo cách thứ hai: không có chữ 死ぬ cho Gon, chỉ 「ぐったりと目をつぶったまま、うなずきました」.
2. 12 cảnh · 8 tương tác như trên, hay rút gọn (bỏ `pranks` hoặc gộp `chestnuts` vào `forest`)?
3. Giọng ごん: 白上虎太郎 hay giọng khác (bạn nghe thử 2–3 giọng trước khi tạo cả bộ)?
