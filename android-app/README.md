# KOUROSH TAEKWONDO — Android cloud build

This isolated Capacitor wrapper packages the KOUROSH web interface inside the APK. The match-room synchronization calls the existing existing match-sync server at `https://zooming-friendship-production-c69049e5.up.railway.app/api/taekwondo/rooms`.

## Build the APK in GitHub Actions

1. Open the repository's **Actions** tab.
2. Select **Build KOUROSH TAEKWONDO APK**.
3. Run the workflow on branch `build/kourosh-taekwondo-android` (if manual dispatch is unavailable, confirm that Actions are enabled for the repository; a push to this branch also triggers the workflow).
4. When the run succeeds, open the run page and download artifact `KOUROSH-TAEKWONDO-APK`.
5. Extract the ZIP on the Xiaomi phone and install `app-debug.apk (or app-release.apk when release signing secrets are configured)`. If Android asks, allow the file manager/browser to install unknown apps.

The output is a debug APK for device testing, not a Play Store release-signed APK. The app bundles the interface locally but still needs internet for room synchronization and external runtime assets. This branch does not deploy, edit, or restart the production server and does not modify the production database.
