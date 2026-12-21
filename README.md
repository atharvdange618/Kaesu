# ![Kaesu logo](site/assets/kaesu-lockup.svg)

**Shared expense ledgers for roommates and friends.**

One person pays a bill, Kaesu splits it among the people who shared it, and the ledger always answers one question: who owes whom, and how much.

Kaesu is an Android app built for flatmates and friend groups who cover bills for each other all month and settle up later. No one keeps a running total in their head and no one does month-end math.

Website: **[kaesu.atharvdange.com](https://kaesu.atharvdange.com)**

![Kaesu landing page with the headline "Who owes whom, always current." and a sample Flat 402 ledger](site/assets/og-image.png)

## Get the app

**[Download the APK](https://github.com/atharvdange618/kaesu/releases)** from the Releases page. Version 1.0.0 runs on Android 7.0 and newer. A Play Store release is planned.

<p align="center">
  <img src="sign-in-screen.png" alt="Kaesu Android sign-in screen with an example grocery split and Google and email sign-in options" width="300" />
</p>

## Source and license

The source is public so you can read what Kaesu does with your data before you trust it with a rent split. Kaesu is **source available**, not open source: you may audit it and build a copy for yourself, but you may not redistribute it, publish a fork, or use it commercially. Read the [Kaesu Source Available License](LICENSE). Official builds come only from this repository's Releases page and from Google Play.

## What Kaesu does

- **One ledger per home or group.** Share it with an invite link. A shared bill for three or more people lives in one place, not split across pair ledgers.
- **Splits for real life.** Mark who paid, pick who shared it, and split equally or enter exact amounts in paise. The payer does not have to be part of the split. Shares are stored per person, so joining later never changes what an existing member owes.
- **Balances that settle cleanly.** Kaesu folds expenses and settlements into one net position per person and shows the fewest transfers needed to clear the ledger.
- **UPI settlements with a confirm step.** Save your UPI ID, open your UPI app with the amount and payee filled in, then confirm what you paid. The payment is recorded only after you confirm it.
- **Recurring bills.** Rent auto-logs on its day with a fixed amount and participants. Variable bills like electricity send a reminder to the usual payer to enter the amount.
- **An activity feed you can trust.** Every member can add, edit, or delete an entry. Edits show the old value next to the new one, and deletes keep a full snapshot of what was removed.
- **Notifications that stay relevant.** Only the payer and the people who shared an entry get notified about it. Activity between other members stays in the feed.
- **Former members keep their history.** Moving out does not erase a balance. Mark the member former, keep settling, and new members start owing nothing for earlier expenses.

Currency is INR only, stored as integer paise everywhere. Kaesu records settlements; it does not process payments or verify that a UPI transfer happened.

## How a shared bill moves through Kaesu

1. **Log the expense.** Amount, who paid, who shared it, category, the date it happened, and an optional note. Every entry keeps both the date it happened and when it was recorded, so backfilled bills land in the right month.
2. **Balances update.** Each person's net position changes and the ledger shows one figure per pair that owes money.
3. **Settle up.** Open the UPI intent with the amount and payee prefilled. When you return, confirm the payment with the date, an optional UTR, and a note. The settlement updates the balances and appears in the feed.

## Tech stack

| Layer    | Choice                                                        |
| -------- | ------------------------------------------------------------- |
| App      | Expo SDK 58, React Native, expo-router, TypeScript            |
| Auth     | Clerk with Google sign-in and email codes                     |
| API      | Node.js 22, Express 5, Zod, TypeScript                        |
| Database | SQLite through Drizzle ORM and better-sqlite3, single process |
| Push     | Expo Notifications delivered by FCM on Android                |
| Tests    | Vitest for app logic and API routes                           |
| Hosting  | Docker compose for the API, EAS Build for Android releases    |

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

Local signed APKs for GitHub Releases are built from the generated `android/` project with `KAESU_KEYSTORE_PASSWORD=<password> npm run android:assemble`. The build expects `keystore/release.keystore` (alias `kaesu`, both gitignored) and writes `app-arm64-v8a-release.apk`, `app-x86_64-release.apk`, and `app-universal-release.apk` under `android/app/build/outputs/apk/release/`. See [`store/play-store-checklist.md`](store/play-store-checklist.md) for release steps.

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

- [`docs/spec.md`](docs/spec.md): what Kaesu does and what stays out of v1
- [`docs/decisions.md`](docs/decisions.md): every locked product and architecture decision with its rationale
- [`designs/preview.png`](designs/preview.png): screen direction and the Matcha Milk palette

## Author

Built by **Atharv Dange**.

- Website: [kaesu.atharvdange.com](https://kaesu.atharvdange.com)
- X: [@atharvdangedev](https://x.com/atharvdangedev)
- GitHub: [atharvdange618](https://github.com/atharvdange618)
