# Kaesu

Shared expense ledgers for roommates and friends. One person pays a bill, the app splits it among whoever shared it, and the ledger always answers one question without manual math: who owes whom, and how much.

Kaesu is the roommate version of the split core built in Tabi (integer paise splits, per-expense participant snapshots, settlements folded into net positions, simplified transfers). Status: spec stage. Nothing is built yet. The locked decisions (D-001 to D-020) live in `docs/decisions.md` and the full product spec lives in `docs/spec.md`. Read both before writing code.

Android only. Expo and EAS are the planned stack, matching Shikai. Currency is INR only (D-015).
