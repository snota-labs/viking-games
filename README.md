# Viking Games

1-to-4-player same-device Norse mini-game collection for Web and iOS (Capacitor + TypeScript + HTML5 Canvas), autonomously built and maintained by `viking-bot`.

## Live URLs
- Prod Web: https://snotalabs.com/viking-games/
- Preview Web: https://preview.snotalabs.com/viking-games/
- Support: https://snotalabs.com/viking-games/support/
- Privacy: https://snotalabs.com/viking-games/privacy/
- Feedback API: `POST /viking-games/api/feedback` (full `https://snotalabs.com/viking-games/api/feedback` on native iOS)

## Locked CI Contract (`.github/workflows/`)
`.github/workflows/` is owned by Nils (`viking-bot` PAT has `Workflows: No access`). Match these paths and conventions so CI and iOS releases work smoothly:

1. **Web & Capacitor config:**
   - Vite builds with relative `base: './'` into `dist/` (never `base: '/viking-games/'`, which breaks Capacitor's `/` root on iOS).
   - `capacitor.config.ts` / `.json`: `appId: "com.snotalabs.vikinggames"`, `appName: "Viking Games"`, `webDir: "dist"`.
   - Keep `package.json` scripts: `build`, `test` and `lint`.
   - Commit the generated `ios/` Capacitor project (run `npx cap sync ios` after web/plugin changes).
2. **Opaque RGB App Icon:**
   - Place a `1024x1024` opaque RGB PNG (no alpha channel) at `appstore/app_icon.png` (and copy into `ios/App/App/Assets.xcassets/AppIcon.appiconset/`).
3. **App Store Metadata & Screenshots (`appstore/`):**
   - `appstore/metadata.json`:
     ```json
     {
       "version": "1.0.0",
       "en-US": {
         "description": "...",
         "keywords": "viking,party,2 player,4 player,mini games,kids,offline",
         "promotionalText": "...",
         "whatsNew": "..."
       }
     }
     ```
     *(Optional `"no"` and `"de-DE"` localization objects are also supported.)*
   - `appstore/screenshots/iphone/*.png`: 2 to 6 opaque RGB `1290x2796` PNGs (`APP_IPHONE_67`).
   - `appstore/screenshots/ipad/*.png`: 2 to 6 opaque RGB `2064x2752` PNGs (`APP_IPAD_PRO_3GEN_129`).
4. **Release triggers:**
   - **PRs:** Runs `ci.yml` (lint, tests, build and `gitleaks` secret scan) and `ios.yml` unsigned archive check (zero signing secrets).
   - **Merge to `main`:** Builds and uploads to **TestFlight** automatically via locked Job 2.
   - **Push a tag `vX.Y.Z`** (or `gh workflow run ios.yml -f submit_appstore=true`): Uploads build, syncs `appstore/metadata.json` + screenshots and submits **App ID `6852989095`** to App Store Review (skips cleanly if a review is already `WAITING_FOR_REVIEW`).
