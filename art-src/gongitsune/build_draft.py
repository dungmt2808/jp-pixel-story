"""Generates art-src/gongitsune/story.draft.json (cinema schema) from compact scene data."""
import json
import re
import sys
from pathlib import Path

OUT = Path(sys.argv[1])
SID = "gongitsune"
A = f"/stories/{SID}/assets"

VOICES = {
    "narrator": {"label": "ナレーター", "speakerId": 84, "speedScale": 0.9, "intonationScale": 1.05, "pauseLengthScale": 1.15},
    "gon": {"label": "ごん", "speakerId": 12, "speedScale": 0.95, "intonationScale": 1.12, "pauseLengthScale": 1.05},
    "hyoju": {"label": "兵十", "speakerId": 11, "speedScale": 0.92, "intonationScale": 1.05, "pauseLengthScale": 1.1},
    "kasuke": {"label": "加助", "speakerId": 21, "speedScale": 0.9, "intonationScale": 1.05, "pauseLengthScale": 1.1},
    "iwashi": {"label": "いわし売り", "speakerId": 52, "speedScale": 1.0, "intonationScale": 1.25, "pauseLengthScale": 1.0},
}
TTS_FIX = [("兵十", "ひょうじゅう"), ("加助", "かすけ"), ("十日", "とおか"), ("二、三本", "にさんぼん"), ("つつ口", "つつぐち")]


def plain(ruby: str) -> str:
    return re.sub(r"\{([^|}]+)\|[^}]+\}", r"\1", ruby)


def L(lid, voice, ruby, vi, **extra):
    d = {"id": lid, "voice": voice, "speakerLabel": VOICES[voice]["label"], "jaPlain": plain(ruby), "jaRuby": ruby, "vi": vi}
    tts = d["jaPlain"]
    for a, b in TTS_FIX:
        tts = tts.replace(a, b)
    if tts != d["jaPlain"]:
        d["ttsText"] = tts
    d.update(extra)
    return d


def tip(after, mood, text, ja, **extra):
    return {"after": after, "mood": mood, "text": text, "ja": ja, **extra}


def P(kind, x, y, pose, **extra):
    return {"kind": f"sprite:{kind}", "x": x, "y": y, "face": extra.pop("face", "right"), "pose": pose, **extra}


H = "{兵十|ひょうじゅう}"
scenes = []

# motion vocabulary (web/src/engine/sceneMotion.ts) -------------------------------------------------
WINDOW = [246, 96]  # village_road: the barred window of Hyoju's house
ROOF_SMOKE = [[272, 22]]  # village_road: the smoke hole at the ridge of the thatched roof


def glow(at, r, color="#ffd9a0", **kw):
    return {"type": "glow", "at": at, "r": r, "color": color, **kw}


def lamp(at, core=10, halo=38, **kw):
    """A light at night: a bright core and a wide warm halo, both over the moonlit grade."""
    return [glow(at, core, "#fff0b8", lit=True, min=0.8, max=1.0, **kw),
            glow(at, halo, "#ffb85a", lit=True, min=0.45, max=0.7, **kw)]


MOON = [glow([128, 22], 7, "#fffbe8", lit=True, min=0.95, max=1.0, period=9),
        glow([128, 22], 34, "#c8d8ff", lit=True, min=0.3, max=0.45, period=9)]


def puff(at, step, color="#e8f2ff", height=10):
    """A short burst of puffs where the player just put something (a splash, a little dust)."""
    return {"type": "steam", "at": [at], "rate": 4, "height": height, "color": color,
            "startOn": {"step": step}, "endOn": {"step": step, "delay": 0.7}, "fadeSec": 0.2}

# 0 intro ------------------------------------------------------------------------------------------
scenes.append({
    "id": "intro", "type": "cinema_intro", "backdrop": "bg:fox_hole", "light": "dusk", "bgm": "calm",
    "titleCard": {"title": "ごんぎつね", "subtitle": "Truyện Nhật Bản · JLPT N4 · Cáo nhỏ Gon",
                  "credit": "Nguyên tác: 新美南吉 (Niimi Nankichi) · jp-pixel-story · StackChan đồng hành"},
    "actionLabel": "BẮT ĐẦU",
    "overlays": ["leaves"],
    "motion": [glow([170, 12], 150, "#ffb27a", period=7, min=0.25, max=0.55)],
    "people": {"gon": P("gon_poses", 150, 184, "sit")},
    "lines": [
        L("g01", "narrator", "むかし、ある{村|むら}の{近|ちか}くの{山|やま}に、「ごん」という{小|ちい}さなきつねが{住|す}んでいました。",
          "Ngày xưa, trên ngọn núi gần một ngôi làng, có một chú cáo nhỏ tên là Gon."),
        L("g02", "narrator", "ごんは、ひとりぼっちでした。だから、{毎日|まいにち}{村|むら}へ{出|で}かけては、いたずらばかりしていました。",
          "Gon chỉ có một mình. Vì vậy, ngày nào nó cũng xuống làng và chỉ toàn nghịch phá."),
    ],
    "tips": [tip(1, "sad", "Hôm nay là ごんぎつね — truyện buồn nổi tiếng nhất trong sách giáo khoa Nhật. Chuẩn bị khăn giấy nhé…",
                 "ごんぎつねのお{話|はなし}だよ。")],
})

# 1 pranks -----------------------------------------------------------------------------------------
scenes.append({
    "id": "pranks", "type": "cinema_explore", "backdrop": "bg:village_field", "light": "day", "bgm": "happy",
    "stamp": "いたずらぎつね", "actors": [],
    "labels": [{"text": "{畑|はたけ}", "sub": "ruộng khoai", "x": 52, "y": 118, "to": [78, 150]},
               {"text": "とうがらし", "sub": "ớt phơi", "x": 216, "y": 46, "to": [252, 82]}],
    "overlays": ["leaves"],
    "people": {"gon": P("gon_poses", -30, 186, "stand")},
    "cues": [{"line": 0, "people": [{"who": "gon", "walkTo": 170, "speed": 34}]},
             {"spot": "imo", "people": [{"who": "gon", "walkTo": 110, "speed": 70, "then": "dig"}]},
             {"spot": "togarashi", "people": [{"who": "gon", "walkTo": 232, "speed": 70}]},
             {"spot": "togarashi", "delay": 1.0, "people": [{"who": "gon", "hop": 1.2}]}],
    "lines": [L("g03", "narrator", "{畑|はたけ}のいもをほったり、ほしてあるとうがらしをむしったりしました。",
                "Nó đào khoai ngoài ruộng, giật mấy chùm ớt đang phơi.")],
    "interaction": {
        "type": "tap", "hint": "Chạm 2 chỗ để Gon nghịch: ruộng khoai và dàn ớt phơi", "actors": [],
        "spots": [{"id": "imo", "x": 80, "y": 160, "r": 14, "label": "いもをほる", "labelVi": "đào khoai"},
                  {"id": "togarashi", "x": 252, "y": 86, "r": 14, "label": "むしる", "labelVi": "giật ớt"}],
        "doneLine": L("g04", "gon", "へへっ、おもしろいなあ。", "Hì hì, vui ghê.", emote="note", emoteWho="gon"),
    },
    "actionLabel": "RA SÔNG →",
})

