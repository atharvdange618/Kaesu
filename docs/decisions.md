# Kaesu decisions

> Last updated: 2026-12-22. Product and architecture decisions, with the rationale for each.

Format follows Tabi's `docs/decisions.md`. See the [product spec](spec.md) for current behavior.

## D-001: One shared ledger per home, filtered views instead of pair ledgers

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Groups run 2 to 6 or more people, and anyone can owe anyone for specific things. Separate ledgers per pair were considered for cleaner history.
**Decision.** One ledger per home or friend group. Every expense names its participants. Per-person history comes from filtering the feed, not from separate data.
**Rejected.** Pair ledgers. A bill shared by three or more people has no single pair ledger to live in, so it gets duplicated or dropped, and settling across six pair ledgers never consolidates.
**Consequences.** The Tabi core applies unchanged: participant snapshots, net positions, simplified transfers. A per-person feed filter is required UI.

## D-002: Payer picks who shares; no personal logging in v1

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Roommate spending mixes shared costs, paying fully for the other person, and subsets. Personal spending was considered and deferred.
**Decision.** The payer chooses participants at entry time. Shared, paid-for-other, and subset cases are the same record with different participant lists. Personal spending is out of v1 scope.
**Rejected.** Logging personal spending now. It adds entry friction to the most important flow for no v1 benefit.
**Consequences.** The expense entry flow is the core screen. Personal logs can join later as a participant list of one.

## D-003: Equal splits only in v1

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Unequal cases exist (bigger bedroom, higher rent share).
**Decision.** Equal splits among participants, in integer paise, as in Tabi.
**Rejected.** Weighted shares now. The paise core extends to weights later without changing the model.
**Consequences.** Leftover paise go to the earliest participants, matching Tabi.

## D-004: Recurring templates, fixed auto-log and variable remind

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Rent, internet, and the maid repeat monthly; electricity repeats with a new amount. Repetition is half the manual pain.
**Decision.** Templates with two modes: fixed amounts auto-log on their date with preset payer and participants; variable amounts remind the usual payer to enter the amount.
**Rejected.** Reminders only. Fixed bills need no human step at all.
**Consequences.** Template editing rules were settled later in D-017.

## D-005: Settlements carry paid date, note, and optional UTR

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** A payment recorded today may have happened last week (backfill), and context matters ("part payment for March rent").
**Decision.** A settlement records amount paid, the actual paid date, an optional note, and an optional UTR reference. Recording time is separate.
**Rejected.** Recording settlements with only the log date.
**Consequences.** The confirm sheet after a UPI payment is where these fields get filled.

## D-006: Full edit rights for all members, backed by an append-only activity log

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Anyone may need to log a payment the other person made, fix a typo, or remove a mistake. That freedom needs accountability between friends.
**Decision.** Every member can add, edit, and delete any entry. The ledger keeps an append-only feed: edits log old to new, deletes log a full snapshot of the removed entry. Notifications go to the people an entry touches, not the whole group.
**Rejected.** Restricting edits to the creator or payer. Roommates log on each other's behalf too often for that to work.
**Consequences.** Deletes are soft in effect: gone from balances, present in history. The feed and the expense list are one chronological view.

## D-007: UPI settle through an Android intent, recorded on confirmation

**Date:** 2026-12-14 · **Status:** Superseded by D-029

**Context.** Paying back through a UPI app with amount and payee prefilled removes typing errors and friction. No consumer deep link can prove a payment completed.
**Decision.** Members save a UPI ID on their profile. Settle opens the preferred UPI app via `upi://pay` intent with amount, payee, and note prefilled. On return, a confirm sheet (amount editable, paid date, UTR optional, note optional) records the settlement. Nothing records without confirmation.
**Rejected.** Auto-recording on return from the UPI app. Opening an app is not evidence of payment. Also rejected: phone numbers as deep link payees, which resolve unreliably.
**Consequences.** Settlements are self-reported with an audit trail. The trust model matches D-006; the UPI flow lowers friction without claiming verification.

## D-008: Android only, Expo and EAS

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** There is no Mac in the picture, so iOS builds have no path. The user ships Android with Expo and EAS already (Shikai).
**Decision.** Android only. Expo, EAS cloud builds, FCM push notifications.
**Rejected.** iOS in v1. It would force the UPI app-choice fallback list and a Mac dependency for near-zero audience gain at launch.
**Consequences.** The Android intent chooser covers UPI app selection (D-007) with no extra UI.

