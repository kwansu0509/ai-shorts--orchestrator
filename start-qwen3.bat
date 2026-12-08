@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  쇼츠 컴퍼니 - Qwen3-TTS 목소리 서버 켜기 (더블클릭)
rem  필요한 것:
rem    voice\ref.wav  내 목소리 참조 음성(3~10초, m4a·mp3도 가능)
rem    voice\ref.txt  그 음성에서 실제로 말한 문장(메모장, UTF-8)
rem  다른 경로를 쓰려면 config\qwen3.local.bat 에 아래처럼 적습니다
rem    set "PY=D:\miniconda3\envs\qwen3-tts\python.exe"
rem    set "VOICE_DIR=D:\voice"
rem    set "QWEN3_ARGS=--model Qwen/Qwen3-TTS-12Hz-0.6B-Base"
rem ============================================================
cd /d "%~dp0"
if exist "config\qwen3.local.bat" call "config\qwen3.local.bat"

if not defined PY set "PY=%USERPROFILE%\miniconda3\envs\qwen3-tts\python.exe"
if not exist "%PY%" if exist "%USERPROFILE%\anaconda3\envs\qwen3-tts\python.exe" set "PY=%USERPROFILE%\anaconda3\envs\qwen3-tts\python.exe"
if not defined VOICE_DIR set "VOICE_DIR=voice"

where "%PY%" >nul 2>nul
if errorlevel 1 if not exist "%PY%" (
  echo [오류] qwen3-tts 환경의 파이썬을 찾을 수 없습니다: %PY%
  echo        README의 Qwen3-TTS 설치를 먼저 하거나, config\qwen3.local.bat 에 PY 경로를 적어 주세요.
  goto :end
)

if not exist "%VOICE_DIR%" mkdir "%VOICE_DIR%"
rem 참조 음성 찾기: 형식은 상관없음(서버가 ffmpeg로 변환). 윈도우가 확장자를 숨겨 생기는 ref.wav.m4a 같은 이름도 찾는다
set "REF_AUDIO="
for %%F in (ref.wav ref.m4a ref.mp3 ref.flac ref.ogg ref.aac ref.wma ref.wav.m4a ref.wav.mp3 ref.m4a.wav) do (
  if not defined REF_AUDIO if exist "%VOICE_DIR%\%%F" set "REF_AUDIO=%VOICE_DIR%\%%F"
)
if not defined REF_AUDIO (
  echo [오류] 참조 음성이 없습니다. %VOICE_DIR% 폴더에 ref.wav 또는 ref.m4a, ref.mp3 로 넣어 주세요.
  echo        내 목소리 3~10초 녹음이면 됩니다.
  start "" explorer "%VOICE_DIR%"
  goto :end
)
echo 참조 음성: %REF_AUDIO%
if not exist "%VOICE_DIR%\ref.txt" (
  type nul > "%VOICE_DIR%\ref.txt"
  echo [안내] %VOICE_DIR%\ref.txt 를 만들었습니다. 참조 음성에서 말한 문장을 적고 저장한 뒤 다시 실행하세요.
  start "" notepad "%VOICE_DIR%\ref.txt"
  goto :end
)

echo Qwen3 목소리 서버를 켭니다. 이 창은 작업하는 동안 닫지 마세요.
"%PY%" tts-servers\qwen3\server.py --ref-audio "%REF_AUDIO%" --ref-text-file "%VOICE_DIR%\ref.txt" %QWEN3_ARGS%

:end
if not defined QWEN3_NOPAUSE pause
endlocal