# 2 river_eel --------------------------------------------------------------------------------------
scenes.append({
    "id": "river_eel", "type": "cinema_explore", "backdrop": "bg:riverside", "light": "day", "bgm": "calm",
    "stamp": "{川|かわ}のうなぎ", "actors": [],
    "labels": [{"text": "{網|あみ}", "sub": "cái lưới", "x": 40, "y": 70, "to": [112, 130]},
               {"text": "びく", "sub": "giỏ đựng cá", "x": 236, "y": 128, "to": [206, 170]}],
    "motion": [{"type": "shimmer", "rect": [0, 102, 320, 46], "minLuma": 150, "speed": 1.2},
               puff([150, 126], 1), puff([184, 122], 2), puff([218, 126], 3)],
    "people": {"hyoju_net": P("hyoju_poses", 86, 172, "net"),
               "gon": P("gon_poses", 262, 188, "peek", face="left")},
    "lines": [
        L("g05", "narrator", "{雨|あめ}があがった{日|ひ}、ごんは{川|かわ}へ{行|い}きました。{川|かわ}の{中|なか}で、" + H + "が{網|あみ}で{魚|さかな}をとっていました。",
          "Hôm trời tạnh mưa, Gon ra sông. Dưới sông, anh Hyōjū đang giăng lưới bắt cá."),
        L("g06", "hyoju", "よし、{大|おお}きなうなぎだ。びくに{入|い}れておこう。", "Được rồi, con lươn to đây. Bỏ vào giỏ đã."),
        L("g07", "narrator", H + "がはなれたとき、ごんはまた、いたずらをしようとしました。",
          "Khi Hyōjū đi ra chỗ khác, Gon lại định giở trò nghịch.", emoteWho="gon", camera="push"),
    ],
    "tips": [tip(2, "think", "「Vよう + とする」: định làm / sắp làm (mà chưa làm xong).", "いたずらをしようとしました。")],
    "interaction": {
        "type": "drag", "hint": "Kéo 3 con cá trong giỏ thả lại xuống sông", "actors": [],
        "items": [{"id": "fish1", "item": "fish", "from": [190, 168], "to": [150, 126], "label": "{魚|さかな}", "labelVi": "cá"},
                  {"id": "fish2", "item": "fish", "from": [210, 176], "to": [184, 122], "label": "{魚|さかな}", "labelVi": "cá"},
                  {"id": "fish3", "item": "fish", "from": [229, 166], "to": [218, 126], "label": "{魚|さかな}", "labelVi": "cá"}],
        "doneLines": [
            L("g08", "narrator", "さいごに、うなぎを{取|と}ろうとすると、うなぎがごんの{首|くび}にまきついてしまいました。",
              "Cuối cùng, Gon định bắt con lươn thì con lươn quấn chặt lấy cổ nó.", sfx="whoosh"),
            L("g09", "hyoju", "うわあ、ぬすっとぎつねめ！", "Á, đồ cáo ăn trộm!", emote="anger", camera="punch"),
            L("g10", "narrator", "ごんは、うなぎを{首|くび}にまいたまま、いっしょうけんめいにげました。",
              "Gon cứ thế chạy trối chết, con lươn vẫn quấn quanh cổ."),
        ],
    },
    "cues": [{"line": 2, "actors": [], "people": [{"who": "hyoju_net", "walkTo": -40, "speed": 30, "then": "exit"}]},
             {"doneLine": 0, "people": [{"who": "gon", "pose": "eel"}]},
                 {"doneLine": 2, "people": [{"who": "gon", "pose": "run", "walkTo": 360, "speed": 90, "then": "exit"}]}],
    "actionLabel": "MƯỜI NGÀY SAU →",
})

# 3 funeral ----------------------------------------------------------------------------------------
scenes.append({
    "id": "funeral", "type": "cinema_explore", "backdrop": "bg:funeral_field", "light": "day", "bgm": "sad",
    "stamp": "ひがんばなの{道|みち}", "actors": [],
    "labels": [{"text": "ひがんばな", "sub": "hoa bỉ ngạn", "x": 28, "y": 104, "to": [24, 136]}],
    "overlays": ["leaves"],
    "people": {"hyoju_ihai": P("hyoju_poses", 196, 176, "ihai"),
               "gon": P("gon_poses", 56, 190, "peek")},
    "lines": [L("g11", "narrator", "{十日|とおか}ほどたって、{村|むら}でお{葬式|そうしき}がありました。{赤|あか}いひがんばなが、{道|みち}にたくさんさいていました。",
                "Chừng mười ngày sau, trong làng có đám tang. Hoa bỉ ngạn đỏ nở đầy ven đường.")],
    "interaction": {
        "type": "tap", "hint": "Chạm vào người mặc áo trắng ôm bài vị để Gon nhìn rõ", "actors": [],
        "spots": [{"id": "ihai", "x": 204, "y": 128, "r": 12, "label": "だれ？", "labelVi": "ai vậy?"}],
        "doneLines": [
            L("g12", "gon", "あ、" + H + "だ。いはいを{持|も}っている。…{死|し}んだのは、" + H + "のおっかあだ。",
              "A, anh Hyōjū. Anh ấy ôm bài vị… Người mất là mẹ của anh ấy.", emote="shock", emoteWho="gon", camera="push"),
            L("g13", "narrator", H + "の{顔|かお}は、いつもとちがって、とても{悲|かな}しそうでした。",
              "Gương mặt Hyōjū không như mọi ngày, trông buồn vô cùng.", emoteWho="hyoju_ihai", camera="close"),
        ],
    },
    "tips": [tip(-1, "sad", "「Aい bỏ い + そう」: trông có vẻ… (nhìn bề ngoài mà đoán).", "{悲|かな}しそうでした。")],
    "actionLabel": "ĐÊM ẤY →",
})