## D-009: Name Kaesu, Soda Fizz palette

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The app needs a name and a visual direction before any screen is designed. The user asked for pastel colors and strong UX.
**Decision.** Name: Kaesu. Palette: Soda Fizz. Background `#F3F6FF`, surface `#E3EAFF`, accent `#5B6ED6`, lilac `#CDB4E8`, pink `#F5A9BC`, ink `#232946`. Debt states use deep teal (owed to you) and deep coral (you owe) on the pale surfaces for contrast.
**Rejected.** Matcha Milk, Sorbet, and Butter and Ink palettes, and the names Warikan and Wari. Kaesu (to pay back) plus Soda Fizz won on taste.
**Consequences.** Motion and copy follow the Emil Kowalski skill: cohesion across name, palette, motion, and copy; no animation delay on daily actions; delight reserved for rare settle-up moments.

## D-010: Simplified net transfers, with per-expense traceability in the feed

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Tabi shows simplified net transfers, which can route a payment to someone who never fronted that expense. For friends, each expense's own split must stay readable.
**Decision.** Balances show simplified net transfers (at most n - 1 per ledger). Every expense in the feed shows its own participants and shares, so anyone can trace how a net figure arose.
**Rejected.** Pairwise-only debts as the headline view. They multiply transactions and hide canceling chains.
**Consequences.** The "who owes whom" figure and the feed must both exist; neither alone is enough.

## D-011: Happened date separate from recorded date

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** A March electricity bill logged in April would land in April's numbers if only the log date existed. Settlements already needed this split (D-005).
**Decision.** Expenses carry a "when it happened" date the logger can backfill, plus a recorded-at timestamp used by the activity log.
**Rejected.** Log date only.
**Consequences.** Monthly views and recurring templates key off the happened date.

## D-012: Server API with SQLite on a single process

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** Roommates on separate phones need shared sync, targeted push notifications, and a cron job that auto-logs fixed recurring bills. The spec left the backend and database open. Load stays tiny for the foreseeable future: a ledger is 2 to 6+ people logging a few dozen expenses a month, so even a thousand ledgers is under one write per second on average.
**Decision.** Server-backed from the start: an Express 5 API (the Tabi server pattern) over SQLite through Drizzle, one server process owning the database file. WAL mode on, foreign_keys pragma on, busy timeout set. Schema changes only through Drizzle migrations. Backups are a daily file copy taken after a WAL checkpoint.
**Rejected.** Postgres for v1: sound engineering with no payoff at this scale, and it means running, backing up, and upgrading a second service on the same small VPS. Local-only storage: separate phones and server-side cron rule it out. Reusing Tabi's Mongo models: the ledger logic ports as plain arithmetic either way, and relational constraints (unique membership, unique template plus due date, positive amounts) fit the data better.
**Consequences.** Hosting is deferred to the backend slice; a single VPS is the expected home. Revisit triggers: needing multiple API instances, or write volume orders of magnitude higher. The Drizzle schema carries over to Postgres if either trigger fires.

## D-013: Clerk auth with Google and email code, no phone OTP

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The spec left the auth provider open: Clerk reuse, or phone/Google sign-in only. Kaesu is Android-only, and every user already has a Google account on their phone.
**Decision.** Clerk, in a new app for Kaesu, with Google sign-in plus email code. No phone OTP in v1 and no passwords. The client uses `@clerk/expo`; the server verifies Clerk tokens on every request and mirrors a user row on first sign-in.
**Rejected.** Phone OTP: per-message SMS cost for no gain over Google sign-in. Building auth on Kleis: it puts a security burden on a side project for no user-facing benefit.
**Consequences.** Sign-in method is settled before the backend slice. Token verification and server-side authz checks are part of the production floor from the first route.

