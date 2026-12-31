#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/bgm-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Commentary,LiveMic,SourceSwitch,BgmOrder,BgmStream,BgmPlayer}.java tests/bgm/*.java
timeout 15 java -ea -cp "$d" online.vtuder.vcapture.BgmTest
