#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/lan
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Movie,Publisher,Show,Commentary,VoiceFx,VoiceSettings,LiveMic,Avc,LanMux,LanStats,LanUpload,LanServer}.java tests/{LiveTest,LanTest,UploadHost}.java
cd "$d"
ffmpeg -v error -y -f lavfi -i testsrc2=size=640x360:rate=8:d=19 -f lavfi -i sine=frequency=550:sample_rate=48000:duration=19 -ac 2 -c:v libx264 -g 16 -keyint_min 16 -bf 0 -b:v 100k -c:a aac -b:a 64k video.mp4
ffmpeg -v error -y -i video.mp4 -vn -acodec copy -f adts audio.aac
rm -f address
java -cp . online.vtuder.vcapture.LanTest &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; rm -f address' EXIT
python3 ../../tests/LanView.py
wait "$pid"
