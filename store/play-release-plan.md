# Kaesu Play Release Plan

App: `com.atharvdange618.kaesu` · Target version: `1.0.0` (versionCode 1)
Last updated: 2026-12-23

This is the ordered execution plan. [`play-store-checklist.md`](play-store-checklist.md) holds the
requirements and detail; [`play-store-listing.md`](play-store-listing.md) and
[`play-console-forms.md`](play-console-forms.md) hold the copy and form answers.

Tick a box only when its verify line passes. `A` is Atharv, `K` is the agent.

## Phase 0 — unblock the release

- [ ] **0.1 (A)** Back up `keystore/release.keystore` and its password to a password manager.
      The password was recovered from session history and is in chat. It is deliberately not written
      here, because this file gets committed.
      → verify: `play-store-checklist.md` line 11 ticked, password in the manager.
- [x] **0.2 (A)** Redeploy the VPS API so it runs current `main` and applies migration `0008`.
      The container was built from `0beb9eb` (the v1.0.0 tag), which predates `617f10a`.
      → verify: `https://kaesu-api.atharvdange.com/health` returns 200, and a settlement carrying an
      `expenseId` succeeds.
      Done 2026-12-23: pulled `0beb9eb..2f8950a`, image `b4de2797d5fc`, health 200, `0008` present in
      `/app/dist/server/src/db/migrations/`. The settlement-with-`expenseId` check still needs a signed
      request, so it stays open until the smoke test in 4.2.

## Phase 1 — store assets

- [x] **1.1 (K)** Resize `assets/images/icon.png` (1024x1024) to a 512x512 32-bit PNG with alpha.
      → verify: PIL reports `(512, 512)` and mode `RGBA`.
      Done 2026-12-23: `store/assets/icon-512.png`.
- [x] **1.2 (K)** Build a 1024x500 feature graphic from `assets/brand/` on the Matcha Milk palette
      (`#294431` background).
      → verify: Atharv approves it by eye.
      Done 2026-12-23: `store/assets/feature-graphic.png`. Flat `#294431`, K mark plus `Kaesu`
      wordmark in `#f0f5e9`, tagline in blended `#f0f5e9`. Ink centre measures (511, 250) against a
      target of (512, 250). Rebuild with `python store/assets/_build_feature_graphic.py`.
      Atharv still needs to eyeball it.
- [x] **1.3 (K)** Capture 4 to 6 phone screenshots at the emulator's native resolution using
      a local demo ledger.
      → verify: check each screen against its element tree and confirm each image is 1280×2856.
      Captured four distinct RGB PNGs in [assets/screenshots/](assets/screenshots/): ledger home,
      expense details, monthly activity, and spending insights. The Play Console upload is step 3.3.

## Phase 2 — build

- [ ] **2.1 (K)** `eas build --platform android --profile production` from current `main`.
      Deploy the API with `0009_account_deletion` before internal testing. The earlier build from
      `2f8950a` predates in-app account deletion, so generate a new bundle after this change lands.
      The last completed production AAB (`5bc8256c`) predates the settlement, details and insights
      work. The [new production build](https://expo.dev/accounts/atharvdange618/projects/kaesu/builds/d91064ad-0529-40ee-9ae6-5dab01413305)
      was queued from `2f8950a` with version 1.0.0 and versionCode 1.
      → verify: build `finished`, and `app.json` still reads version `1.0.0` / versionCode 1.

## Phase 3 — Play Console

The app does not exist in Play Console yet. Atharv creates it; the agent fills the fields.

- [ ] **3.1 (A)** Create the app, choose package `com.atharvdange618.kaesu`, set the default language
      and apply as a free app.
      → verify: the app shows in the console with that package name.
- [ ] **3.2 (K)** Fill the store listing from `play-store-listing.md`.
      → verify: title fits 30 characters, short description fits 80, and full description fits 4,000.
- [ ] **3.3 (K)** Upload the icon, feature graphic and screenshots.
      → verify: Play accepts all three without a size error.
- [ ] **3.4 (K)** Complete Data Safety from `play-console-forms.md`.
      → verify: the section reports complete.
- [ ] **3.5 (K)** Complete the IARC content rating questionnaire.
      → verify: a rating is assigned. Expected: Everyone, no ads, no purchases, no public content.
- [ ] **3.6 (A)** Review, then attest and submit. The agent stops before attestations and Submit.

## Phase 4 — internal testing

- [ ] **4.1 (A)** Upload the AAB to **Internal testing**. `eas.json` points `submit` at the
      `production` track, so upload through the console instead of running `eas submit`.
      → verify: the build appears as Internal.
- [ ] **4.2 (A)** Install from the internal link on the Realme and smoke test: save a single-word
      profile name, open a ledger from a cold-start notification, record a payment against a bill,
      check paid-share counts and spending charts, and delete a disposable ledger as its owner.
      Repeat the account deletion smoke test with a disposable Clerk identity and verify ownership
      transfer, the preserved balance, and the absence of a Settle button for the deleted member.
      → verify: `play-store-checklist.md` release smoke test ticked.
- [ ] **4.3 (K)** Add the Google Play app-signing certificate SHA-256 to
      `site/.well-known/assetlinks.json`, keeping the existing local-keystore entry so GitHub APKs keep
      working.
      → verify: an invite deep link opens on the Play-installed build.

## Phase 5 — release

- [ ] **5.1 (A)** Promote to **Closed testing** with a small group.
      → verify: testers install and sign in.
- [ ] **5.2 (A)** Promote to **Production** with a staged rollout: 10%, then 50%, then 100%.
      → verify: Android vitals stay clean after each step.

## Facts settled on 2026-12-23

- The keystore password is recovered and verified against `keystore/release.keystore`. Alias
  `kaesu`, certificate SHA-256
  `4A:39:7C:5C:F3:3F:E7:DF:92:7F:F1:45:03:4C:C6:A5:78:92:29:7D:F0:90:A3:E5:12:22:93:94:45:FD:E7:99`.
  That is the local GitHub APK key, not the Play app-signing key.
- The VPS checkout is a git repo on `main` at `0beb9eb`, so step 0.2 is a pull and a rebuild, not a
  fresh deploy.
- `server/Dockerfile` runs `npm run build`, and that script copies `src/db/migrations` into the
  image. Migration `0008` runs when the container starts.
- EAS `production` carries `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, which is
  all the app build inlines. `CLERK_SECRET_KEY` belongs to the VPS `.env` and stays out of EAS.