# 4 regret -----------------------------------------------------------------------------------------
scenes.append({
    "id": "regret", "type": "cinema_explore", "backdrop": "bg:fox_hole", "light": "moonlit", "bgm": "sad",
    "stamp": "{穴|あな}の{中|なか}で", "actors": ["left"],
    "overlays": ["fireflies"],
    "motion": [glow([90, 160], 26, "#ffcf8a", period=5, min=0.3, max=0.55, lit=True)],
    "lines": [
        L("g14", "gon", H + "のおっかあは、{病気|びょうき}で、うなぎが{食|た}べたいと{言|い}ったんだろう。",
          "Chắc mẹ anh Hyōjū bị ốm, và đã nói muốn ăn lươn."),
        L("g15", "gon", H + "は、おっかあにうなぎを{食|た}べさせたかったんだ。", "Anh Hyōjū muốn cho mẹ ăn lươn."),
        L("g16", "gon", "それなのに、おれがとってしまった…。あんないたずら、しなければよかった。",
          "Vậy mà mình lại lấy mất… Giá mà đừng nghịch như thế.", emote="gloom", camera="push"),
    ],
    "tips": [tip(1, "think", "Thể sai khiến 「Vさせる」: cho / bắt ai làm gì. {食|た}べる → {食|た}べさせる (cho ăn).",
                 "おっかあにうなぎを{食|た}べさせたかった。"),
             tip(2, "cry", "「〜ばよかった」: giá mà… (hối tiếc). しない → しなければ + よかった.", "しなければよかった。")],
    "actionLabel": "TIẾP →",
})

# 5 sardines ---------------------------------------------------------------------------------------
scenes.append({
    "id": "sardines", "type": "cinema_explore", "backdrop": "bg:village_road", "light": "day", "bgm": "calm",
    "stamp": "いわし{売|う}り", "actors": [],
    "labels": [{"text": H + "の{家|いえ}", "sub": "nhà Hyōjū", "x": 214, "y": 30, "to": [252, 70]}],
    "motion": [{"type": "steam", "at": ROOF_SMOKE, "rate": 0.7, "height": 26, "color": "#e6e2d6"},
               puff(WINDOW, 1, "#f2efe4", 8), puff(WINDOW, 2, "#f2efe4", 8), puff(WINDOW, 3, "#f2efe4", 8)],
    "people": {"iwashi": P("iwashi_poses", 112, 182, "call"),
               "gon": P("gon_poses", 44, 188, "peek")},
    "lines": [
        L("g17", "gon", "おれと{同|おな}じ、ひとりぼっちの" + H + "か。", "Anh Hyōjū giờ cũng một mình, giống mình."),
        L("g18", "iwashi", "いわしのやすうりだあ！いきのいいいわしだあ！", "Cá mòi bán rẻ đây! Cá mòi tươi rói đây!", emoteWho="iwashi"),
    ],
    "interaction": {
        "type": "drag", "hint": "Kéo cá mòi từ giỏ người bán, ném qua cửa sổ nhà Hyōjū", "actors": [],
        "items": [{"id": f"iw{i}", "item": "iwashi", "from": [[88, 136], [126, 132], [146, 140]][i], "to": [246, 96], "label": "いわし", "labelVi": "cá mòi"}
                  for i in range(3)],
        "doneLines": [
            L("g19", "gon", "うなぎのつぐないに、まず{一|ひと}つ、いいことをしたぞ。",
              "Coi như chuộc tội con lươn, trước hết làm được một việc tốt.", emote="heart", emoteWho="gon"),
            L("g20", "narrator", "つぎの{日|ひ}、" + H + "のほっぺたには、かすりきずがついていました。", "Hôm sau, trên má Hyōjū có một vết xước."),
            L("g21", "hyoju", "だれがいわしなんかを{投|な}げこんだんだろう。おれは、いわし{屋|や}にどろぼうと{思|おも}われて、ぶたれたんだ。",
              "Ai đã ném cá mòi vào nhà mình nhỉ. Mình bị người bán cá tưởng là kẻ trộm, bị đánh một trận.", emote="sweat"),
            L("g22", "gon", "しまった…。おれのせいで、" + H + "がぶたれてしまった。", "Hỏng rồi… Vì mình mà anh Hyōjū bị đánh.", emote="sweat", emoteWho="gon", camera="push"),
        ],
        "actors": [],
    },
    "cues": [{"line": 1, "people": [{"who": "iwashi", "hop": 1.6}]},
             {"doneLine": 1, "actors": ["right"]}],
    "tips": [tip(-1, "sad", "Bị động 「Vれる / られる」: bị (ai) làm gì. {思|おも}う → {思|おも}われる, ぶつ → ぶたれる.",
                 "どろぼうと{思|おも}われて、ぶたれた。")],
    "actionLabel": "LÊN NÚI →",
})

