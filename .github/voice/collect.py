"""Temporary: collects recordings in Japanese to compare models for speech with."""
import json, os, subprocess, sys, traceback, urllib.parse, urllib.request

os.makedirs("clips", exist_ok=True)
clips = []

def get(url):
    return urllib.request.urlopen(url, timeout=120).read()

def add(name, group, text, source):
    path = f"clips/{name}.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source, "-ac", "1", "-ar", "16000", "-af", "adelay=300,apad=pad_dur=0.4", path], check=True)
    clips.append({"name": name, "set": group, "text": text, "path": path})

def rows(dataset, group, count, column, where=None):
    """A few rows of a data set, taken evenly from what matches."""
    base = "https://datasets-server.huggingface.co/"
    query = {"dataset": dataset, "config": "default", "split": "test", "length": 100}
    if where: query["where"] = where
    kind = "filter" if where else "rows"
    found = []
    for offset in (0, 700, 1400):
        try:
            found += json.loads(get(base + kind + "?" + urllib.parse.urlencode({**query, "offset": offset})))["rows"]
        except Exception as error:
            print(dataset, offset, error)
    print(dataset, len(found), found[0]["row"].keys() if found else "")
    for each in found[:: max(1, len(found) // count)][:count]:
        row = each["row"]
        name = f"{group}-{each['row_idx']}"
        with open("clip", "wb") as file: file.write(get(row["audio"][0]["src"]))
        add(name, group, row[column], "clip")

def fleurs():
    for language, group, count in (("ja_jp", "read", 60), ("en_us", "english", 8)):
        seen = set()
        for line in open(f"fleurs/{language}.tsv", encoding="utf8"):
            id, file, text = line.split("\t")[:3]
            if id in seen or len(seen) == count: continue
            seen.add(id)
            add(f"{group}-{id}", group, text, f"fleurs/test-{language}/{file}")

def terms():
    import soundfile
    from kokoro import KPipeline
    pipeline = KPipeline(lang_code="j")
    for voice in ("jf_alpha", "jm_kumo"):
        for index, each in enumerate(json.load(open(".github/voice/terms.json"))):
            sound = [audio for _, _, audio in pipeline(each["say"], voice=voice)]
            import numpy
            soundfile.write("term.wav", numpy.concatenate([numpy.asarray(part) for part in sound]), 24000)
            add(f"terms-{voice}-{index}", "terms", each["text"], "term.wav")

for step in (
    fleurs,
    terms,
    lambda: rows("japanese-asr/ja_asr.reazonspeech_test", "media", 60, "transcription"),
    lambda: rows("japanese-asr/ja_asr.common_voice_8_0", "voices", 40, "transcription"),
    lambda: rows("byan/cs-fleurs", "mixed", 40, "text", "\"language\"='jpn-eng'"),
):
    try: step()
    except Exception: traceback.print_exc()
json.dump(clips, open("clips/clips.json", "w"))
groups = [each["set"] for each in clips]
print({group: groups.count(group) for group in groups})