## D-014: Invite links and flat membership

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The spec covered membership changes but never said how a member joins or whether roles exist.
**Decision.** Any active member can generate an invite link carrying an unguessable code. The invitee signs in first, then accepts, and becomes an active member from that moment. Participant snapshots on earlier expenses mean a new member owes nothing for the period before joining.
**Rejected.** An owner/admin role: D-006 already puts every member on equal footing for entries, and inventing a second permission tier for membership alone contradicts it. Open joining by ledger name or search: anyone could join a stranger's home ledger.
**Consequences.** The membership model has no role column in v1. The ledger creator is recorded as the member who created it and holds no extra rights.

## D-015: INR only

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The spec assumed INR for v1 and left multi-currency open. UPI settlement (D-007) only makes sense in INR.
**Decision.** Kaesu is an INR-only app. Amounts are stored in paise (D-019) and displayed in INR.
**Rejected.** Multi-currency ledgers in v1: exchange rates and mixed-currency balances are a product of their own, with no roommate use case behind them.
**Consequences.** No currency column on ledgers in v1. Revisit only if an investor or a concrete user need makes multi-currency worth building.

## D-016: Starter categories locked

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The spec proposed a starter category list as an open question. Tabi's categories (accommodation, food, transport, activities, shopping, misc) are trip-shaped and do not fit roommate life.
**Decision.** A fixed category enum for v1: rent, electricity, water, internet, groceries, eating out, household, maid, transport, other. Free text belongs in the expense note, not in a custom category.
**Rejected.** Free-form categories: they fragment monthly totals and break filtering. Reusing Tabi's list: a roommate's biggest bills have no name in it.
**Consequences.** Icons and colors per category wait for the UI slice. Adding a category later is a schema and enum change, not a data migration.

## D-017: Recurring template rules

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** D-004 set the two template modes but left the editing rules open, along with frequency and which day of the month a bill belongs to. In India rent is usually paid by the 5th, while a default of the 1st warns the payer ahead of it.
**Decision.** Monthly templates only in v1. The due day is user-set, 1 to 28, and the creation form defaults it to 1. Variable templates send their reminder to the template's payer on the due day; leaving the default at 1 gives the early warning. Fixed templates auto-log on the due day with the preset payer, participants, and amount, so a rent template should carry the actual payment date (typically the 5th) and the logged expense date stays honest under D-011. A unique constraint on template plus due date makes auto-logging idempotent against repeated cron runs. Editing an auto-logged expense edits that month's entry only and never changes the template. Any active member can create, edit, or pause a template.
**Rejected.** A remind-before field in v1: the due day itself controls reminder timing for variable templates, and a second timing field is unused complexity until fixed templates need a heads-up too. Weekly or custom frequencies: rent, water, internet, electricity, and the maid are monthly bills.
**Consequences.** Template fields: mode, due day, payer, participants, category, note, and amount in paise (null for variable templates). Pausing a template stops future occurrences and leaves past entries untouched.

## D-018: Leaving and removal keep the balance

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** The spec said a departing member keeps their balance flagged as former, but not who can remove a member or whether a balance blocks removal. The flat membership model in D-014 settles who.
**Decision.** Any active member can mark another member former, and a member can leave on their own. Removal is never blocked by a nonzero balance. A former member cannot pay or share in new expenses or templates, keeps their balance, stays named in the feed, and can still be a party to settlements until the balance reaches zero. A ledger with no active members becomes settlement-only.
**Rejected.** Admin-only removal: there is no admin role under D-014. Blocking removal until balances settle: people move out on their own schedule, and the balance survives the move either way.
**Consequences.** Membership carries an active/former status. Settlements accept former members on either side, matching Tabi's ledger membership rule.

## D-019: Integer paise in every amount field

**Date:** 2026-12-14 · **Status:** Accepted

**Context.** D-003 locked equal splits in integer paise, following Tabi. Tabi stores amounts as a rupee float and converts with `Math.round(amount * 100)` on every read, which works but invites float drift at the edges.
**Decision.** Every amount the API stores or sends is an integer count of paise (`amount_paise`), constrained positive in the schema. The entry UI takes rupees and converts to paise at the boundary. Participant order is preserved on each expense so leftover paise assignment stays deterministic.
**Rejected.** Storing rupee floats like Tabi: Kaesu starts greenfield, so the stricter representation costs nothing now and removes a class of rounding bugs from the money paths.
**Consequences.** Splits, settlements, and template amounts all share one unit. Display formatting to rupees happens only at the edge, with `Intl.NumberFormat` for INR.

