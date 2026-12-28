# Play Store Pre-Launch Checklist

App: **Kaesu** (`com.atharvdange618.kaesu`) · GitHub version: `1.1.0` (`versionCode` 2) · Play closed testing: `1.0.0` (`versionCode` 1)
Website: https://kaesu.atharvdange.com · Privacy: https://kaesu.atharvdange.com/privacy · Delete data: https://kaesu.atharvdange.com/delete-data
Play listing: https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu

## Release artifacts

- [x] `app.json` has `version` `1.1.0` and `android.versionCode` 2 for the GitHub release. Play still needs a new AAB before the next Play upload.
- [ ] AAB built with `eas build --platform android --profile production` (EAS signs with its own production credentials; the local keystore plugin skips itself on EAS).
- [x] GitHub v1.0.0 release APKs built, signed with `keystore/release.keystore` (alias `kaesu`), and published: `app-arm64-v8a-release.apk`, `app-x86_64-release.apk`, and `app-universal-release.apk`.
- [x] EAS production keystore (alias `upload`) and its password backed up offline. Later GitHub APKs use `eas build --platform android --profile production-apk`.
- [ ] Offline backup of the old `keystore/release.keystore` password. That password is still missing, so v1.0.0 GitHub installs cannot update in place.
- [x] App lint, app and server typechecks, and all 195 tests passed in local checks and release CI.
- [x] Release APK smoke-tested on Android: save a single-word profile name, open a ledger from a cold-start notification, record a payment against a bill, check paid-share counts and spending charts, and delete a disposable ledger as its creator.
- [ ] API rollout applies migrations through `0009_account_deletion` before distributing the build with in-app account deletion.

## Store listing

- [x] App name: `Kaesu` (or `Kaesu: Shared Expenses`, within Play's 30-character title limit).
      Play listing is `Kaesu: Shared Expenses` (22/30). Status: Live in closed testing.
- [x] Short description (80 characters max): `Split shared bills with roommates and always see who owes whom.`
      Saved at 63/80.
- [x] Full description (4,000 characters max): cover shared ledgers, equal and exact splits, INR balances, bill-level repayments, entry history, spending charts, recurring bills, targeted notifications, and former members. Explain that members pay outside Kaesu and record their own payments.
      Saved at 2,529/4,000 from `play-store-listing.md`.
- [x] App icon: 512x512 PNG, 32-bit with alpha.
      Play has `icon-512.png` at 512x512.
- [x] Feature graphic: 1024x500 PNG.
      Play has `feature-graphic.png` at 1024x500.
- [x] Four phone screenshots captured at the emulator's native 1280×2856 resolution.
      [Screenshot files](assets/screenshots/). Play has all four, `01` through `04`, at 1280x2856.
- [x] Category: Finance (confirm against Play's current category list).
- [x] Contact email: `atharvdange618@gmail.com`.
- [x] Privacy policy URL: `https://kaesu.atharvdange.com/privacy`.
      Live URL returns 200. Publishing overview lists that privacy URL.
- [ ] Delete data URL: `https://kaesu.atharvdange.com/delete-data`.
      Live URL returns 200. Re-open Data safety preview before ticking.
- [x] Website URL: `https://kaesu.atharvdange.com`.
      Live URL returns 200. Store settings lists that website.

## Technical requirements

- [ ] Target SDK meets Play's current requirement (the GitHub v1.0.0 APK targets API 36; check the Play AAB and Play Console requirement separately).
- [ ] Minimum SDK 24 (Android 7.0).
- [ ] App bundle in AAB format uploaded for Play; APKs are only for GitHub Releases.
- [ ] R8 minification and resource shrinking on: `android.enableMinifyInReleaseBuilds=true`, `android.enableShrinkResourcesInReleaseBuilds=true`.
- [ ] Native ABIs in the release build: `arm64-v8a` and `x86_64`. Play generates splits from the AAB. GitHub APKs after v1.0.0 come from the EAS `production-apk` profile.
- [ ] Play App Signing enabled (upload key is the EAS production credential). Later GitHub APKs use that same EAS key. Play still delivers APKs signed with the Play app-signing key.
- [x] Add the Google Play app-signing certificate SHA-256 fingerprint to `site/.well-known/assetlinks.json` and verify invitation links on a Play-installed build.
- [x] Add the EAS upload certificate SHA-256 fingerprint to `site/.well-known/assetlinks.json` before distributing a GitHub APK signed with that key. Keep the v1.0.0 GitHub fingerprint for remaining installs.
- [ ] No debug logging in release; release build has no `usesCleartextTraffic` for production API.
- [ ] `google-services.json` is present for the EAS build (gitignored, allowed through `.easignore`) and `google-services` config points at the Kaesu Firebase project.
- [ ] EAS `production` environment has `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `EXPO_PUBLIC_API_URL`, and any server secrets needed by the hosted API.

## Content rating

- [ ] Complete the IARC questionnaire. Expected: Everyone, no ads, no in-app purchases, no user-to-user public content (ledgers are invite-only).
- [ ] Declare that the app tracks financial records entered by users but does not process payments or give financial advice.

## Data safety

Declare what the hosted service actually stores (see `site/privacy.html` and the server schema):

- [ ] **Personal info:** name, email address, user ID (Clerk), and optional UPI ID.
- [ ] **Financial info:** user-entered expense and settlement amounts, dates, notes, categories, and UTR references. Kaesu does not collect bank or card details.
- [ ] **App activity / other user content:** ledger names, membership history, recurring bill templates, invite codes, and append-only activity snapshots.
- [ ] **Device or other IDs:** Expo push token for notifications, only if notifications are allowed.
- [ ] Not collected: location, contacts, photos, health data, messages, browsing history, advertising ID.
- [ ] Not used for advertising, tracking, or sold. Review Play's service-provider treatment and declare processors that receive data: Clerk (sign-in), Google (sign-in and Firebase Cloud Messaging delivery), Expo (push delivery), Hostinger (server and SQLite database).
- [ ] Data encrypted in transit (HTTPS/WSS at the API and site).
- [ ] Account deletion: verify Profile → Delete account requires ownership transfer for each shared ledger the user owns. Complete deletion with a disposable Clerk account and verify that the account and private data disappear, the old session loses access, and shared balances stay correct. Verify the public email request path separately.
- [ ] Data retention: account data stays while the account exists; the activity feed is append-only.

## Release tracks

- [ ] Upload AAB to **Internal testing** first. `eas.json` sets `submit.production.android.track` to `production`, so use Play Console for an internal upload or change the submit profile before running `eas submit`.
- [ ] Add testers, install from the Play internal link, and test sign-in, invites, expenses, settlements, recurring bills, notifications, and account deletion request flow.
- [x] Promote to **Closed testing** with a small group.
      Live at https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu.
- [ ] Promote to **Production** with a staged rollout (10% then 50% then 100%) and monitor Android vitals after each step.
- [ ] Publish the GitHub release draft only after the APKs attached to it are tested and the notes match the shipped build.

## Post-launch

- [ ] Watch Play Console Android vitals (crash rate, ANR rate) and reviews. Kaesu has no crash-reporting SDK yet; decide whether to add one before launch, since it needs a dependency and privacy update.
- [ ] Triage GitHub issues and confirm the hosted API stays healthy.
- [ ] Keep `CHANGES.md` updated for each release and bump `android.versionCode` before every Play upload.
- [ ] Tag each release `vX.Y.Z` and keep the tag, GitHub release, and Play listing on the same version.
