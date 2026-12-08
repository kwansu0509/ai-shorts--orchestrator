# Whisper(faster-whisper)로 음성 파일을 받아 적고 단어별 시각을 JSON 한 줄로 낸다.
# 별도 conda 환경(whisper)에서 돈다 — tools/whisper.mjs 가 부른다.
#   python whisper-align.py --model large-v3 --device auto --lang ko a.wav b.wav
import argparse
import glob
import json
import os
import sys


def add_nvidia_dll_dirs():
    """윈도우: pip로 깐 nvidia-cublas/cudnn 의 DLL 폴더를 찾을 수 있게 한다."""
    if os.name != "nt":
        return
    for base in sys.path:
        for d in glob.glob(os.path.join(base, "nvidia", "*", "bin")):
            try:
                os.add_dll_directory(d)
            except OSError:
                pass
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")


def transcribe(model, path, lang):
    # 앞 문장에 끌려가 없는 말을 지어내지 않도록 이전 문맥·힌트 문장은 쓰지 않는다
    segments, _ = model.transcribe(path, language=lang, word_timestamps=True, beam_size=5,
                                   condition_on_previous_text=False, vad_filter=False)
    words, text = [], []
    for seg in segments:
        text.append(seg.text.strip())
        for w in seg.words or []:
            words.append({"text": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3),
                          "prob": round(w.probability, 3)})
    return {"file": path, "text": " ".join(text).strip(), "words": words}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    ap.add_argument("--lang", default="ko")
    ap.add_argument("files", nargs="+")
    a = ap.parse_args()

    add_nvidia_dll_dirs()
    from faster_whisper import WhisperModel

    def run(device):
        model = WhisperModel(a.model, device=device, compute_type="float16" if device == "cuda" else "int8")
        return [transcribe(model, f, a.lang) for f in a.files]

    note = ""
    if a.device == "auto":
        try:
            files, device = run("cuda"), "cuda"
        except Exception as e:  # 그래픽카드 라이브러리가 없으면 CPU로
            note = "cuda 실패, cpu로 실행: " + str(e)[:200]
            files, device = run("cpu"), "cpu"
    else:
        files, device = run(a.device), a.device
    # ASCII로만 내보낸다(윈도우 콘솔 글자 깨짐 방지)
    sys.stdout.write("\n" + json.dumps({"ok": True, "model": a.model, "device": device, "note": note, "files": files}) + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        sys.stderr.write(str(e))
        sys.exit(1)
