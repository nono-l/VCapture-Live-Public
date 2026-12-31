#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/mic-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Commentary,VoiceFx,VoiceSettings,LiveMic}.java tests/MicTest.java
timeout 18 java -cp "$d" online.vtuder.vcapture.MicTest
java -jar build/ecj.jar -17 -proc:none -cp "$d" -d "$d" app/src/main/java/online/vtuder/vcapture/MicControl.java tests/mic/*.java
java -cp "$d" online.vtuder.vcapture.ControlsTest
