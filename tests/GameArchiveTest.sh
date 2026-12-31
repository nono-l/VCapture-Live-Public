#!/bin/bash
set -eu
args=()
for f in "$@"; do args+=("$(realpath "$f")"); done
cd "$(dirname "$0")"/..
mkdir -p build/game-test
java -jar build/ecj.jar -17 -proc:none -cp build/android-json.jar -d build/game-test app/src/main/java/online/vtuder/vcapture/{StudioArchive,GameArchive}.java tests/GameArchiveTest.java
java -ea -cp build/game-test:build/android-json.jar online.vtuder.vcapture.GameArchiveTest "${args[@]}"
