#!/usr/bin/env bash
# Rebuilds libvcfx.so. The results are already in app/src/main/jniLibs, so the normal build does not need the NDK.
set -eu
cd "$(dirname "$0")"
bin="${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME (r27c)}/toolchains/llvm/prebuilt/linux-x86_64/bin"
for pair in arm64-v8a:aarch64-linux-android29 armeabi-v7a:armv7a-linux-androideabi29 x86_64:x86_64-linux-android29; do
  "$bin/${pair#*:}-clang" -shared -fPIC -O2 -Wall -fvisibility=hidden -s -Wl,-z,max-page-size=16384 -Wl,-soname,libvcfx.so \
    fx_io.c -laaudio -o "../app/src/main/jniLibs/${pair%%:*}/libvcfx.so"
done
