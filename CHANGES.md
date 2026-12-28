# Changelog

## Google Play closed testing

Kaesu is in closed testing on [Google Play](https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu). Invited testers can install it from the listing after joining the test. The website and README now link to that listing.

## v1.1.0 (December 24, 2026)

**v1.1.0** (Android version code **2**) is the second Kaesu release on GitHub Releases. It needs API migrations through `0009_account_deletion`.

- Record a payment toward one expense. Each bill shows partial and paid shares, including how many members have paid their share.
- Home shows only the net transfers you send or receive. Kaesu records payments made outside the app and no longer opens UPI payment links.
- Tap an expense or settlement to see its details, edit history, and available actions.
- Activity shows spending by category for the selected month. Spending Insights compares your share of ledger expenses with group spending over six months.
- Ledger owners can permanently delete a ledger from the Home drawer after confirming it will be removed for all members.
- Delete your account from Profile after verifying your email and transferring ownership of any shared ledgers you own. Shared balances remain visible, and deleted accounts cannot receive new settlements.
- Profile accepts single-word names and shows more specific save errors. Empty and overlong ledger names get clear messages.
- Notification taps reopen the relevant ledger, including when it is already selected or the app starts from a notification.
- GitHub APKs are signed with the EAS production upload key. The v1.0.0 GitHub APKs used a different certificate, so those installs need an uninstall before v1.1.0 will install.

## v1.0.0 (December 21, 2026)

**v1.0.0** (Android version code **1**) is the first Kaesu release on GitHub Releases. A Google Play release is planned separately. Kaesu records shared expenses and settlements for roommates and friend groups, in INR integer paise, and always shows who owes whom.

### Features

- **Shared ledgers:** one ledger per home or friend group, with invite links that expire after 7 days and can be revoked. Invitations include the ledger name and an HTTPS link that opens Kaesu with the code ready to accept. Every active member can add, edit, and delete entries.
- **Expenses:** equal or exact per-person shares, payer outside the split allowed, optional note, happened-on date separate from the logged date, and ten fixed categories.
- **Balances:** simplified net transfers of at most n - 1 payments, with participant snapshots on every expense so new members owe nothing for earlier bills.
- **Settlements:** record amount paid, actual paid date, optional UTR and note. Edit or delete a settlement later from Activity, with old-to-new changes and full snapshots kept in the activity feed.
- **UPI settle flow:** save a UPI ID on Profile, open the preferred UPI app with amount, payee, and note prefilled, then confirm the payment in Kaesu. Kaesu does not move money or verify transfers.
- **Recurring bills:** fixed templates auto-log on their due day; variable templates remind the usual payer. Fixed and variable templates can be created from the expense form and paused or resumed from Recurring.
- **Activity feed and push notifications:** aggregate activity across ledgers, old-to-new edit details, deleted-entry snapshots, and targeted notifications for the people an entry touches.
- **Former members:** mark a member former or leave a ledger; balances carry over and settlements can continue. Color-coded balances use the Matcha Milk palette.
- **App patterns:** optimistic recurring pauses and member removal, deletable expense undo, local form drafts, retry-safe API requests with idempotency keys, stale-aware refresh, skeleton loading states, an error boundary, and Android predictive back.

### Build and release

- R8 minification and resource shrinking for release builds.
- Local release APKs are signed with `keystore/release.keystore` (alias `kaesu`) and built for `arm64-v8a` and `x86_64`, with a universal APK, through `npm run android:assemble`.
- Play Store AAB builds use EAS `production` credentials through `eas build --platform android --profile production`.
- Site adds a Delete Your Data page at https://kaesu.atharvdange.com/delete-data.
