# Kaesu

Shared expense ledgers for roommates and friends. One person pays a bill, the app splits it among whoever shared it, and the ledger always answers one question without manual math: who owes whom, and how much.

Kaesu is the roommate version of the split core built in Tabi (integer paise splits, per-expense participant snapshots and stored shares, settlements folded into net positions, simplified transfers). Built so far: Clerk sign-in (Google plus email code, D-013), group ledgers with invite links (D-014, D-024), expenses with equal or exact paise splits (D-022), expense edit and delete with an append-only activity feed (D-006), settlements in the Activity feed, UPI settlements recorded on confirmation (D-007), recurring templates with fixed auto-log and variable due-day reminders (D-004, D-017), targeted Expo push notifications (D-020), and a three-tab Home, Activity, and Profile layout with a ledger drawer (D-023). Not built yet: hosting the API outside local Docker. The locked decisions (D-001 to D-025) live in `docs/decisions.md` and the full product spec lives in `docs/spec.md`.

Android only, on Expo (SDK 58) with the Express 5 and SQLite server in `server/` (D-012). Currency is INR only (D-015).

## Run locally

Copy `.env.example` to `.env` and fill in your own Clerk dev keys. Start the API with `docker compose up -d --build`; it serves on port 3001 and stores data in the `kaesu-data` volume. Then run `npm install` and `npm start` and open the app on an emulator or a real phone. `EXPO_PUBLIC_API_URL` defaults to `http://10.0.2.2:3001` (Android emulator); on a real phone set it to your PC LAN IP on port 3001, for example `http://192.168.x.x:3001`. Build and install on Android with `npm run android`.
