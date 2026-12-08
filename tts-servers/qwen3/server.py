"""
쇼츠 컴퍼니 ↔ Qwen3-TTS 연결 서버

Qwen3-TTS는 HTTP API를 제공하지 않아서, 모델을 한 번만 띄워 두고
회사의 TTS 도구(tools/tts.mjs, engine "http")가 문장을 보내면 wav를 돌려준다.

  python tts-servers/qwen3/server.py --ref-audio D:/voice/ref.wav --ref-text "참조 음성에서 말한 문장"

요청:  POST /tts  {"text": "읽을 문장", "language": "Auto"}   → 200 audio/wav
실패:  400/500  {"message": "...", "Exception": "..."}
상태:  GET /health → {"ok": true, "model": ..., "languages": [...]}

모델 사용법은 Qwen3-TTS 공식 README(https://github.com/QwenLM/Qwen3-TTS)의
Qwen3TTSModel.from_pretrained / create_voice_clone_prompt / generate_voice_clone 를 따른다.
"""
import argparse
import io
import os
import shutil
import subprocess
import tempfile
import json
import math
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def to_wav_bytes(samples, sr):
    """float(-1~1) 배열 또는 리스트를 16bit mono wav 바이트로."""
    try:
        import numpy as np
        arr = np.asarray(samples, dtype="float32").reshape(-1)
        pcm = (np.clip(arr, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    except ImportError:
        import array
        pcm = array.array("h", [int(max(-1.0, min(1.0, float(x))) * 32767) for x in samples]).tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes(pcm)
    return buf.getvalue()


def prepare_ref_audio(path):
    """참조 음성을 모델이 확실히 읽는 형식(24kHz 모노 16bit wav)으로 준비한다.
    파일이 없으면 바로 알려 주고, m4a·mp3 등(이름만 .wav인 경우 포함)은 ffmpeg로 변환한다."""
    full = os.path.abspath(path)
    if not os.path.isfile(full):
        raise SystemExit(
            f"[qwen3] 참조 음성 파일을 찾을 수 없습니다: {full}\n"
            f"        - 현재 폴더: {os.getcwd()}\n"
            f"        - 윈도우는 확장자를 숨겨 'ref.wav.wav'처럼 될 수 있습니다. 폴더 내용을 확인하세요."
        )
    if not shutil.which("ffmpeg"):
        print("[qwen3] ffmpeg가 없어 참조 음성을 변환하지 않고 그대로 씁니다", flush=True)
        return full
    out = os.path.join(tempfile.mkdtemp(prefix="qwen3-ref-"), "ref_24k_mono.wav")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", full, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", out],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0 or not os.path.isfile(out):
        raise SystemExit(f"[qwen3] 참조 음성을 읽을 수 없습니다(손상되었거나 오디오가 아님): {full}\n{r.stderr.strip()[-500:]}")
    print(f"[qwen3] 참조 음성 준비 완료: {full} → {out}", flush=True)
    return out


class FakeModel:
    """테스트용: 실제 모델 없이 글자 수에 비례하는 사인파를 만든다."""

    def get_supported_languages(self):
        return ["auto", "english", "korean"]  # 실제 모델과 같은 소문자 목록

    def create_voice_clone_prompt(self, ref_audio, ref_text, x_vector_only_mode=False):
        return {"ref_audio": ref_audio, "ref_text": ref_text}

    def generate_voice_clone(self, text, language, voice_clone_prompt=None, **kw):
        sr = 24000
        n = int(sr * max(0.6, 0.15 * len(text)))
        return [[0.2 * math.sin(2 * math.pi * 220 * i / sr) for i in range(n)]], sr


def load_model(args):
    if args.fake:
        return FakeModel()
    import torch
    from qwen_tts import Qwen3TTSModel

    kw = {"device_map": args.device, "dtype": torch.bfloat16}
    if args.attn != "auto":
        kw["attn_implementation"] = args.attn
    print(f"[qwen3] 모델 불러오는 중: {args.model} ({args.device}, attn={args.attn})", flush=True)
    return Qwen3TTSModel.from_pretrained(args.model, **kw)


def main():
    # 윈도우 콘솔·파이프는 기본 인코딩(cp1252/cp949)이라 한글 출력에서 죽을 수 있어 UTF-8로 고정
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    p = argparse.ArgumentParser(description="Qwen3-TTS HTTP server for 쇼츠 컴퍼니")
    p.add_argument("--model", default="Qwen/Qwen3-TTS-12Hz-1.7B-Base", help="Hugging Face ID 또는 로컬 폴더(파인튜닝 결과 포함)")
    p.add_argument("--ref-audio", required=True, help="내 목소리 참조 음성 파일(3~10초 권장)")
    p.add_argument("--ref-text", default="", help="참조 음성에서 실제로 말한 문장(글자 그대로)")
    p.add_argument("--ref-text-file", help="참조 문장을 UTF-8 텍스트 파일에서 읽기(윈도우 .bat에서 한글이 깨지지 않게)")
    p.add_argument("--x-vector-only", action="store_true", help="ref-text 없이 음색만 복제(품질이 낮아질 수 있음)")
    p.add_argument("--language", default="korean", help="기본 언어. 지원 목록은 /health 에서 확인")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=9890)
    p.add_argument("--device", default="cuda:0")
    p.add_argument("--attn", default="sdpa", choices=["sdpa", "flash_attention_2", "eager", "auto"],
                   help="윈도우는 flash_attention_2 설치가 어려워 기본값 sdpa")
    p.add_argument("--fake", action="store_true", help="테스트용 가짜 모델")
    args = p.parse_args()
    if args.ref_text_file:
        path = os.path.abspath(args.ref_text_file)
        if not os.path.isfile(path):
            raise SystemExit(f"[qwen3] 참조 문장 파일을 찾을 수 없습니다: {path}")
        with open(path, encoding="utf-8-sig", errors="replace") as f:
            args.ref_text = " ".join(f.read().split())
        if not args.ref_text:
            raise SystemExit(f"[qwen3] 참조 문장 파일({path})이 비어 있습니다. 참조 음성에서 실제로 말한 문장을 적어 저장하세요")
    if not args.ref_text and not args.x_vector_only:
        p.error("--ref-text(참조 음성의 문장)를 주거나 --x-vector-only 를 켜세요")

    ref_audio = prepare_ref_audio(args.ref_audio)  # 모델을 불러오기 전에 먼저 확인
    model = load_model(args)
    prompt = model.create_voice_clone_prompt(ref_audio=ref_audio, ref_text=args.ref_text or None,
                                             x_vector_only_mode=args.x_vector_only)
    try:
        languages = list(model.get_supported_languages())
    except Exception:
        languages = []
    print(f"[qwen3] 지원 언어: {languages}", flush=True)
    lock = threading.Lock()  # GPU 하나로 한 번에 한 문장씩

    class Handler(BaseHTTPRequestHandler):
        def _json(self, code, obj):
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *a):
            sys.stderr.write("[qwen3] " + (fmt % a) + "\n")

        def do_GET(self):
            if self.path.startswith("/health"):
                return self._json(200, {"ok": True, "model": args.model, "fake": args.fake, "languages": languages,
                                        "ref_audio": args.ref_audio, "ref_audio_used": ref_audio, "ref_text": args.ref_text})
            if self.path in ("/", "/tts") or self.path.startswith("/tts?"):
                # 브라우저로 열었을 때 404 대신 사용법 안내
                return self._json(200, {
                    "message": "Qwen3-TTS 서버가 켜져 있습니다. /tts 는 회사 도구가 POST로 문장을 보내는 주소라 브라우저로는 열 수 없습니다.",
                    "상태 확인": f"http://{args.host}:{args.port}/health",
                    "시험 방법": 'node tools/tts.mjs --test "안녕하세요"',
                })
            self._json(404, {"message": "없는 주소"})

        def do_POST(self):
            if not self.path.startswith("/tts"):
                return self._json(404, {"message": "없는 주소"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                req = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            except Exception as e:
                return self._json(400, {"message": "JSON 형식 오류", "Exception": str(e)})
            text = str(req.get("text") or "").strip()
            if not text:
                return self._json(400, {"message": "text is required"})
            lang = str(req.get("language") or args.language)
            if languages:
                # 모델마다 표기가 달라(Korean / korean) 대소문자 무시하고 모델의 표기로 맞춘다
                match = next((l for l in languages if str(l).lower() == lang.lower()), None)
                if match is None:
                    return self._json(400, {"message": f"language '{lang}' 미지원. 가능: {languages}"})
                lang = match
            try:
                with lock:
                    wavs, sr = model.generate_voice_clone(text=text, language=lang, voice_clone_prompt=prompt)
                data = to_wav_bytes(wavs[0], sr)
            except Exception as e:
                return self._json(500, {"message": "tts failed", "Exception": str(e)})
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"[qwen3] 준비 완료: http://{args.host}:{args.port}/tts", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
