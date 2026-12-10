# KOUROSH TAEKWONDO — Android build

This folder contains an isolated Capacitor Android wrapper. It loads the existing hosted Taekwondo app at `https://zooming-friendship-production-c69049e5.up.railway.app/kroosh/`.

## Cloud build

GitHub Actions workflow: `.github/workflows/build-kourosh-taekwondo-android.yml`.

1. Open the repository's Actions tab.
2. Select **Build KOUROSH TAEKWONDO APK**.
3. Select **Run workflow** and branch `build/kourosh-taekwondo-android`.
4. After the run succeeds, open its run page and download the `KOUROSH-TAEKWONDO-debug-apk` artifact.
5. Extract the ZIP on the Xiaomi phone and install `app-debug.apk`. Android may ask permission to install unknown apps for the browser/file manager used.

This first cloud build produces a debug APK for testing, not a Play Store release-signed APK. The wrapper points to the currently hosted app; no server deployment, database change, or production code change is performed by this branch.

The app needs an internet connection because the game is loaded from the existing hosted site. Offline gameplay is not included in this first wrapper build.
