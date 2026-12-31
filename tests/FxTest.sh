#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/fx-test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{FxChain,FxCancel,FxEngine,LiveMic,Commentary}.java tests/FxTest.java
timeout 120 java -cp "$d" online.vtuder.vcapture.FxTest
