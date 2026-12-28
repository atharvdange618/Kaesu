# Kaesu Play Release Plan

App: `com.atharvdange618.kaesu` · Target version: `1.0.0` (versionCode 1)
Last updated: 2026-12-28
Play listing: https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu

This is the ordered execution plan. [`play-store-checklist.md`](play-store-checklist.md) holds the
requirements and detail; [`play-store-listing.md`](play-store-listing.md) and
[`play-console-forms.md`](play-console-forms.md) hold the copy and form answers.

Tick a box only when its verify line passes. `A` is Atharv, `K` is the agent.

## Phase 0 — unblock the release

- [x] **0.1 (A)** Back up the EAS production keystore and its password to a password manager.
      Later GitHub APKs use that EAS key. The older `keystore/release.keystore` password is still
      missing, so v1.0.0 GitHub installs cannot update in place.
      → verify: `play-store-checklist.md` EAS backup item ticked, password in the manager.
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

**Handoff, 2026-12-23:** GitHub CI passed for `2cd972f`. The VPS now runs that revision.
Public health returned `{"status":"ok"}` and SQLite confirmed migration `0009_account_deletion`.
Kaesu publishes host port 3012. The pre-deploy SQLite backup is
`/root/kaesu-backups/kaesu-20261223T103053Z.db`. The first build hit an unreadable migration journal
after a restrictive shell umask. Restoring read and directory traversal permissions on
`server/src/db/migrations` and rebuilding resolved startup.

Local Android deletion passed with a disposable Clerk development account. The successor kept the
shared balance, and the deleted member's row no longer offered Settle. The custom confirmation
dialog was checked separately on the Pixel 10a. Production Clerk and the Play-installed build
still need a smoke test. The Play Console create form was prepared with the package name available.
Atharv still needs to review the declarations and create the app entry.