# 6 forest -----------------------------------------------------------------------------------------
scenes.append({
    "id": "forest", "type": "cinema_explore", "backdrop": "bg:forest", "light": "day", "bgm": "tender",
    "stamp": "{山|やま}のくり", "actors": [],
    "overlays": ["light_rays", "leaves"],
    "people": {"gon": P("gon_poses", 160, 188, "stand")},
    # Gon runs beside each find and turns to it (his head is ~30 px ahead of his feet)
    "cues": [{"spot": "kuri1", "people": [{"who": "gon", "walkTo": 95, "speed": 70, "then": "pick"}]},
             {"spot": "kuri1", "delay": 2.2, "people": [{"who": "gon", "face": "left"}]},
             {"spot": "kuri2", "people": [{"who": "gon", "walkTo": 92, "speed": 70, "then": "pick"}]},
             {"spot": "kuri2", "delay": 2.2, "people": [{"who": "gon", "face": "right"}]},
             {"spot": "matsutake", "people": [{"who": "gon", "walkTo": 210, "speed": 70, "then": "pick"}]},
             {"spot": "matsutake", "delay": 2.2, "people": [{"who": "gon", "face": "right"}]},
             {"done": True, "delay": 0.4, "people": [{"who": "gon", "pose": "stand", "hop": 1.0}]}],
    "lines": [L("g23", "narrator", "ごんは、{毎日|まいにち}、{山|やま}でくりをひろって、" + H + "の{家|いえ}へ{持|も}っていくことにしました。",
                "Gon quyết định ngày nào cũng nhặt hạt dẻ trên núi mang đến nhà Hyōjū.")],
    "tips": [tip(0, "think", "「Vる + ことにする」: tự mình quyết định làm gì.", "{持|も}っていくことにしました。")],
    "interaction": {
        "type": "tap", "hint": "Tìm 3 chỗ trong rừng: hai bụi hạt dẻ và một cây nấm tùng", "actors": [],
        "spots": [{"id": "kuri1", "x": 65, "y": 149, "r": 12, "item": "kuri", "label": "くり", "labelVi": "hạt dẻ"},
                  {"id": "kuri2", "x": 122, "y": 165, "r": 12, "item": "kuri", "label": "くり", "labelVi": "hạt dẻ"},
                  {"id": "matsutake", "x": 240, "y": 160, "r": 12, "item": "matsutake", "label": "{松|まつ}たけ", "labelVi": "nấm tùng"}],
        "doneLine": L("g24", "gon", "まつたけもあった。" + H + "、よろこぶかなあ。", "Có cả nấm tùng nữa. Không biết anh Hyōjū có vui không.",
                      emote="heart", emoteWho="gon"),
    },
    "actionLabel": "ĐẾN NHÀ HYŌJŪ →",
})

# 7 chestnuts --------------------------------------------------------------------------------------
scenes.append({
    "id": "chestnuts", "type": "cinema_explore", "backdrop": "bg:village_road", "light": "dusk", "bgm": "tender",
    "stamp": "まいにちのくり", "actors": [],
    "overlays": ["leaves"],
    "motion": [{"type": "steam", "at": ROOF_SMOKE, "rate": 0.8, "height": 28, "color": "#d9cfc2"},
               glow(WINDOW, 22, "#ffc46a", period=4, min=0.45, max=0.7, lit=True)],
    "people": {"gon_carry": P("gon_poses", -30, 188, "walk")},
    "cues": [{"line": 0, "people": [{"who": "gon_carry", "walkTo": 196, "speed": 30, "then": "stand"}]},
             {"done": True, "delay": 0.3, "people": [{"who": "gon_carry", "walkTo": -40, "speed": 80, "then": "exit"}]}],
    "lines": [L("g25", "narrator", "ごんは、だれにも{見|み}られないように、そっと" + H + "の{家|いえ}へ{行|い}きました。",
                "Gon lặng lẽ đến nhà Hyōjū, để không ai nhìn thấy.")],
    "interaction": {
        "type": "drag", "hint": "Kéo bó hạt dẻ đặt vào cửa nhà Hyōjū", "actors": [],
        "items": [{"id": "kuri", "item": "kuri_pile", "from": [214, 176], "to": [284, 164], "label": "くり", "labelVi": "hạt dẻ"}],
        "doneLine": L("g26", "narrator", "つぎの{日|ひ}も、そのつぎの{日|ひ}も、ごんはくりを{持|も}っていきました。まつたけも{二|に}、{三本|さんぼん}{持|も}っていきました。",
                      "Hôm sau, rồi hôm sau nữa, Gon vẫn mang hạt dẻ đến. Có hôm mang cả vài cây nấm tùng."),
    },
    "actionLabel": "ĐÊM TRĂNG →",
})

# 8 moon_night -------------------------------------------------------------------------------------
scenes.append({
    "id": "moon_night", "type": "cinema_explore", "backdrop": "bg:village_road", "light": "moonlit", "bgm": "night",
    "stamp": "{月|つき}のいいばん", "actors": [],
    "overlays": ["fireflies"],
    "motion": MOON + lamp(WINDOW, 10, 22, period=4) + lamp([36, -48], 8, 34, follow="kasuke_walk", flicker=True),
    "people": {"hyoju_walk": P("hyoju_poses", 150, 186, "walk"),
               "kasuke_walk": P("kasuke_poses", 112, 186, "walk"),
               "gon_sneak": P("gon_poses", 30, 190, "sneak")},
    # they walk and talk while the narrator speaks, then stop mid-stride (a walk frame, not the net pose);
    # every beat the player keeps, Gon creeps one step closer
    "cues": [{"line": 0, "people": [{"who": "kasuke_walk", "walkTo": 150, "speed": 12, "then": "walk"},
                                    {"who": "hyoju_walk", "walkTo": 206, "speed": 12, "then": "walk"}]}]
            + [{"step": k, "people": [{"who": "gon_sneak", "walkTo": 30 + 12 * k, "speed": 24, "then": "sneak"}]}
               for k in range(1, 7)],
    "lines": [L("g27", "narrator", "{月|つき}のいいばん、" + H + "と{加助|かすけ}が{話|はな}しながら{歩|ある}いてきました。ごんは、そっとあとをつけました。",
                "Một đêm trăng sáng, Hyōjū và Kasuke vừa đi vừa nói chuyện. Gon rón rén đi theo sau.")],
    "interaction": {
        "type": "pump", "hint": "Bấm đúng nhịp bước chân để Gon đi theo mà không bị nghe thấy (6 nhịp)", "actors": [],
        "pump": {"x": 64, "y": 44, "r": 16, "count": 6, "label": "そろり", "sfx": "pop", "beatSec": 0.9},
        "drive": {"who": "gon_sneak", "pose": "sneak", "by": "step", "stepSec": 0.4},
    },
    "actionLabel": "NGHE TIẾP →",
})

