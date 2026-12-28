"""Temporary: says a few sentences, to try the app with the real model."""
import json, os, subprocess
import numpy, soundfile
from kokoro import KPipeline

os.makedirs("clips", exist_ok=True)
pipeline = KPipeline(lang_code="j")
for voice in ("jf_alpha", "jm_kumo"):
    for index, each in enumerate(json.load(open(".github/voice/terms.json"))):
        parts = [numpy.asarray(audio) for _, _, audio in pipeline(each["say"], voice=voice)]
        soundfile.write("term.wav", numpy.concatenate(parts), 24000)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "term.wav", "-ac", "1", "-ar", "16000", "-bitexact", "-af", "adelay=300,apad=pad_dur=0.4", f"clips/{voice}-{index}.wav"], check=True)
