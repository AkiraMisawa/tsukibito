"""Temporary: puts read sentences together to what somebody might dictate."""
import json, os, subprocess

os.makedirs("clips", exist_ok=True)
clips, seen = [], set()
for line in open("fleurs/ja_jp.tsv", encoding="utf8"):
    id, file, text = line.split("\t")[:3]
    if id in seen or len(seen) == 45: continue
    seen.add(id)
    path = f"clips/{id}.f32"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"fleurs/test-ja_jp/{file}", "-ac", "1", "-ar", "16000", "-f", "f32le", path], check=True)
    clips.append({"path": path, "text": text})
json.dump(clips, open("clips/clips.json", "w"))
