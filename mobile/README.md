# Mayuric Mobile — Phase 1

Independent React Native application, Expo SDK 56 / React Native 0.85.3 / React 19.2.3. SDK 56 chosen as a mature baseline rather than newest major; minimum iOS 16.4 and Android 7 per SDK docs. Android dev package and iOS bundle are com.mayuric.mobile.dev (provisional, separate from future store IDs). No production API default, no auth or writes, no permissions requested, no deployment.

## Windows (Android)
Install Node 22 LTS (>=22.13), Git, Android Studio, Android SDK matching Expo (compile/target 36), JDK 17, configure ANDROID_HOME and platform-tools. Enable USB debugging or use an emulator. From repo:
```sh
cd mobile
npm install
npm test
npm run typecheck
npm run doctor
npm run android
npm start
```
First dependency resolution is a bootstrap: commit the reviewed generated package-lock.json before treating builds as reproducible. CI exports the resolved lock as an artifact immediately after installation; do not hand-create one. Use npm ci once lock is committed. Native module changes require rebuilding the dev client. Expo Go cannot load the custom module.

## iOS
On macOS with Xcode 26.4+ and CocoaPods run npm run ios. Windows users may configure an Expo account and EAS project manually, then npx eas-cli build --profile development --platform ios; physical installation requires Apple signing and registered devices. Simulator profile needs no physical-device signing. No EAS project, signing keys or store accounts provisioned. See https://docs.expo.dev/versions/v56.0.0/ and https://docs.expo.dev/modules/get-started/.

Copy .env.example to .env only for a dedicated staging host, never paste secrets into public environment variables. Phase 1 UI is an offline shell with native bridge diagnostics; no login/registration or API traffic is initiated. Navigation is a simple native React state tab shell, not full router/deep linking yet. All PHP and PWA files remain unchanged; never upload mobile/ to public_html.

## CI
Native workflow runs dependency-free tests, SDK alignment, TypeScript, Metro export, Android prebuild/autolink. Pushes to main that change mobile/ or its workflow run actual debug Android and unsigned iOS simulator compilation after foundation passes; alternatively dispatch native_builds=true. The lock artifact ties optional native jobs to the foundation resolution for that run, not an approved permanent lock. Builds and device acceptance are pending until observed; no release signing/deployment.
