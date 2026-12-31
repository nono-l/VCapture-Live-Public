#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/remote
mkdir -p "$d"
jar=build/android-json.jar
echo "dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79  $jar" | sha256sum -c -
java -jar build/ecj.jar -17 -proc:none -cp "$jar" -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Movie,Publisher,Show,Commentary,LiveMic,Avc,LanMux,LanStats,LanUpload,LanServer,RemoteDesk,LivePreview,RemoteTools,ScreenPause,RoomInbox,RoomEvents,EventLog,RoomStream,StageUsers,RoomGifts,GiftImages,RoomSocket,ShowroomPolicy}.java tests/{LiveTest,RemoteTest}.java
cd "$d"
ffmpeg -v error -y -f lavfi -i testsrc2=size=640x360:rate=8:d=25 -f lavfi -i sine=frequency=550:sample_rate=48000:duration=25 -ac 2 -c:v libx264 -g 8 -keyint_min 8 -bf 0 -b:v 150k -c:a aac -b:a 64k video.mp4
ffmpeg -v error -y -i video.mp4 -vn -acodec copy -f adts audio.aac
ffmpeg -v error -y -f lavfi -i color=0xfda676:size=48x48 -frames:v 1 -threads 1 gift.png
python3 -u ../../tests/RemoteTest.py
