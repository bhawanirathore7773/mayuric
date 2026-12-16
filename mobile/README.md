# Mayuric Mobile — Phase 1

Independent React Native application, Expo SDK 56 / React Native 0.85.3 / React 19.2.3. SDK 56 chosen as a mature baseline rather than newest major; minimum iOS 16.4 and Android 7 per SDK docs. Android dev package and iOS bundle are com.mayuric.mobile.dev (provisional, separate from future store IDs). No production API default, no auth or writes, no permissions requested, no deployment.

## Windows (Android)
Install Node 22 LTS (>=22.13), Git, Android Studio, Android SDK matching Expo (compile/target 36), JDK 17, configure ANDROID_HOME and platform-tools. Enable USB debugging or use an emulator. From repo:
```sh
cd mobile
npm ci
npm test
npm run typecheck
npm run doctor
npm run android
npm start
```
The npm-generated package-lock.json is committed, recovered from native CI 49477573452 (artifact 16849538507). SHA-256: 755d4fde1a86d772e12439d846f578662c754b92c2efd9987a635bf0cb7c2efd. Use npm ci and review any intentional lock changes. Native module changes require rebuilding the dev client. Expo Go cannot load the custom module.

## iOS
On macOS with Xcode 26.4+ and CocoaPods run npm run ios. Windows users may configure an Expo account and EAS project manually, then npx eas-cli build --profile development --platform ios; physical installation requires Apple signing and registered devices. Simulator profile needs no physical-device signing. No EAS project, signing keys or store accounts provisioned. See https://docs.expo.dev/versions/v56.0.0/ and https://docs.expo.dev/modules/get-started/.

Copy .env.example to .env only for a dedicated staging host, never paste secrets into public environment variables. Phase 1 UI is an offline shell with native bridge diagnostics; no login/registration or API traffic is initiated. Navigation is a simple native React state tab shell, not full router/deep linking yet. All PHP and PWA files remain unchanged; never upload mobile/ to public_html.

## CI
Native workflow runs dependency-free tests, SDK alignment, TypeScript, Metro export, Android prebuild/autolink. Pushes to main that change mobile/ or its workflow run actual debug Android and unsigned iOS simulator compilation after foundation passes; alternatively dispatch native_builds=true. All jobs use the committed lockfile; the foundation artifact supplies the same bytes to the platform build jobs. Native concurrency queues newer runs rather than cancelling an active build. Builds and device acceptance are pending until observed; no release signing/deployment.

## Phase 2 staging authentication

Native auth is OFF unless the operator explicitly sets `define('MAYURIC_NATIVE_AUTH', true);` in the existing private staging config. HTTPS and the updated native development client are mandatory. Never enable on production before CI, staging and physical-device review. Login is separate from explicit signup; old website cookie login retains its behavior. Configure `EXPO_PUBLIC_API_ORIGIN` only for staging. No default live URL. Native login, refresh, logout and read-only me/Posts/Reels actions are wired; mutations, private media downloads, chat and uploads are not yet enabled for native clients. The next phase must add endpoint-specific contracts and explicit authorization. See PHASE2-AUTH.md.

### Native Home and Profile (Phase 3 candidate)

Keep both native authentication and native Posts flags disabled in production pending acceptance. On disposable staging only, after CI/security review, enable MAYURIC_NATIVE_AUTH and MAYURIC_NATIVE_POSTS via private server configuration. Existing Posts readiness and feature flags still apply. Rebuild the development client for the new secure thumbnail and random-key bridge. Only thumbnail image transport is implemented; video playback and publishing remain future work. Do not deploy mobile source to public_html.

### Phase 4 gallery candidate

For disposable HTTPS staging only, the existing native auth and Posts flags plus `MAYURIC_NATIVE_GALLERY` must be enabled to expose multi-media publishing and video chunks. Choose Gallery on Create. No production flag changes, no deployment. System pickers use selected-only access; optional device library browsing explicitly requests OS permission. Native builds must be rebuilt. See PHASE4-GALLERY.md.

CameraX/AVFoundation support still and video capture; microphone permission is requested only for video. Direct MediaStore/PhotoKit browsing, bounded conversion and limited access are implemented; device testing remains pending.

### Phase 5.1 local Reel Studio
Open Create → Reel Studio in a signed-in staging development build. Local clip selection, native preview, trim/split/reorder, undo/redo and account-bound draft metadata are implemented. No export, publish, upload, audio mixing or advanced effects yet. Rebuild both development clients for the separate MayuricStudio native module. See PHASE5-STUDIO.md.

Phase 5.2 adds native multi-clip timeline playback, bounded frame previews, drag trim, scrub/zoom and durable private Studio sources (not backup or uninstall recovery). Rebuild development clients; CI and physical devices must verify behavior.
