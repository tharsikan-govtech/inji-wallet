# Build notes (Android, Windows)

Run in cmd from `android\`:

```cmd
set "JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-17.0.20.101-hotspot"
set "PATH=%JAVA_HOME%\bin;%PATH%"
set NODE_OPTIONS=--max-old-space-size=1536
gradlew --stop
gradlew :app:assembleResidentappDebug -PreactNativeArchitectures=arm64-v8a --max-workers=2
adb install -r app\build\outputs\apk\residentapp\debug\<file>.apk
```

Debug APK also needs `npm start` and `adb reverse tcp:8081 tcp:8081`.

## Known issues

- **JDK:** must be 17. User-level `JAVA_HOME` may point to 21, which causes "Inconsistent JVM-target (17) vs (21)". Set it per shell as above.
- **Low RAM (~7.8 GB):** build only arm64 and use `--max-workers=2`. Run `gradlew --stop` and close other apps first, or you get clang "out of memory" or Metro "jest worker terminated".
- **`telemetry-sdk` has no `index.js`** (git dep's `prepare` didn't run). Metro fails with "could not resolve main". Rebuild it: generate `js/schema/telemetry-spec.js` from the schema JSONs, then concatenate the files listed in the package's `gruntfile.js` into `node_modules/telemetry-sdk/index.js`. `npm install` erases it.
- No prebuilt 0.22.1 APK exists on GitHub releases.
