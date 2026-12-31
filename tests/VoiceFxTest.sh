#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/voice-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{VoiceFx,VoiceSettings}.java tests/VoiceFxTest.java
java -cp "$d" online.vtuder.vcapture.VoiceFxTest
