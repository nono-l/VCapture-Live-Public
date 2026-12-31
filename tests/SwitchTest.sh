#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/switch-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Movie,Publisher,Show,Commentary,VoiceFx,VoiceSettings,LiveMic,Avc,SourceSwitch,SwitchDesk,Standby,MirrorPcm,MirrorSession,StreamMath,Encoding}.java tests/LiveTest.java tests/mixer/*.java
cd "$d"
java -cp . online.vtuder.vcapture.SwitchTest
ffmpeg -v error -y -f rawvideo -pixel_format rgb24 -video_size 160x90 -framerate 8 -i switch.rgb -vf scale=640:360 -pix_fmt yuv420p -c:v libx264 -profile:v main -b:v 100k -bf 0 -g 16 switch.mp4
ffmpeg -v error -y -f s16le -ar 48000 -ac 2 -i switch.pcm -c:a aac -b:a 64k switch.aac
python3 ../../tests/mixer/receive.py