# 9 god_talk ---------------------------------------------------------------------------------------
scenes.append({
    "id": "god_talk", "type": "cinema_explore", "backdrop": "bg:village_road", "light": "moonlit", "bgm": "sad",
    "stamp": "{神|かみ}さまのしわざ", "actors": ["left", "right"],
    "overlays": ["fireflies"],
    "motion": MOON + lamp(WINDOW, 10, 22, period=4),
    "cast": {"left": {"voice": "kasuke", "sprite": "kasuke", "rig": "kasuke", "idleClip": "idle", "talkClip": "talk"}},
    "lines": [
        # the talk the player crept up to hear: a dialogue shot (busts), not the walkers still on stage
        L("g28", "hyoju", "このごろ、ふしぎなことがあるんだ。{毎日|まいにち}、だれかがくりやまつたけを{置|お}いていくんだよ。",
          "Dạo này có chuyện lạ lắm. Ngày nào cũng có ai đó để hạt dẻ với nấm tùng lại nhà tôi."),
        L("g29", "kasuke", "それは、きっと{神|かみ}さまのしわざだ。おまえがひとりになったのを、かわいそうに{思|おも}って…。",
          "Chắc chắn là ơn thần linh đấy. Thần thấy cậu giờ chỉ còn một mình, thương cậu nên…"),
        L("g30", "kasuke", "{毎日|まいにち}、{神|かみ}さまにお{礼|れい}を{言|い}うといいよ。", "Ngày nào cậu cũng nên cảm ơn thần linh đi."),
        L("g31", "hyoju", "うん、そうするよ。", "Ừ, tôi sẽ làm vậy."),
        L("g32", "gon", "へえ、つまらないな。くりを{持|も}っていくのは、おれなのに…。",
          "Hừm, chán thật. Người mang hạt dẻ đến là mình cơ mà…", emote="gloom"),
    ],
    "cues": [{"line": 4, "actors": []}],
    "actionLabel": "HÔM SAU →",
})

# 10 last_visit ------------------------------------------------------------------------------------
scenes.append({
    "id": "last_visit", "type": "cinema_explore", "backdrop": "bg:hyoju_house", "light": "day", "bgm": "none",
    "stamp": "そのあくる{日|ひ}", "actors": [],
    "overlays": ["light_rays"],
    "motion": [glow([238, 128], 34, "#fff4c8", lit=True, fadeSec=0.12,
                    startOn={"doneLine": 2, "delay": 4.2}, endOn={"doneLine": 2, "delay": 4.45})],
    "people": {"gon_carry": P("gon_poses", 30, 188, "walk"),
               "hyoju_gun": P("hyoju_poses", 290, 184, "gun", face="left", hidden=True)},
    "lines": [L("g33", "narrator", "そのあくる{日|ひ}も、ごんはくりを{持|も}って、" + H + "の{家|いえ}へ{出|で}かけました。",
                "Ngày hôm sau nữa, Gon lại mang hạt dẻ đến nhà Hyōjū.")],
    "interaction": {
        "type": "drag", "hint": "Kéo hạt dẻ vào trong nhà — lần cuối cùng", "actors": [],
        "items": [{"id": "kuri", "item": "kuri_pile", "from": [108, 176], "to": [168, 180], "label": "くり", "labelVi": "hạt dẻ"}],
        "doneLines": [
            L("g34", "narrator", "そのとき、" + H + "がふと{顔|かお}をあげました。きつねが{家|いえ}の{中|なか}に{入|はい}っていくのが{見|み}えました。",
              "Đúng lúc đó, Hyōjū ngẩng lên. Anh thấy một con cáo đang đi vào trong nhà."),
            L("g35", "hyoju", "あのごんぎつねめ、またいたずらをしに{来|き}たな。", "Lại là con cáo Gon đó, lại đến phá nữa đây.",
              emote="anger", emoteWho="hyoju_gun"),
            L("g36", "narrator", H + "は{鉄砲|てっぽう}を{取|と}って、{出|で}ようとするごんを、ドンとうちました。",
              "Hyōjū cầm súng, nhắm vào Gon đang định đi ra, và nổ \"đoàng\".", sfx="shock", camera="shake"),
        ],
    },
    "cues": [{"line": 0, "people": [{"who": "gon_carry", "walkTo": 92, "speed": 26, "then": "stand"}]},
             {"doneLine": 0, "people": [{"who": "hyoju_gun", "show": True, "fadeIn": 0.3}]},
                 {"doneLine": 2, "people": [{"who": "gon_carry", "fadeOut": 0.8}]}],
    "actionLabel": "…",
})

# 11 truth (outro) ---------------------------------------------------------------------------------
scenes.append({
    "id": "truth", "type": "cinema_outro", "backdrop": "bg:hyoju_house", "light": "dusk", "bgm": "sad",
    "stamp": "ごん、おまいだったのか", "actors": [],
    "people": {"hyoju_kneel": P("hyoju_poses", 252, 186, "walk", face="left"),
               "gon_lying": P("gon_poses", 92, 190, "lying"),
               "gun": P("gun_prop", 196, 186, "floor"),
               "bot": {"kind": "stackchan", "x": 286, "y": 176, "wear": {"head": "leaf"}}},
    "overlays": ["light_rays"],
    "motion": [{"type": "steam", "at": [[226, 178]], "rate": 0.6, "height": 22, "color": "#b8c8e8"}],
    # 兵十はかけよってきました: he runs up to Gon and kneels beside him
    "cues": [{"line": 0, "people": [{"who": "hyoju_kneel", "walkTo": 150, "speed": 36, "then": "kneel"}]}],
    "lines": [
        L("g37", "narrator", H + "はかけよってきました。{土間|どま}を{見|み}ると、くりがかためて{置|お}いてありました。",
          "Hyōjū chạy lại. Nhìn xuống nền đất, anh thấy hạt dẻ được để gọn thành một đống."),
        L("g38", "hyoju", "おや…。", "Ơ…", emote="question", emoteWho="hyoju_kneel"),
        L("g39", "hyoju", "ごん、おまいだったのか。いつも、くりをくれたのは。", "Gon, là mày đấy sao. Người lúc nào cũng mang hạt dẻ cho tao.",
          speakerId=41, emoteWho="hyoju_kneel", camera="push"),
        L("g40", "narrator", "ごんは、ぐったりと{目|め}をつぶったまま、うなずきました。", "Gon nhắm nghiền mắt, khẽ gật đầu.",
          emoteWho="gon_lying", camera="close"),
        L("g41", "narrator", H + "は、{鉄砲|てっぽう}をばたりと{取|と}り{落|お}としました。{青|あお}いけむりが、まだつつ{口|ぐち}から{細|ほそ}く{出|で}ていました。",
          "Hyōjū buông rơi khẩu súng. Làn khói xanh vẫn còn bay lên mảnh mai từ nòng súng.", camera="pan_right"),
    ],
    "tips": [tip(4, "cry", "Gon chuộc lỗi bằng việc làm, nhưng không ai biết. Hãy nói lời cảm ơn và xin lỗi khi còn có thể. Vào Phòng đọc ôn 6 mẫu ngữ pháp nhé.",
                 "「ありがとう」と「ごめんなさい」は、{言|い}えるうちに。", who="bot")],
    "summary": "Hoàn thành 12 cảnh · 6 mẫu ngữ pháp N4 · 12 từ vựng.",
    "outroLabels": {"reading": "ĐỌC BÀI 4 CHƯƠNG", "dictation": "NGHE CHÉP", "card": "THẺ NHÂN VẬT", "replay": "XEM LẠI"},
})

