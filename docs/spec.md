# Kaesu product spec

**Date:** 2026-12-21 · **Status:** [v1.0.0 released for Android](https://github.com/atharvdange618/Kaesu/releases/tag/v1.0.0). The API runs at https://kaesu-api.atharvdange.com and the official website is https://kaesu.atharvdange.com. Decisions with rationale live in `docs/decisions.md` (D-001 to D-026). This spec states what the product does.

## Idea

Long-term roommates and friends pay bills for each other constantly: one person fronts a shared utility bill, groceries land on whoever is at the store, someone covers another person's payment and gets paid back days later. Splitting it all up by hand at month end is tedious and error-prone. Kaesu logs every shared payment as it happens and keeps one running ledger per home or friend group, so the answer to "who owes whom, and how much" is always current and nobody does the math.

The ledger core comes from Tabi's budget service: integer paise arithmetic, a participant snapshot per expense, settlements folded into per-user net positions, and output simplified to at most n - 1 net transfers. That core is proven. Everything around it (recurring bills, UPI settlement, activity log) is new.

## Who it is for

Groups of friends and housemates, 2 people up to 6 or more. The design must not assume a pair. Membership changes over time: someone moves in, someone moves out. A member who leaves keeps their balance in the ledger, flagged as former. A member who joins owes nothing for expenses logged before they joined, because every expense snapshots its participants when it is created.

## The ledger

One ledger per home or friend group. Not one ledger per pair of people: a shared bill spanning three or more members has no pair ledger to live in. Clean per-relationship history comes from filtering the feed by person, not from splitting the data.

Active members can share an invitation containing the ledger name and an HTTPS link at `https://kaesu.atharvdange.com/join/<code>`. Android App Links open the join screen with the code ready to accept. If the app is not installed, the website offers a download and displays the code. Invitations expire after seven days or when revoked. Accepting an invite requires sign-in and confirmation.

Each expense records: who paid, the amount, who shares it (chosen by the payer at entry time; this choice is the most important step in the flow), category, the date it happened, a note, and who logged it and when. Three shapes cover the roommate cases with the same record:

- Shared cost: participants are everyone who shared it, payer included. Electricity split by room.
- Paid for the other: participants are only the other person. You paid my phone bill in full.
- Paid for a subset: participants are whoever shared it, payer optional. Dinner for three out of four roommates.

Personal spending is not logged in v1. It stays in scope for the future.

Splits are equal by default or exact per person (D-022). Shares are stored per participant in paise and must add up to the expense total. Percentage presets, multiple payers on one expense, and negative refund expenses stay out; each needs its own model change.

Every entry carries a "when it happened" date separate from when it was logged, so backfilled bills land in the right month. The recorded-at timestamp is kept for the activity log.

## Balances and settlements

The ledger shows one net figure per pair of people where money is owed, derived from each person's net position. Settling up means recording a payment between two members: amount actually paid, the date it was paid (which can differ from the date it is recorded), an optional UTR reference, and an optional note. Overpayments flip the direction of the net, same as Tabi.

Each member can save a UPI ID on their profile. The settle action opens the payer's preferred UPI app through an Android intent with the amount, payee UPI ID, and a note prefilled. When the user returns, a confirm sheet records the settlement: amount paid (prefilled, editable), paid date, UTR optional, note optional. Nothing is recorded unless the user confirms. The app cannot verify that a UPI payment happened, so settlements are self-reported with an audit trail (who recorded what, when, via UPI, UTR if given). Android only, so the intent chooser handles app selection and iOS fallbacks do not exist.

## Recurring bills

Rent, internet, the maid, and similar bills repeat monthly. Templates support two modes:

- Fixed amount (rent): the expense auto-logs on its date with the preset payer and participants.
- Variable amount (electricity): a reminder goes to the usual payer to enter the amount, then it logs normally.

## Activity log and notifications

Active members can add, edit, and delete expenses and settlements. Former members can record, edit, or delete settlements they are part of. The ledger keeps an append-only activity feed interleaved with expenses and settlements: who added, edited, or deleted what, and when. Edits record old value to new value. Deletes record a full snapshot of the removed entry, and the entry is removed from balances.

Notifications target the people an entry touches: participants and the payer hear about adds, edits, deletes, settlements, and recurring bills that involve them. Activity between other people stays in the feed without pinging the whole group. Each notification names the actor, action, amount, category, note when present, and ledger, so the tap opens with context (D-025).

## Brand and design direction

Name: **Kaesu**. Theme: **Matcha Milk** palette (D-021, superseding D-009). Background `#F3F7EE`, surface `#E7F0DD`, accent `#5B7F43`, butter highlight `#F6D186`, ink `#21301C`. Calm milky greens with near-black green ink for text and amounts. The green accent does double duty in money screens: green already reads as "you are owed", so debt amounts use deepened shades of that green (owed to you) and a warm coral (you owe) for small-text contrast on the pale surfaces.

Screen structure (D-023): three tabs, Home, Activity, and Profile. Home shows the current ledger only, with ledger switching in a drawer opened from the header and no Switch button. Activity aggregates expenses from every joined ledger into one dated timeline with each row tagged by its ledger. Profile holds name, email, UPI ID, and sign out. HTML renders for the structure live in `designs/index.html` section F.

Design principles, from the Emil Kowalski skill (emil-design-eng): cohesion across name, palette, motion, and copy; unseen details compound; restraint on daily actions. Adding an expense happens hundreds of times, so it gets no animation delay and instant press feedback. Delight is reserved for rare moments, like settling up to zero. Custom ease-out curves, UI motion under 300ms, springs for interruptible gestures, reduced-motion support. The expense entry flow (amount, who paid, who shares, category, date, note, recurring) is the screen that carries the product and gets the most design attention.

## Platform

Android 7.0 and newer. GitHub Releases distributes locally signed APKs for ARM64, x86_64, and universal installs. EAS builds a separate app bundle for the planned Google Play release. Auth is Clerk with Google sign-in plus email code (D-013). Push goes through Expo Notifications server push, delivered by FCM on Android (D-020). The backend is an Express 5 API over SQLite, decided in D-012.

## V1 scope

In: group ledgers with flexible membership; expense logging with payer-chosen participants; equal or exact paise splits; net balances with simplified transfers; settlements with paid date, note, and optional UTR; UPI intent settle flow with confirm sheet; recurring templates (fixed and variable); append-only activity feed; targeted notifications; former-member balances.

Out: personal spending logs; percentage split presets; multiple payers per expense; negative refund expenses; iOS; payment processing or verification; multi-currency (INR assumed).

## Resolved questions

All five open questions from the first draft were settled on 2026-12-14, along with backend, invite, money-storage, and push decisions the draft had not raised. The rulings with rationale live in `docs/decisions.md`:

- Backend and database: Express 5 API over SQLite on a single process (D-012). Hosted on the VPS at https://kaesu-api.atharvdange.com, with the public website at https://kaesu.atharvdange.com.
- Auth: Clerk, Google plus email code, no phone OTP (D-013).
- Invites and membership: invite links, flat membership with no admin role (D-014).
- Currency: INR only (D-015).
- Categories: rent, electricity, water, internet, groceries, eating out, household, maid, transport, other (D-016).
- Recurring templates: monthly, due day 1 to 28 defaulting to 1, editable by any active member; editing an auto-logged entry never changes the template (D-017).
- Member removal: any active member can mark a member former, balances carry over, settlements continue (D-018).
- Money storage: integer paise in every amount field (D-019).
- Push notifications: Expo server push delivered via FCM, Gotify rejected for end users (D-020).
