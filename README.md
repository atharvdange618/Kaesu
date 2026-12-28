# ![Kaesu logo](site/assets/kaesu-lockup.svg)

**Shared expense ledgers for roommates and friends.**

One person pays a bill, Kaesu splits it among the people who shared it, and the ledger always answers one question: who owes whom, and how much.

Kaesu is an Android app built for flatmates and friend groups who cover bills for each other all month and settle up later. No one keeps a running total in their head and no one does month-end math.

Website: **[kaesu.atharvdange.com](https://kaesu.atharvdange.com)**

![Kaesu landing page with the headline "Who owes whom, always current." and a sample Flat 402 ledger](site/assets/og-image.webp)

## Get the app

**[Download Kaesu v1.1.0](https://github.com/atharvdange618/Kaesu/releases/tag/v1.1.0)** from the Releases page. Kaesu runs on Android 7.0 and newer.

The release includes one APK with ARM64 and x86_64. If you installed v1.0.0 from GitHub, uninstall it before installing v1.1.0.

Kaesu is also in **closed testing on [Google Play](https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu)**. Invited testers [join the test](https://play.google.com/apps/testing/com.atharvdange618.kaesu) with the Google account on the tester list, then install from that listing. Google Play signs its builds with a different key, so uninstall a GitHub build before installing from Play.

<p align="center">
  <img src="sign-in-screen.png" alt="Kaesu Android sign-in screen with an example grocery split and Google and email sign-in options" width="300" />
</p>

## Source and license

The source is public so you can read what Kaesu does with your data before you trust it with a rent split. Kaesu is **source available**, not open source: you may audit it and build a copy for yourself, but you may not redistribute it, publish a fork, or use it commercially. Read the [Kaesu Source Available License](LICENSE). Official builds are available on this repository's Releases page and, for invited testers, on [Google Play](https://play.google.com/store/apps/details?id=com.atharvdange618.kaesu).

## What Kaesu does

These features describe the current source. See the [changelog](CHANGES.md) for what is in the downloadable release.

- **One ledger per home or group.** Share a named invitation with a link that opens Kaesu with the invite code ready to accept. A shared bill for three or more people lives in one ledger.
- **Splits for real life.** Mark who paid, pick who shared it, and split equally or enter exact amounts in paise. The payer does not have to be part of the split. Shares are stored per person, so joining later never changes what an existing member owes.
- **See your transfers.** Home shows only the transfers you send or receive. Kaesu calculates them from the whole ledger.
- **Record repayments.** Record a ledger-wide settlement from Home or a payment toward one bill from its expense details. Expense details show each share and how many are paid. Settlement details show the payment and any linked bill. Both screens show edit history.
- **See where the money went.** Activity breaks down shared spending by category for the selected month. Spending insights compares your share with group spending over six months.
- **Recurring bills.** Rent auto-logs on its day with a fixed amount and participants. Variable bills like electricity send a reminder to the usual payer to enter the amount.
- **An activity feed you can trust.** Active members can add, edit, or delete expenses and settlements. Edits show the old value next to the new one, and deletes keep a full snapshot of what was removed.
- **Notifications that stay relevant.** Only the payer and the people who shared an entry get notified about it. Activity between other members stays in the feed.
- **Former members keep their history.** Moving out does not erase a balance. Mark the member former, keep settling, and new members start owing nothing for earlier expenses.
- **Delete a ledger you own.** Open the ledger drawer and tap **Delete ledger**. The confirmation explains what will be removed for everyone before you proceed.
- **Delete your account.** Open **Profile → Delete account**, choose an active successor for each shared ledger you own, then verify your email. Kaesu keeps the shared balances other members need and removes settlement actions for deleted accounts.

Currency is INR only, stored as integer paise everywhere. You make payments outside Kaesu and record them yourself.

## How a shared bill moves through Kaesu

1. **Log the expense.** Amount, who paid, who shared it, category, the date it happened, and an optional note. Every entry keeps both the date it happened and when it was recorded, so backfilled bills land in the right month.
2. **Balances update.** Home shows any net transfer you send or receive. Open the expense to see who shared it and which shares are paid.
3. **Settle up.** Pay outside Kaesu. Record the amount and date from Home, or open the expense to record a payment toward that bill. You can add a UTR and a note.

## Tech stack

| Layer    | Choice                                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| App      | Expo SDK 58, React Native, expo-router, TypeScript                                                           |
| Auth     | Clerk with Google sign-in and email codes                                                                    |
| API      | Node.js 22, Express 5, Zod, TypeScript                                                                       |
| Database | SQLite through Drizzle ORM and better-sqlite3, single process                                                |
| Push     | Expo Notifications delivered by FCM on Android                                                               |
| Tests    | Vitest for app logic and API routes                                                                          |
| Hosting  | Docker Compose for the API, Vercel for the website, GitHub Releases for APKs, Google Play for closed testing |

The ledger math lives in `shared/` and runs in both the app and the API, so the client and server agree on every split and transfer.

## Run locally

**Prerequisites:** Node.js 22, Docker, Android Studio or a physical Android device, and a Clerk app with development keys.

1. Copy `.env.example` to `.env` and fill in your Clerk publishable and secret keys. Leave `EXPO_PUBLIC_API_URL` as `http://10.0.2.2:3001` for the Android emulator, or set it to your computer's LAN address on port `3001` for a physical phone.

2. Start the API:

   ```bash
   docker compose up -d --build
   ```

   The API listens on port `3001` and stores data in the `kaesu-data` Docker volume. Check it with `curl http://127.0.0.1:3001/health`.

   To run it without Docker, use `cd server && npm ci && npm run dev`.

3. Install dependencies and start the app:

   ```bash
   npm install
   npm start
   ```

4. Build and install the Android app with `npm run android`, or build a Play Store release bundle with `eas build --platform android --profile production`.

GitHub Release APKs after v1.0.0 are built with `eas build --platform android --profile production-apk`. EAS signs them with the production upload keystore (alias `upload`). Download the finished APK from the Expo build page and attach it to the GitHub release. The v1.0.0 GitHub APKs used a different certificate, so anyone who installed those builds uninstalls Kaesu before installing a later GitHub APK. See [`store/play-store-checklist.md`](store/play-store-checklist.md) for release steps.

`EXPO_PUBLIC_*` values are inlined into the app bundle at build time, not read by the server. The server only needs `CLERK_SECRET_KEY`, plus optional `DATABASE_PATH` and `PORT`.

## Self-host the API

The repo ships a production `server/Dockerfile` and `docker-compose.yml`.

```bash
docker compose up -d --build
docker compose logs -f api
```

- The container listens on port `3001`. Publish it on another host port by setting `PORT` in the root `.env`.
- Set `DATABASE_PATH` to an absolute path on the host or mount the data directory as a volume.
- Startup runs database migrations automatically.
- SQLite is single process. Keep one API container and back up the database file regularly.
- Never run `docker compose down -v` against real data. The `-v` flag deletes the database volume.

## Project layout

```text
src/            Expo app screens and components
server/         Express API, SQLite schema, migrations, and push sender
shared/         Ledger calculations shared by the app and the API
designs/        Screen explorations and design notes
docs/           Product spec, architecture decisions, and working notes
site/           Official website (kaesu.atharvdange.com), deployed on Vercel
```

## Documentation

- [Changelog](CHANGES.md)
- [`docs/spec.md`](docs/spec.md): what Kaesu does and what stays out of v1
- [`docs/decisions.md`](docs/decisions.md): every locked product and architecture decision with its rationale
- [`designs/preview.png`](designs/preview.png): screen direction and the Matcha Milk palette
- [Privacy Policy](https://kaesu.atharvdange.com/privacy)
- [Terms of Service](https://kaesu.atharvdange.com/terms)
- [Delete Your Data](https://kaesu.atharvdange.com/delete-data)

## Author

Built by **Atharv Dange**.

- Website: [kaesu.atharvdange.com](https://kaesu.atharvdange.com)
- X: [@atharvdangedev](https://x.com/atharvdangedev)
- GitHub: [atharvdange618](https://github.com/atharvdange618)
