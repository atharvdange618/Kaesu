# Google Play Console Form Answers - Kaesu

Aligned with `main` at `2f8950a` (D-028 to D-030). Live endpoints verified HTTP 200 on Dec 23, 2026.

## Release Prerequisite on `main`

Before distributing the next Play build, deploy the API with migrations through `0009_account_deletion`. The existing production build predates in-app account deletion.

## Store Listing Metadata & URLs

- **Package name**: `com.atharvdange618.kaesu`
- **Category**: Finance (confirm against Play's current list)
- **Contact email**: `atharvdange618@gmail.com`
- **Website URL**: `https://kaesu.atharvdange.com`
- **Privacy policy URL**: `https://kaesu.atharvdange.com/privacy`
- **Delete data URL**: `https://kaesu.atharvdange.com/delete-data`

## Data Safety, Content Rating & App Access

| Play Console section           | Value to declare                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Personal info                  | Name, email address, Clerk user ID, optional UPI ID (retained for older builds). Used for app functionality only.                                                                                                                                                                                                                                                                    |
| Financial info                 | User-entered expense and settlement amounts, dates, notes, categories, optional UTR references, and linked expense when present. No bank or card details.                                                                                                                                                                                                                            |
| App activity / user content    | Ledger names, membership history, recurring bill templates, invite codes, and append-only activity snapshots.                                                                                                                                                                                                                                                                        |
| Device or other IDs            | Expo push token for notifications, only when the user enables notifications.                                                                                                                                                                                                                                                                                                         |
| Not collected                  | Location, contacts, photos, health data, messages, browsing history, advertising ID. No ads, no tracking, no data sold.                                                                                                                                                                                                                                                              |
| Service providers / processors | Clerk (auth), Google (sign-in and FCM push), Expo (push delivery), Hostinger VPS (API server and SQLite DB). Website Telemetry is cookieless web analytics only, not in the Android app.                                                                                                                                                                                             |
| Encryption & deletion          | Encrypted in transit (HTTPS/WSS). Profile → Delete account starts in-app deletion and requires an active successor for each shared ledger the user owns. The public `/delete-data` page accepts email requests. Shared accounting entries needed by other members use a ledger-local “Deleted member” identity. Verify fulfillment with a disposable Clerk account after deployment. |
| Financial features             | Kaesu tracks shared expenses and lets users record repayments they made separately. It does not move money or offer loans, investments, or financial advice. Use this scope when answering the live Financial features form.                                                                                                                                                         |
| IARC content rating & audience | Expected Everyone; no ads, no IAP, no public user-to-user content (invite-only ledgers); tracks self-reported financial records only (no payment processing or financial advice). Target audience 18+ to match terms and privacy policy.                                                                                                                                             |
| App access (reviewer sign-in)  | Required: every screen sits behind Clerk sign-in (Google or email verification code). Provide test sign-in instructions or a reviewer account before submitting.                                                                                                                                                                                                                     |