## D-020: Push through Expo's service, no Gotify

**Date:** 2026-12-14 · **Status:** Accepted, notification-copy part superseded by D-025

**Context.** D-008 named FCM as the push path and left the transport open. Gotify (self-hosted server plus a separate Android app holding a WebSocket) was considered: its Android README states battery optimization must be disabled or the app is killed and notifications stop, and every roommate would need a second app, a Gotify account separate from Clerk, and per-manufacturer autostart permissions. Shikai's pattern was also considered: `expo-notifications` with on-device background polling every 15 minutes (WorkManager floor, drifts later) and immediate local notifications, which suits Shikai because it has no backend of its own.
**Decision.** Server push through Expo Notifications: the app registers an Expo push token per user and device with the server, the server sends through Expo's push service, and FCM delivers on Android. Notification bodies stay generic; ledger and expense IDs ride in the data payload so a tap routes to the right screen in Kaesu. Nothing records a notification as read or done on delivery; taps and feed state stay in the app.
**Rejected.** Gotify for end users: missed rent and bill reminders are the failure mode that matters, and they would hinge on each roommate exempting a second app from battery killing. On-device polling copied from Shikai: Kaesu's server knows about an expense the moment it is logged, so polling trades instant delivery for 15-minutes-plus drift and idle battery and network cost for no benefit.
**Consequences.** A push token table joins the schema. Gotify remains an option later for operator alerts to Atharv only (for example cron auto-log failures on his own phone), and is not product scope.

## D-021: Palette switches from Soda Fizz to Matcha Milk

**Date:** 2026-12-14 · **Status:** Accepted, supersedes the palette part of D-009 (the name Kaesu stands)

**Context.** D-009 locked the Soda Fizz palette on taste in chat, before any screen existed. The first home screen rendered in Soda Fizz read generic on device, and Atharv rejected the look after seeing it.
**Decision.** Palette: Matcha Milk. Background `#F3F7EE`, surface `#E7F0DD`, accent `#5B7F43`, butter highlight `#F6D186`, ink `#21301C`. The accent green does double duty in money screens: green already reads as "you are owed", so the palette carries meaning and not just color. Debt-state text uses deepened shades for contrast at small sizes: a deep matcha green for money owed to you and a deep warm coral for money you owe. Cards stay white on the pale surfaces.
**Rejected.** Soda Fizz (D-009): the most playful of the four candidate palettes and the easiest to look generic, which is how the first screen read. Sorbet and Butter and Ink remain recorded candidates in the spec discussion if Matcha Milk fails on device too.
**Consequences.** Theme tokens live in `src/constants/theme.ts`. Safe area and keyboard avoidance sit at the root layout (`SafeAreaView` plus `KeyboardAvoidingView` inside `SafeAreaProvider`), so every screen inherits them and form screens do not re-add them per screen.

## D-022: Exact per-person shares stored on every expense

**Date:** 2026-12-15 · **Status:** Accepted, supersedes D-003

**Context.** Real shared bills are often unequal: Kamlesh paid a ₹100 bill split ₹25 / ₹35 / ₹40 across three roommates, payer included. Equal-only splits forced wrong balances or three fake single-participant expenses. The shared paise core carries exact shares without changing netting, simplified transfers, or settlement math.
**Decision.** Expenses store a share in paise per participant. The entry form offers Equal (default; the server computes shares with the leftover-paise rule and stores them) and Exact amounts (per-person paise typed at entry). Shares must be positive safe integers, cover exactly the selected participants, and add up to the expense total. The server validates all three, and a database check keeps stored shares positive. The column is required, so every stored expense carries shares a reader can trust with no fallback path.
**Rejected.** Percentage and weighted-share presets for now: exact amounts produce any of those results at entry, and presets add a rounding-owner choice. Multiple payers per expense and negative refund expenses also stay out; each needs its own model change.
**Consequences.** Invariants stay pinned by tests at every member count: shares sum to the total, net positions sum to zero, simplified transfers never exceed n - 1. Recurring templates, when built, must store the split mode and shares, since a monthly unequal bill is the main template case. Expense edits later change stored shares directly instead of recomputing from the participant list.

## D-023: Screen structure is Home, aggregate Activity, and Profile, with a ledger drawer

