#!/bin/bash
set -eu
cd "$(dirname "$0")"/..
mkdir -p build/pause
java -jar build/ecj.jar -17 -proc:none -d build/pause app/src/main/java/online/vtuder/vcapture/{ScreenPause,FrameDelay,CastName}.java tests/ScreenPauseTest.java
java -ea -cp build/pause online.vtuder.vcapture.ScreenPauseTest
