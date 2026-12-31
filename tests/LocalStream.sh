#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/local-stream
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Movie,Publisher,Show,Commentary,VoiceFx,VoiceSettings,LiveMic,Avc}.java tests/LiveTest.java
cd "$d"
ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=320x180:rate=30:d=2 -f lavfi -i sine=frequency=660:sample_rate=48000:duration=2 -ac 2 -c:v libx264 -bf 2 -g 30 -c:a aac -b:a 128k input.mp4
ffmpeg -loglevel error -y -stream_loop 2 -i input.mp4 -acodec copy -vn -f adts audio.aac
ffmpeg -loglevel error -y -i input.mp4 -an -c copy -bsf:v h264_mp4toannexb -f h264 test.h264
python3 ../../tests/loopback.py