**Date:** 2026-12-15 · **Status:** Accepted. HTML renders live in `designs/index.html` section F.

**Context.** The single-screen home worked but read basic on device: header actions stacked as a link column, the settled-up summary repeated the transfers card, and every expense was a padded card. The first hybrid split put balances on their own tab (section E), which repeated settle actions and balance state on Home and Balances. Atharv proposed one job per surface instead: a profile screen, one activity screen across every joined ledger, and ledger switching without a permanent Switch button.
**Decision.** Three tabs. Home shows the current ledger only in the Ledger layout: one hero balance line merging summary and transfers, settle rows, dated recent rows, and Add expense pinned at the bottom. Balances content lives on Home; there is no Balances tab. Ledger switching lives in a drawer opened from the Home header: tap a ledger row to switch (stored selection unchanged), current ledger marked, create-ledger form at the drawer bottom, and Invite for the current ledger as a drawer row. Activity aggregates expenses from every joined ledger into one dated timeline grouped by day, each row tagged with its ledger, using client fan-out over the existing per-ledger endpoints. Profile owns identity and settings: name editable via Clerk, email read-only from Clerk, UPI ID editable via the existing endpoint as its canonical home (the settle form keeps its contextual quick path), ledgers joined, and Sign out.
**Rejected.** Section E's dedicated Balances tab (duplicates Home hero and settle rows). A permanent Switch button and picker card on Home (header cost for an occasional action). The expo-router drawer package (a new dependency for one surface when Reanimated and gesture-handler are already installed; hand-build the slide-over with backdrop dismiss, hamburger to open, edge swipe only if missed). A server aggregate-activity endpoint for now (client fan-out is fine at current ledger counts; revisit if it measurably slows).
**Consequences.** The home data load moves into a shared loader in the root layout so all three tabs read one fetch instead of loading per tab, and expense row components are shared between Home recent rows and Activity rows. Sign out and Invite leave the Home header (Profile and drawer respectively). Build order: tabs shell plus Home restyle plus drawer, then aggregate Activity, then Profile. Expense and settle forms keep their current styling until carried over screen by screen.

## D-024: Invites live on their own screen, codes stored with 7-day expiry and revoke

**Date:** 2026-12-16 · **Status:** Accepted

**Context.** Creating an invite from the drawer dropped the link onto the Home screen as a card, which crowded Home and vanished on reload. Every create also minted a fresh link because past links could not be shown again: only their hashes were stored, codes never expired, and the revokedAt column had no endpoint.
**Decision.** Invites get their own screen (`/invites?ledgerId=...`), reached from the drawer Invite row. The screen lists the ledger's live invites (creator, created date, expiry) with Share and Revoke actions, plus a Create button that adds a new invite to the same list. Codes are stored server-side so listed links can be reused; the list and revoke endpoints require an active member, matching create (any active member can already mint links under D-014). Invites expire 7 days after creation. Accepting an expired or revoked code answers the same 404 as an unknown code. Revoke sets revokedAt and removes the invite from the list. Migration 0002 deletes prior hash-only invites, since a hash cannot become a code.
**Rejected.** Keeping the Home card (wrong surface for a join link and easy to lose). Hash-only storage with a metadata-only list (a list without links cannot be reused, which was the point). No-expiry stored codes (a leaked database would expose live links indefinitely).
**Consequences.** A leaked database exposes links only until expiry or revoke, and joining still needs a Clerk sign-in. Revoke is confirmed through the shared ConfirmDialog, the first consumer of that component.

## D-025: Push notifications carry specific details

**Date:** 2026-12-17 · **Status:** Accepted, supersedes the generic-body rule of D-020

**Context.** D-020 kept notification bodies generic to protect lock-screen privacy, but a generic body tells the reader nothing about why the phone pinged. Specific copy (who did what, how much, where) gives the reader a reason to open the app right away.
**Decision.** Push titles and bodies carry the actor, action, amount, category, note when present, and ledger name. Expense adds read like "Atharv added Rent" with "₹1,200 in Flat 402 · December rent"; edits include old and new amounts when the amount changed; deletes name the actor and category; settlements read "Meera paid Atharv"; fixed recurring bills read "Rent bill logged"; variable reminders name the bill and ledger. Ledger and entry IDs still ride only in the data payload, never in the visible text, and a tap still opens the ledger Home.
**Rejected.** Generic bodies from D-020: safe on a lock screen, but they do not help the reader decide to open the app.
**Consequences.** Notification text now exposes names, amounts, notes, and ledger names on the lock screen. Notification read state, taps, and feed state still stay in the app.

