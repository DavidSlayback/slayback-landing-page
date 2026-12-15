#!/usr/bin/env bash
# Builds the Android app (android/): a full-screen WebView over the game's web build, bundled in the APK. Copies
# dist/play into the app's assets and runs Gradle. Run `GAME_RELEASE=1 bash scripts/build.sh` first (any build with
# the game). Needs the Android SDK (ANDROID_HOME, or ~/Android/Sdk) and JDK 17+.
#   bash scripts/android.sh            # → android/app/build/outputs/apk/release/app-release.apk
#   bash scripts/android.sh install    # also installs it on the one attached device or emulator (adb) and starts it
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
[ -f dist/play/game_bg.wasm ] || { echo "no game in dist/: run GAME_RELEASE=1 bash scripts/build.sh first" >&2; exit 1; }
assets=android/app/src/main/assets
rm -rf "$assets" && mkdir -p "$assets/play"
# The game and what its page loads; not the clip page, which nothing in the app links to.
cp -r dist/play/. "$assets/play/"
rm -rf "$assets/play/watch"
(cd android && ./gradlew --quiet assembleRelease)
apk=android/app/build/outputs/apk/release/app-release.apk
echo "$apk ($(( $(wc -c < "$apk") / 1024 / 1024 )) MB)"
if [ "${1:-}" = install ]; then
  adb="$ANDROID_HOME/platform-tools/adb"
  "$adb" install -r "$apk"
  "$adb" shell am start -n dev.davidslayback.escapethebox/.MainActivity
fi
