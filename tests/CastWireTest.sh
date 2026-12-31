#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"/..
d=$(mktemp -d "$PWD/build/cast.XXXXXX")
trap 'rm -rf "$d"' EXIT
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Movie,Publisher,Show,Commentary,LiveMic,Avc,CastNetwork,CastWire}.java tests/{LiveTest,CastWireTest}.java
cd "$d"
export CAST_TEST_PASS=$(openssl rand -hex 16)
keytool -genkeypair -alias localtest -keystore test.p12 -storetype PKCS12 -storepass:env CAST_TEST_PASS -keyalg EC -groupname secp256r1 -sigalg SHA256withECDSA -validity 2 -dname CN=LocalTest
ffmpeg -v error -f lavfi -i testsrc2=size=320x180:rate=15:duration=1 -c:v libx264 -threads 1 -g 15 -bf 0 -preset ultrafast -f h264 test.h264
ffmpeg -v error -f lavfi -i sine=frequency=440:sample_rate=48000:duration=1 -ac 2 -c:a aac -f adts test.aac
java -ea -cp . online.vtuder.vcapture.CastWireTest
ffmpeg -v error -xerror -i received.h264 -f null -
