#!/usr/bin/env bash
# Shrink the mascot episodes' audio for the website: every audio/*.wav of a DEPLOYED copy of this folder becomes an
# MP3 (voices / SFX / BGM: 26 MB of WAV -> a few MB), and the pages and voice manifests are pointed at the MP3s.
# The repository keeps the WAVs: record.cjs and mix_audio.py mix from them, so recordings are unchanged.
#
#   labs/mascot-motion/web_audio.sh web/dist/labs/mascot-motion      (the deploy workflow runs this)
set -euo pipefail
dir="${1:?usage: web_audio.sh <deployed labs/mascot-motion folder>}"
[ -d "$dir/audio" ] || { echo "no $dir/audio" >&2; exit 1; }
before=$(du -sk "$dir/audio" | cut -f1)
n=0
for f in "$dir"/audio/*.wav; do
  [ -e "$f" ] || continue
  case "$(basename "$f")" in
    bgm_*) q=4 ;;   # music: a little more bitrate
    *) q=6 ;;       # voices and effects (mono)
  esac
  ffmpeg -nostdin -loglevel error -y -i "$f" -codec:a libmp3lame -q:a "$q" "${f%.wav}.mp3"
  rm "$f"
  n=$((n + 1))
done
# the pages build audio paths as `audio/sfx_${name}.wav`, `audio/bgm_${name}.wav`; manifests list `audio/vv_….wav`
sed -i 's/\.wav\b/.mp3/g' "$dir"/*.js "$dir"/audio/*.json
left=$(grep -l '\.wav\b' "$dir"/*.js "$dir"/audio/*.json 2>/dev/null || true)
[ -z "$left" ] || { echo "still referencing .wav: $left" >&2; exit 1; }
after=$(du -sk "$dir/audio" | cut -f1)
echo "web_audio: $n WAV -> MP3, audio ${before} KB -> ${after} KB"