# reading ------------------------------------------------------------------------------------------
def R(rid, ruby, vi, vocab=()):
    d = L(rid, "narrator", ruby, vi)
    d.pop("speakerLabel")
    d["highlightVocabIds"] = list(vocab)
    return d

sentences = [
    R("r01", "むかし、{山|やま}の{中|なか}に、ごんという{小|ちい}さなきつねが、ひとりぼっちで{住|す}んでいました。",
      "Ngày xưa, trong núi có một chú cáo nhỏ tên Gon sống một mình.", ["kitsune", "hitoribocchi"]),
    R("r02", "ごんは{毎日|まいにち}{村|むら}へ{出|で}かけて、いたずらばかりしていました。", "Ngày nào Gon cũng xuống làng và chỉ toàn nghịch phá.", ["itazura"]),
    R("r03", "ある{日|ひ}、ごんは" + H + "が{網|あみ}でとったうなぎを、{取|と}ろうとしました。",
      "Một hôm, Gon định lấy con lươn Hyōjū bắt bằng lưới.", ["ami", "unagi"]),
    R("r04", "うなぎはごんの{首|くび}にまきつき、ごんはそのままにげてしまいました。", "Con lươn quấn cổ Gon, và Gon cứ thế bỏ chạy.", ["unagi"]),
    R("r05", "{十日|とおか}ほどたって、" + H + "のおっかあのお{葬式|そうしき}がありました。", "Chừng mười ngày sau, có đám tang mẹ Hyōjū.", ["soushiki"]),
    R("r06", H + "は、とても{悲|かな}しそうな{顔|かお}をしていました。", "Hyōjū mang gương mặt trông rất buồn."),
    R("r07", H + "は、{病気|びょうき}のおっかあにうなぎを{食|た}べさせたかったのです。", "Hyōjū đã muốn cho người mẹ ốm ăn lươn.", ["unagi"]),
    R("r08", "ごんは「あんないたずら、しなければよかった」と{思|おも}いました。", "Gon nghĩ: \"Giá mà mình đừng nghịch như thế.\"", ["itazura"]),
    R("r09", "ごんは、いわしを" + H + "の{家|いえ}に{投|な}げこみましたが、" + H + "はどろぼうと{思|おも}われて、ぶたれてしまいました。",
      "Gon ném cá mòi vào nhà Hyōjū, nhưng Hyōjū bị tưởng là kẻ trộm và bị đánh.", ["iwashi"]),
    R("r10", "それから、ごんは{毎日|まいにち}くりやまつたけを{持|も}っていくことにしました。",
      "Từ đó, Gon quyết định ngày nào cũng mang hạt dẻ và nấm tùng đến.", ["kuri", "matsutake"]),
    R("r11", "{加助|かすけ}は「それは{神|かみ}さまのしわざだ」と{言|い}いました。", "Kasuke nói: \"Đó là ơn thần linh.\"", ["kamisama"]),
    R("r12", "ごんは、くりを{持|も}っていくのは{自分|じぶん}なのに、と{思|おも}いました。", "Gon nghĩ: người mang hạt dẻ đến là mình cơ mà.", ["kuri"]),
    R("r13", "つぎの{日|ひ}、" + H + "は{家|いえ}に{入|はい}ったきつねを、{鉄砲|てっぽう}でうちました。",
      "Hôm sau, Hyōjū bắn con cáo đã vào nhà bằng súng.", ["kitsune", "teppou"]),
    R("r14", H + "は{土間|どま}のくりを{見|み}て、「ごん、おまいだったのか」と{言|い}いました。",
      "Hyōjū nhìn thấy hạt dẻ trên nền đất và nói: \"Gon, là mày đấy sao.\"", ["kuri"]),
    R("r15", "{鉄砲|てっぽう}のつつ{口|ぐち}から、{青|あお}いけむりが{細|ほそ}く{出|で}ていました。",
      "Từ nòng súng, làn khói xanh vẫn bay lên mảnh mai.", ["teppou", "kemuri"]),
]