## D-026: The official website lives at kaesu.atharvdange.com

**Date:** 2026-12-18 · **Status:** Accepted

**Context.** The public site in `site/` is deployed on Vercel, and the app, README and package metadata had no single canonical address to point people at. A preview deployment URL changes with project settings and reads as a draft.
**Decision.** `https://kaesu.atharvdange.com` is the official website. Every surface that links to Kaesu's website uses it: the README, `package.json`'s `homepage`, the app's Profile About card and the sign-in footer (via `src/constants/links.ts`), and the site's canonical, Open Graph and Twitter card tags with `site/assets/og-image.webp` as the preview image.
**Rejected.** The `vercel.app` deployment URL as the public link; it is an implementation detail, not the product address.
**Consequences.** The domain lives in one app constant and one site canonical tag per page. Changing the domain means updating both, plus the package metadata and README.

## D-027: Source-available license, not open source

**Date:** 2026-12-19 · **Status:** Accepted

**Context.** The repo is public so readers can verify how Kaesu handles money data, but distribution stays in Atharv's hands: the app ships only through the GitHub Releases page and Google Play. Viewability without forking or resale needs stated terms.
**Decision.** The repo carries a custom one-page `LICENSE`, the Kaesu Source Available License: read the source for any purpose, build a copy for personal noncommercial use, and nothing beyond that. No redistribution of source or APK, no published fork, no commercial use, no use of the name or logo, with the copyright line kept on every copy. Third-party npm packages keep their own licenses. Patches submitted to the repo carry these same terms. The README calls the repo source available, never open source.
**Rejected.** PolyForm Noncommercial, the closest standard license: it still lets anyone redistribute a copy and publish a modified fork as long as no money changes hands. MIT and the other OSI licenses allow the exact forking and resale we want to stop, and every OSI approved license must allow redistribution and derivatives, so none of them fits. No license file at all, which leaves no stated terms to point at in a takedown.
**Consequences.** GitHub shows the license as "Other" instead of a recognized badge, and the full wording lives in `LICENSE`. The repo can never be described as open source with accuracy. A re-hosted APK leaves GitHub through its DMCA form, and this license is the standing behind that claim.

## D-028: A settlement can pay down a specific expense share

**Date:** 2026-12-22 (`617f10a`) · **Status:** Accepted

**Context.** Members wanted to pay bills separately and see who had paid on a shared bill.
**Decision.** A settlement may link to an expense in the same ledger. The payment goes from a participant to the bill payer. The server allows partial payments and caps their total at the share amount. Home continues to show ledger-wide net transfers involving the signed-in member.
**Rejected.** Showing only a settled badge on net transfers. A net transfer can cover several bills.
**Consequences.** Linked and ledger-wide payments both count in balances. Only linked payments update a bill's share progress. Migration `0008_settlement_expense_link` adds the optional expense reference to settlements. Existing settlements keep their ledger-wide meaning.

## D-029: Members pay outside Kaesu

**Date:** 2026-12-22 (`617f10a`) · **Status:** Accepted, supersedes D-007

**Context.** A user reported that their UPI app declined a payment opened from Kaesu.
**Decision.** Remove the payment launch step. Members use their preferred payment method and record the amount, date, optional UTR, and note in Kaesu.
**Rejected.** Adding a phone-number payment link. It would still depend on the payment app accepting the launch.
**Consequences.** Settlements remain self-reported. Saved UPI IDs remain available to older builds.

## D-030: Only the creator can permanently delete a ledger

**Date:** 2026-12-22 (`617f10a`) · **Status:** Accepted

**Context.** Members wanted to remove ledgers they created by mistake or for testing.
**Decision.** The server checks the creator before deleting the ledger. The app asks for confirmation and explains what will disappear for all members.
**Rejected.** Letting any member delete a shared ledger.
**Consequences.** Deleting a ledger removes its entries and shared history. Members can still leave a ledger and retain their existing balance.
