#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
bt="${BUILD_TOOLS:-$sdk/build-tools/35.0.0}"
android="${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}"
o=build
mkdir -p "$o"
[ -e "$o/uvc.aar" ] || curl -fLsS https://repo.maven.apache.org/maven2/com/herohan/UVCAndroid/1.0.13/UVCAndroid-1.0.13.aar -o "$o/uvc.aar"
[ -e "$o/ecj.jar" ] || curl -fLsS https://repo.maven.apache.org/maven2/org/eclipse/jdt/ecj/3.39.0/ecj-3.39.0.jar -o "$o/ecj.jar"
echo '4f1295a6c6b5e8590fb7dde3c60f30a94166db45c2d07efa63c85d5da8bfff17  build/uvc.aar
01f5a92ac19bb2b3bf85e295a68f2c73c264369109158b566ce9b490af982948  build/ecj.jar' | sha256sum -c -
rm -f "$o/compiled.jar"
rm -rf "$o"/{gen,classes,dex,package,uvc}
mkdir -p "$o"/{gen,classes,dex,package}
unzip -qo "$o/uvc.aar" -d "$o/uvc"
m=app/src/main
"$bt/aapt2" compile --dir "$m/res" -o "$o/main.zip"
"$bt/aapt2" compile --dir "$o/uvc/res" -o "$o/lib.zip"
# The app's manifest is authoritative. Remove manifest merger markers before linking.
sed '/tools:node="remove"/d' "$m/AndroidManifest.xml" > "$o/AndroidManifest.xml"
"$bt/aapt2" link -I "$android" --manifest "$o/AndroidManifest.xml" -A "$m/assets" --java "$o/gen" --extra-packages com.serenegiant.uvccamera -o "$o/unsigned.apk" "$o/lib.zip" "$o/main.zip"
java -jar "$o/ecj.jar" -1.8 -g -encoding UTF-8 -proc:none -bootclasspath "$android:$bt/core-lambda-stubs.jar" -cp "$o/uvc/classes.jar" -d "$o/classes" "$o/gen" "$m/java"
(cd "$o/classes" && zip -qr ../compiled.jar .)
"$bt/d8" --release --min-api 29 --lib "$android" --output "$o/dex" "$o/compiled.jar" "$o/uvc/classes.jar"
cp "$o/dex/"*.dex "$o/package"
cp -r "$o/uvc/jni" "$o/package/lib"
cp -r "$m/jniLibs/." "$o/package/lib/"
(cd "$o/package" && zip -q -r ../unsigned.apk classes*.dex lib)
"$bt/zipalign" -f -P 16 4 "$o/unsigned.apk" "$o/aligned.apk"
if [[ "${1:-}" == "--unsigned" ]]; then echo "Unsigned: build/aligned.apk"; exit 0; fi
# No automatic replacement key. Refuse to publish under a different certificate.
ks="${VCAPTURE_KEYSTORE:?Set VCAPTURE_KEYSTORE (absolute path to the private PKCS12 file)}"
pass="${VCAPTURE_PASS_FILE:?Set VCAPTURE_PASS_FILE (absolute path to its password file)}"
cert=$(keytool -exportcert -alias vcapture -keystore "$ks" -storepass:file "$pass" | sha256sum | cut -d' ' -f1)
[ "$cert" = "$(cat signing.sha256)" ] || { echo "V Capture Live 署名証明書が一致しません" >&2; exit 1; }
apk="$o/VCapture-v0.8.34.apk"
"$bt/apksigner" sign --ks "$ks" --ks-key-alias vcapture --ks-pass file:"$pass" --out "$apk" "$o/aligned.apk"
"$bt/apksigner" verify --verbose --print-certs "$apk"