vocab = [
    ("kitsune", "きつね", "きつね", "Danh từ", "Con cáo", "Chữ Hán: 狐 (HỒ). ごんぎつね = cáo Gon (き → ぎ khi ghép)."),
    ("itazura", "いたずら", "いたずら", "Danh từ / する", "Trò nghịch, nghịch phá", "いたずらをする: nghịch. いたずらっ子: đứa trẻ nghịch."),
    ("hitoribocchi", "ひとりぼっち", "ひとりぼっち", "Danh từ / な", "Một mình, cô độc", "Sắc thái cô đơn hơn ひとり."),
    ("ami", "網", "あみ", "Danh từ", "Cái lưới", "網でとる: bắt bằng lưới. Hán Việt: VÕNG."),
    ("unagi", "うなぎ", "うなぎ", "Danh từ", "Con lươn", "Chữ Hán: 鰻. Món うな重 rất nổi tiếng."),
    ("soushiki", "お葬式", "おそうしき", "Danh từ", "Đám tang", "Hán Việt: TÁNG THỨC. お葬式に行く: đi viếng đám tang."),
    ("iwashi", "いわし", "いわし", "Danh từ", "Cá mòi", "Chữ Hán: 鰯. いわし屋 / いわし売り: người bán cá mòi."),
    ("kuri", "栗", "くり", "Danh từ", "Hạt dẻ", "Hán Việt: LẬT. Mùa thu Nhật hay ăn 栗ご飯 (cơm hạt dẻ)."),
    ("matsutake", "松たけ", "まつたけ", "Danh từ", "Nấm tùng (matsutake)", "Loại nấm quý mọc dưới gốc thông (松)."),
    ("kamisama", "神さま", "かみさま", "Danh từ", "Thần linh", "Hán Việt: THẦN. 神さまのしわざ: do thần làm."),
    ("teppou", "鉄砲", "てっぽう", "Danh từ", "Khẩu súng (kiểu cũ)", "Hán Việt: THIẾT PHÁO. Trong nguyên tác là 火縄銃 (súng hỏa mai)."),
    ("kemuri", "けむり", "けむり", "Danh từ", "Khói", "Chữ Hán: 煙 (YÊN). けむりが出る: bốc khói."),
]
HV = {"ami": "VÕNG", "soushiki": "TÁNG THỨC", "kuri": "LẬT", "matsutake": "TÙNG", "kamisama": "THẦN", "teppou": "THIẾT PHÁO"}
FORMS = {"kuri": ["くり"], "matsutake": ["まつたけ"]}  # written in kana in the story
grammar = [
    ("g_youtosuru", "Vよう + とする", "Định làm, sắp làm", "Ý định hoặc hành động sắp xảy ra nhưng chưa thành (thường có việc khác chen vào).",
     "うなぎを{取|と}ろうとすると、{首|くび}にまきつきました。", "Định bắt con lươn thì nó quấn vào cổ."),
    ("g_sou", "Aい / Aな + そうだ", "Trông có vẻ…", "Phán đoán từ vẻ bề ngoài. Aい bỏ い (悲しい → 悲しそう), Aな giữ nguyên gốc (元気そう).",
     H + "はとても{悲|かな}しそうでした。", "Hyōjū trông rất buồn."),
    ("g_saseru", "Vさせる (thể sai khiến)", "Cho / bắt ai làm gì", "Nhóm 2: bỏ る + させる (食べさせる); nhóm 1: đuôi あ + せる (行かせる); する → させる.",
     "おっかあにうなぎを{食|た}べさせたかった。", "Đã muốn cho mẹ ăn lươn."),
    ("g_bayokatta", "〜ばよかった", "Giá mà…", "Nói về điều hối tiếc trong quá khứ. Phủ định: Vなければよかった (giá mà đừng…).",
     "あんないたずら、しなければよかった。", "Giá mà đừng nghịch như thế."),
    ("g_passive", "Vれる / Vられる (bị động)", "Bị (ai) làm gì", "Nhóm 1: đuôi あ + れる (ぶつ → ぶたれる, 思う → 思われる); nhóm 2: られる. Người gây ra hành động đi với に.",
     "いわし{屋|や}にどろぼうと{思|おも}われて、ぶたれた。", "Bị người bán cá tưởng là trộm và bị đánh."),
    ("g_kotonisuru", "Vる + ことにする", "Quyết định (làm gì)", "Quyết định do chính mình đưa ra. ことにした: đã quyết định; ことにしている: thành thói quen.",
     "{毎日|まいにち}くりを{持|も}っていくことにしました。", "Quyết định ngày nào cũng mang hạt dẻ đến."),
]
quiz = [
    ("q1", "ごんはどうして{魚|さかな}を{川|かわ}にもどしましたか。", "Vì sao Gon thả cá về sông?",
     ["いたずらがしたかったから", H + "にたのまれたから", "{魚|さかな}がかわいそうだったから", "おなかがいっぱいだったから"], 0,
     "ごんは、いたずらをしようとしました — chỉ là một trò nghịch."),
    ("q2", H + "は、おっかあに{何|なに}をしてあげたかったのですか。", "Hyōjū đã muốn làm gì cho mẹ?",
     ["うなぎを{食|た}べさせたかった", "{村|むら}へつれていきたかった", "くりをあげたかった", "{病院|びょういん}へ{行|い}かせたかった"], 0,
     "おっかあにうなぎを食べさせたかった — thể sai khiến 食べさせる."),
    ("q3", H + "はどうしてぶたれましたか。", "Vì sao Hyōjū bị đánh?",
     ["どろぼうと{思|おも}われたから", "いわしを{売|う}ったから", "ごんをうったから", "{加助|かすけ}とけんかしたから"], 0,
     "いわし屋にどろぼうと思われて、ぶたれた — bị động 思われる / ぶたれる."),
    ("q4", "{加助|かすけ}は、くりを{持|も}ってくるのはだれだと{言|い}いましたか。", "Kasuke nói ai là người mang hạt dẻ đến?",
     ["{神|かみ}さま", "ごん", "{村|むら}の{人|ひと}", "いわし{売|う}り"], 0, "それは、きっと神さまのしわざだ。"),
    ("q5", "それを{聞|き}いて、ごんはどう{思|おも}いましたか。", "Nghe vậy, Gon cảm thấy thế nào?",
     ["つまらないと{思|おも}った", "うれしいと{思|おも}った", "こわいと{思|おも}った", "おなかがすいたと{思|おも}った"], 0,
     "へえ、つまらないな — Gon thấy chán vì không ai biết là mình."),
    ("q6", "「ごん、おまいだったのか」は、どんな{意味|いみ}ですか。", "Câu 「ごん、おまいだったのか」 nghĩa là gì?",
     ["くりをくれたのはごんだったと{分|わ}かった", "ごんにおこっている", "ごんをさがしている", "ごんにくりをあげたい"], 0,
     "Hyōjū nhận ra người lặng lẽ mang hạt dẻ suốt thời gian qua chính là Gon."),
]