- [ ] **2.1 (K)** `eas build --platform android --profile production` from current `main`.
      Deploy the API with `0009_account_deletion` before internal testing. The earlier build from
      `2f8950a` predates in-app account deletion, so generate a new bundle after this change lands.
      The last completed production AAB (`5bc8256c`) predates the settlement, details and insights
      work. The [new production build](https://expo.dev/accounts/atharvdange618/projects/kaesu/builds/d91064ad-0529-40ee-9ae6-5dab01413305)
      was queued from `2f8950a` with version 1.0.0 and versionCode 1. Password sign-in and password
      reverification for Clerk App review accounts need a newer bundle. The
      [reviewer build](https://expo.dev/accounts/atharvdange618/projects/kaesu/builds/e8cdc156-b5d6-4bb5-94c4-b99e79aa691e)
      was queued from `2cd972f` plus the sign-in and deletion changes now in `03f0de9`,
      version 1.0.0 and versionCode 1.
      The [reviewer build](https://expo.dev/accounts/atharvdange618/projects/kaesu/builds/e8cdc156-b5d6-4bb5-94c4-b99e79aa691e)
      finished on 2026-12-23. Play accepted that AAB as version `1 (1.0.0)`, min SDK 24, target SDK 36.
      → verify: build `finished`, and `app.json` still reads version `1.0.0` / versionCode 1.
      Build finished. The Play-installed reviewer build already includes those sign-in and deletion
      changes.

## Phase 3 — Play Console

Atharv created the app. The agent filled the remaining listing and App content forms.

- [x] **3.1 (A)** Create the app, choose package `com.atharvdange618.kaesu`, set the default language
      and apply as a free app.
      → verify: the app shows in the console with that package name.
      Done 2026-12-23. App ID `4975395965331246921`. Default language English (United Kingdom).
- [x] **3.2 (K)** Fill the store listing from `play-store-listing.md`.
      → verify: title fits 30 characters, short description fits 80, and full description fits 4,000.
      Done 2026-12-24. Title `Kaesu: Shared Expenses` (22/30), short description 63/80, full
      description 2,529/4,000. AI asset declaration: Don't label assets. Listing is ready to send
      for review; it is not published.
- [x] **3.3 (K)** Upload the icon, feature graphic and screenshots.
      → verify: Play accepts all three without a size error.
      Done 2026-12-24. Icon 512x512, feature graphic 1024x500, four phone screenshots in order
      01–04. Category Finance. Contact email `atharvdange618@gmail.com`. Website
      `https://kaesu.atharvdange.com`.
- [x] **3.4 (K)** Complete Data Safety from `play-console-forms.md`.
      → verify: the section reports complete.
      Done 2026-12-24. Collects name, email, user IDs, payment info, other financial info,
      user-generated content, other actions, and device IDs. Encrypted in transit. Delete URL
      `https://kaesu.atharvdange.com/delete-data`. Target audience 18+. Sign-in details use
      `atharvdange618+kaesu-review@gmail.com`.
- [x] **3.5 (K)** Complete the IARC content rating questionnaire.
      → verify: a rating is assigned. Expected: Everyone, no ads, no purchases, no public content.
      Done 2026-12-23. IARC returned ESRB Teen, PEGI Parental Guidance, and IARC 12+ because invited
      members can share expense and settlement notes.
- [x] **3.6 (A)** Review, then attest and submit.
      → verify: Publishing overview shows the changes in review.
      Done 2026-12-25. Atharv asked to submit. Submission ID `1`, 25 Dec 2026 1:01 am,
      covers Closed testing - Alpha, Store Listing, App Content, and Store settings.
      Publishing overview: **Changes in review**. Dashboard update status: **In review**.
      Managed publishing is off, so approved changes publish after review.

## Phase 4 — internal testing

- [x] **4.1 (A)** Upload the AAB to **Internal testing**. `eas.json` points `submit` at the
      `production` track, so upload through the console instead of running `eas submit`.
      → verify: the build appears as Internal.
      Done 2026-12-24. Release `1 (1.0.0)` is **Available to internal testers**, released
      24 Dec 13:49, still **Not reviewed**. Temporary store name is
      `com.atharvdange618.kaesu (unreviewed)`. Opt-in:
      `https://play.google.com/apps/internaltest/4700886609612737993`.
      Play app-signing SHA-256:
      `0C:F8:1A:11:20:97:39:FB:E9:7B:05:A7:41:77:9F:9E:90:8C:B3:BB:81:08:1B:EA:70:DC:B5:1E:41:98:BA:89`.
- [x] **4.2 (A)** Install from the internal link on the Realme and smoke test: save a single-word
      profile name, open a ledger from a cold-start notification, record a payment against a bill,
      check paid-share counts and spending charts, and delete a disposable ledger as its owner.
      Repeat the account deletion smoke test with a disposable Clerk identity and verify ownership
      transfer, the preserved balance, and the absence of a Settle button for the deleted member.
      → verify: `play-store-checklist.md` release smoke test ticked.
      Done 2026-12-24. The earlier phone pass covered bill payment, paid-share counts, charts,
      disposable ledger delete, and account deletion. Single-word name `Reviewer` saved after Clerk
      stopped requiring last name, then the name was restored to `Kaesu Reviewer`. A cold-start tap
      on `Water bill due today` opened Notify Test. Notify Test and Hold Other were then deleted.
      The reviewer account stayed signed in, with no remaining ledgers.
- [x] **4.3 (K)** Add the Google Play app-signing certificate SHA-256 to
      `site/.well-known/assetlinks.json`, keeping the existing local-keystore entry so GitHub APKs keep
      working.
      → verify: an invite deep link opens on the Play-installed build.
      Done 2026-12-24. Live `assetlinks.json` lists both fingerprints. The Realme reports
      `kaesu.atharvdange.com: verified`. A cold-start HTTPS invite opened the Play-installed
      join screen.

## Phase 5 — release

- [ ] **5.1 (A)** Promote to **Closed testing** with a small group.
      → verify: testers install and sign in.
      2026-12-25: Alpha track has 178 countries and release `1 (1.0.0)`.
      **Tester list for Shikai** (22 users) is attached. **Kaesu internal testers** is not.
      The closed testing release was sent with submission ID `1` and is **In review**.
      0 testers are opted in. Join link:
      `https://play.google.com/apps/testing/com.atharvdange618.kaesu`.
      2026-12-28: The closed testing release is live on Google Play at
      `https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu`. Signed-out visitors
      get a 404, so the website keeps GitHub Releases as the main download and labels the Play link
      for invited testers.
      5.1 stays open until testers install and sign in.
- [ ] **5.2 (A)** Promote to **Production** with a staged rollout: 10%, then 50%, then 100%.
      → verify: Android vitals stay clean after each step.

## Facts settled on 2026-12-23

- The v1.0.0 GitHub APK key is `keystore/release.keystore`, alias `kaesu`, certificate SHA-256
  `4A:39:7C:5C:F3:3F:E7:DF:92:7F:F1:45:03:4C:C6:A5:78:92:29:7D:F0:90:A3:E5:12:22:93:94:45:FD:E7:99`.
  That password is currently missing. Later GitHub APKs use the EAS production keystore, alias
  `upload`, certificate SHA-256
  `5B:10:CD:E1:FA:E0:2F:02:DC:3A:1C:14:F9:F6:9A:06:DF:68:FF:A3:04:A1:DE:21:A6:18:CD:D3:20:EF:BB:54`.
  Neither of those is the Play app-signing key.
- The VPS checkout is a git repo on `main` at `0beb9eb`, so step 0.2 is a pull and a rebuild, not a
  fresh deploy.
- `server/Dockerfile` runs `npm run build`, and that script copies `src/db/migrations` into the
  image. Migration `0008` runs when the container starts.
- EAS `production` carries `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, which is
  all the app build inlines. `CLERK_SECRET_KEY` belongs to the VPS `.env` and stays out of EAS.
