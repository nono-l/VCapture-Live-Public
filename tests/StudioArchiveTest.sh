#!/usr/bin/env bash
set -eu
zip="$(realpath "$1")"
cd "$(dirname "$0")"/..
d="$(mktemp -d "$PWD/build/runtime.XXXXXXXX")"
cp -R app/src/main/assets/studio/{index.html,capture.js,editor.css,vcTap.js,runtime} "$d/"
java -jar build/ecj.jar -17 -proc:none -d "$d" -cp build/android-json.jar app/src/main/java/online/vtuder/vcapture/StudioArchive.java tests/StudioArchiveTest.java
java -cp "$d:build/android-json.jar" online.vtuder.vcapture.StudioArchiveTest "$zip" "$d" app/src/main/assets/studio
echo "$d" >build/last-engine