story = {
    "_draft": "Bản nháp: chưa có tranh, âm thanh. Toạ độ theo phác thảo bố cục (layout_*.png) — đo lại trên lưới 320x200 khi có ảnh nền.",
    "_catalogEntry": {
        "id": SID, "category": "story", "kind": "engine", "thumbStyle": "image",
        "thumbImage": f"stories/{SID}/assets/bg_funeral_field.png", "artBadge": "🦊 TRUYỆN BUỒN · 12 CẢNH",
        "titleJa": "ごんぎつね", "titleVi": "Cáo Nhỏ Gon (Stack-chan giải thích N4)", "level": "JLPT N4",
        "description": "Truyện thiếu nhi buồn nổi tiếng nhất nước Nhật (新美南吉), 12 cảnh & 8 tương tác: nghịch ruộng, thả cá, nhận ra đám tang, ném cá mòi chuộc lỗi, nhặt hạt dẻ, rón rén theo nhịp dưới trăng, mang hạt dẻ lần cuối — cùng Stack-chan giải thích 6 mẫu ngữ pháp N4 + bài đọc 4 chương & Daily Dictation.",
        "sceneCount": 12, "vocabCount": 12, "grammarCount": 6, "quizCount": 6, "theme": "gongitsune",
    },
    "id": SID, "engine": "cinema", "series": "jp-pixel-story · 日本のお話 (Truyện tương tác · JLPT N4)",
    "titleJa": "ごんぎつね", "titleVi": "Cáo Nhỏ Gon", "level": "JLPT N4", "author": "jp-pixel-studio", "brand": "jp-pixel-story · お話",
    "palette": "gongitsune",
    "artQuality": {"outlineColor": "#241712", "minOutlineCompliance": 0.94, "maxOrphanRatio": 0.1},
    "bgm": "calm",
    "mascot": {"kind": "stackchan", "name": "StackChan", "wear": {"head": "leaf"}},
    "assets": {
        "backgrounds": {k: f"{A}/bg_{k}.png" for k in ["fox_hole", "village_field", "riverside", "funeral_field", "village_road", "forest", "hyoju_house"]},
        "portraits": {},
        "sprites": {k: f"{A}/sprites/{k}/meta.json" for k in ["gon", "hyoju", "kasuke", "gon_poses", "hyoju_poses", "kasuke_poses", "iwashi_poses", "gun_prop"]},
        "rigs": {k: f"{A}/sprites/{k}/rig/rig.json" for k in ["gon", "hyoju", "kasuke"]},
        "items": {k: f"{A}/items/{k}.png" for k in ["fish", "iwashi", "kuri", "kuri_pile", "matsutake"]},
        "cardPortrait": f"{A}/sprites/gon/frame_00.png",
    },
    "artExceptions": {
        f"{A}/items/iwashi.png": {"noise": "24x11 sardine: the eye and the fin tips are single deliberate pixels (reviewed 2026-11-29 at 10x)"},
        f"{A}/items/kuri.png": {"noise": "12x12 chestnut: the tip and the shine are single deliberate pixels (reviewed 2026-11-29 at 10x)"},
    },
    "cast": {"left": {"voice": "gon", "sprite": "gon", "rig": "gon", "idleClip": "idle", "talkClip": "talk"},
             "right": {"voice": "hyoju", "sprite": "hyoju", "rig": "hyoju", "flipX": True, "idleClip": "idle", "talkClip": "talk"}},
    "voices": VOICES,
    "characterCard": {
        "nameJa": "ごん", "subtitle": "{山|やま}のひとりぼっちの{小|こ}ぎつね · ごんぎつね",
        "facts": [
            {"label": "NHÀ", "value": "{山|やま}の{中|なか}の、しだのいっぱいしげった{穴|あな} (Cái hang đầy dương xỉ trong núi)"},
            {"label": "TÍNH CÁCH", "value": "いたずらずき、でも{本当|ほんとう}はさびしがりや (Thích nghịch, nhưng thật ra rất cô đơn)"},
            {"label": "NGỮ PHÁP N4", "value": "〜ようとする · 〜そうだ · 〜させる · 〜ばよかった · 〜(ら)れる · 〜ことにする"},
            {"label": "BÍ MẬT", "value": "Suốt nhiều ngày, Gon lặng lẽ mang hạt dẻ và nấm tùng đến cửa nhà Hyōjū — chưa từng để ai thấy mặt.", "locked": True},
        ],
    },
    "scenes": scenes,
    "reading": {
        "sectionTitle": "ごんぎつね", "subtitle": "Đọc lại truyện · 4 chương",
        "chapters": [
            {"id": "ch1", "title": "いたずらぎつね", "titleVi": "Chú cáo nghịch ngợm", "sentenceIds": ["r01", "r02", "r03", "r04"], "scene": "river_eel"},
            {"id": "ch2", "title": "ひがんばなの{道|みち}", "titleVi": "Con đường hoa bỉ ngạn", "sentenceIds": ["r05", "r06", "r07", "r08"], "scene": "funeral"},
            {"id": "ch3", "title": "くりとまつたけ", "titleVi": "Hạt dẻ và nấm tùng", "sentenceIds": ["r09", "r10", "r11", "r12"], "scene": "forest"},
            {"id": "ch4", "title": "{青|あお}いけむり", "titleVi": "Làn khói xanh", "sentenceIds": ["r13", "r14", "r15"], "scene": "truth"},
        ],
        "sentences": sentences,
        "vocab": [{"id": i, "word": w, "reading": r, **({"hanViet": HV[i]} if i in HV else {}), **({"forms": FORMS[i]} if i in FORMS else {}),
                   "level": "N4", "partOfSpeech": pos, "meaningVi": m, "note": n}
                  for i, w, r, pos, m, n in vocab],
        "grammar": [{"id": i, "pattern": p, "level": "JLPT N4", "meaningVi": m, "explanation": e,
                     "exampleJa": plain(x), "exampleRuby": x, "exampleVi": xv} for i, p, m, e, x, xv in grammar],
        "quiz": [{"id": i, "questionJa": q, "questionVi": qv, "options": [{"ja": o} for o in opts], "correctIndex": c, "explanationVi": ex}
                 for i, q, qv, opts, c, ex in quiz],
    },
}
for sc in scenes:  # a stamp is drawn as plain text (CinemaStage stampOf): no {kanji|kana}
    if isinstance(sc.get("stamp"), str):
        sc["stamp"] = plain(sc["stamp"])
if OUT.name == "story.json":  # the shipped lesson: no draft notes; keep the audio fields VOICEVOX wrote
    story = {k: v for k, v in story.items() if not k.startswith("_")}
    AUDIO = ("audioUrl", "durationSec", "ttsHash")

    def _walk(o, fn):
        if isinstance(o, dict):
            fn(o)
            for v in o.values():
                _walk(v, fn)
        elif isinstance(o, list):
            for v in o:
                _walk(v, fn)

    done: dict[str, dict] = {}
    if OUT.exists():
        _walk(json.loads(OUT.read_text(encoding="utf-8")),
              lambda d: d.get("id") and "audioUrl" in d and done.setdefault(d["id"], {k: d[k] for k in AUDIO if k in d}))
    _walk(story, lambda d: d.get("id") in done and d.update(done[d["id"]]))
OUT.write_text(json.dumps(story, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("lines", sum(len(sc.get("lines", [])) for sc in scenes), "scenes", len(scenes))
