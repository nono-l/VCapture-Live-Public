#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
dst="$PWD/build/native-src"
mkdir -p build
mkdir "$dst"
tar -xzf upstream/android-airplay-server-v0.0.36.tar.gz --strip-components=1 -C "$dst"
for n in UxPlay libplist ffmpeg openssl-cmake;do
    d="$dst/app/src/main/cpp/third_party/$n"
    mkdir -p "$d"
    tar -xzf upstream/"$n"-*.tar.gz --strip-components=1 -C "$d"
done
chmod +x "$dst/gradlew"
echo "$dst"
