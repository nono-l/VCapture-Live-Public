#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/mic-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Commentary,LiveMic,SourceSwitch}.java tests/{MicTest,MixerTest}.java
timeout 18 java -cp "$d" online.vtuder.vcapture.MicTest
timeout 12 java -cp "$d" online.vtuder.vcapture.MixerTest
java -jar build/ecj.jar -17 -proc:none -cp "$d" -d "$d" app/src/main/java/online/vtuder/vcapture/MicControl.java tests/mic/*.java
java -cp "$d" online.vtuder.vcapture.ControlsTest
