# Phase 1 CI evidence

- Run 49476939320: five regression tests and npm installation passed; Expo SDK alignment failed (TypeScript 5.9.x, expected ~6.0.3). Fixed in c245087528b8238ceaad570e173783bac0f319ec.
- Run 49477573452: foundation passed tests, npm install, registry/integrity-entry validation, Expo compatibility, strict TypeScript, Metro Android/iOS export, Android prebuild and Kotlin module registration. Android debug and iOS unsigned simulator jobs started; compilation results pending at time of lock commit.
- Lock recovered from artifact 16849538507, ZIP SHA-256 7c33023f78659ea4b9167923c71aadbb34fe1b3f880c5c9ea64d11d813435c8a; exact 232602-byte lock SHA-256 755d4fde1a86d772e12439d846f578662c754b92c2efd9987a635bf0cb7c2efd, Git blob f2d98620c887c576ff7f9225490743469aa23536. npm lockfile v3, 488 entries including root, TypeScript 6.0.3. No missing integrity or non-npm registry entries. This is not a dependency vulnerability audit.
- Read-only artifact recovery workflow 49477845074 on isolated branch native/lock-recovery-49477573452 reproduced exact bytes; not merged into main. No write permission or credential changes.
- Main now requires npm ci and queues later native CI runs rather than cancelling ongoing native compilation. Verify both platform build jobs at the committed-lock revision before starting Phase 2. Physical-device testing and signed app builds remain pending.
- Existing PHP, PWA and deployment inventory untouched. No deployment.

## Final automated acceptance

Both runs 49477573452 and 49477995084 completed successfully (foundation, Android debug APK, unsigned iOS simulator; 6/6). The latter used committed lock 29d6660. Physical device/signed release testing is pending. Web CI 49477995089 separately failed because release inventory did not classify mobile/.env.example; Phase 2 corrects mobile source exclusion and denies mobile/ in Apache.
