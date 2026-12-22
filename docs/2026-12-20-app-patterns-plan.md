# App patterns fixes plan

> The UPI intent work below describes the December 20 plan. [D-029](decisions.md#d-029-members-pay-outside-kaesu) records the later decision to remove payment links.

Date: 2026-12-20
Skill: `app-patterns` (audit in chat, Atharv picked "Fix all fails")
Status: saved before any code edit, so a fresh session can resume from this file alone.

## How to use this file

Update the Status section as each step lands. Check boxes only when the verify step passes.
Commit only when Atharv asks. When committing, one slice per commit, following the repo
commitlint scopes (`feat(api)`, `feat(server)`, `feat(expenses)`, `feat(home)`, `fix(ui)`).

## Context

- Expo SDK 58 Android app in `src/` (Clerk email code + Google SSO via `@clerk/expo`).
- Data layer: custom `LedgerDataProvider` context (`src/lib/ledger-data.tsx`) plus per-screen
  `useEffect` fetch through the typed client in `src/lib/api.ts` (15s `AbortController`
  timeout, runtime shape checks). No TanStack Query, no SWR.
- UI libs installed: `expo-image`, `react-native-gesture-handler`, `react-native-reanimated`,
  `react-native-safe-area-context`. No `cmdk`, no bottom sheet library, no toast library.
- Server: Express 5 + Drizzle SQLite in `server/`. Migrations under
  `server/src/db/migrations/`, latest is `0005_push_tokens`.
- Static site in `site/` (3 pages). Out of scope except where noted.
- No new packages in this plan. Cache and drafts are hand-rolled on installed pieces
  (`expo-secure-store` is already used for the selected ledger id and the push token).
- Excluded on purpose (needs-a-decision rows, not fails): continuous corners
  (`borderCurve` is iOS only, this app is Android), view transitions, speculation-rule
  prefetch for the site. Revisit only if Atharv asks.

## Audit result (what failed)

| Pattern            | Status      | Key evidence                                                                                                                                                                                                  |
| ------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optimistic updates | fail        | `src/app/recurring/index.tsx:282` pause awaits then reloads; `src/app/members/index.tsx:118` mark-former awaits                                                                                               |
| Server cache       | fail        | `src/lib/ledger-data.tsx:102` refetches all ledgers each load; per-screen duplicate fetches; no staleTime; Activity/Profile never refetch on focus                                                            |
| Loading shape      | fail        | `src/components/LoadingScreen.tsx:15` one illustrated splash for every load, shown instantly                                                                                                                  |
| Autosave / drafts  | fail        | `src/app/expenses/new.tsx:120`, `src/app/recurring/index.tsx:122` hold drafts in memory only                                                                                                                  |
| Double submit      | fail        | Buttons disable (pass). No `Idempotency-Key` anywhere; 15s timeout at `src/lib/api.ts:590` can double-record on retry                                                                                         |
| Undo over confirm  | fail        | Delete confirms at `src/app/expenses/new.tsx:762`. Server soft deletes (`deletedAt`, `server/src/routes/expenses.ts:355`) but no restore route exists                                                         |
| Error boundaries   | fail        | No `ErrorBoundary` export anywhere; root is `src/app/_layout.tsx:20`                                                                                                                                          |
| Validation timing  | fail        | Submit-only checks, single bottom error (`src/app/expenses/new.tsx:267`, `:724`). Profile fields pass (error next to field)                                                                                   |
| Failed requests    | fail        | Single attempt in `src/lib/api.ts:583`, no retry. Stale-data banner on refresh failure passes (`src/lib/ledger-data.tsx:223`)                                                                                 |
| Safe areas         | fail, minor | Root `SafeAreaView` omits bottom (`src/app/_layout.tsx:24`); tab bar takes inset (`src/app/(tabs)/_layout.tsx:20`); stack form screens can hug the gesture area. Site passes (`viewport-fit=cover` + `env()`) |
| Predictive back    | fail        | `app.json:23` sets `predictiveBackGestureEnabled: false`. Home drawer has no BackHandler (`src/app/(tabs)/index.tsx:476`)                                                                                     |
| Swipe sheets       | fail        | Custom drawer at `src/app/(tabs)/index.tsx:935` closes on backdrop tap only, no swipe                                                                                                                         |

Passes kept as-is: OTP autofill (`sign-in.tsx:353`, `sms-otp` + `oneTimeCode`, one input),
persistent tabs, error/empty branches on every screen, double-submit button disabling.

Judged not applicable: debounce and throttle (no search input, no scroll handlers),
command palette, keyboard shortcuts, bulk actions, filters in URL, one data table,
tier indicators, safe triangle, image placeholders (only bundled local images).

## Fixes, in order

### 1. Server: idempotency store + restore route

- [ ] Add `idempotencyKeys` table to `server/src/db/schema.ts`:
      `userId` (FK users, cascade), `key`, `method`, `path`, `status`, `responseJson`,
      `createdAt`; primary key `(userId, key)`.
- [ ] Generate migration with `npm run db:generate` in `server/` (expect `0006_...`).
      Server tests run real migrations from `server/src/db/migrations/`, so they cover it.
- [x] Wrap supported create and restore routes in `idempotentRoute(db, mutate)` after authentication.
      The mutation and replay record commit in one SQLite transaction. Identical method, path and
      request body hash replay the stored response. A changed request or legacy record without a
      hash returns 409. Migration `0007_idempotency_request_hash` preserves existing records.
      Dispatch expense and settlement push notifications only after the transaction commits.
- [ ] Restore route in `server/src/routes/expenses.ts` next to the DELETE at line 345:
      `POST /:ledgerId/expenses/:expenseId/restore`. `requireActiveMember`; load the row
      including deleted ones (existing `loadExpenseSnapshot` at line 113 filters
      `isNull(expenses.deletedAt)`, do not reuse it as-is for the lookup). If the row is not
      deleted, return `{ id }` unchanged (idempotent). Otherwise clear `deletedAt`, set
      `updatedAt`, insert an activity row with action `created` and the restored snapshot
      in one transaction. Skip the push notification; a restore is an undo, not new activity.
- [ ] Tests in `server/tests/api.test.ts` (extend the local `request` helper with an
      optional headers param):
  - same key + same body twice on `POST /ledgers/:id/expenses` returns the same id and
    leaves exactly one expense;
  - same key on a different path returns 409;
  - delete then restore makes the expense list and balances include it again;
  - restore on a live expense returns 200 `{ id }` with no duplicate activity row for `created`.
- Verify: `npm run test` and `npm run typecheck` in `server/`.

### 2. Client API: retry, idempotency keys, restore (`src/lib/api.ts`)

- [ ] `request()` gets a retry loop: up to 3 attempts only when the method is GET or an
      idempotency key is present. Retry on fetch throw (network/timeout) and on status 500+.
      Backoff from a new optional dep `retryDelaysMs` (default `[400, 1200]`).
      Malformed-body and 4xx errors never retry. Each attempt builds a fresh
      `AbortController` and re-reads the token. Keep the existing error messages verbatim.
- [ ] Thread an optional `idempotencyKey` through `request(path, init, opts)` and add a
      trailing optional param to: `createLedger`, `createInvite` (skip, see note),
      `acceptInvite`, `createExpense`, `createSettlement`, `createTemplate`.
      When present, send header `Idempotency-Key`. Internal retries reuse the same key.
- [ ] Add `restoreExpense(ledgerId, expenseId)` to `KaesuApi` and the client
      (POST `.../expenses/:expenseId/restore`, returns `{ id }`).
- [ ] Export `newIdempotencyKey()`: `globalThis.crypto.randomUUID()` with a
      `Date.now()` + `Math.random()` fallback. No `any`, narrow the type.
- [ ] Tests in `src/lib/__tests__/api.test.ts`:
  - GET that fails 500 once then succeeds returns data, fetch called twice;
  - POST without a key does not retry on 500 (fetch called once);
  - `createExpense` with a key sends the `Idempotency-Key` header and reuses it on retry;
  - `restoreExpense` hits the restore URL with POST.
  - The existing timeout test (line 167) may need `retryDelaysMs: []` so it stays fast.
- Note: `createInvite` is left without a key. A duplicate invite is harmless and listed
  for reuse in the UI; money and membership writes get keys.
- Verify: `npm run test` and `npm run typecheck` at repo root.

### 3. Cache behaviour (`src/lib/ledger-data.tsx` + tab screens)

- [ ] Add `lastLoadedAt` ref, set on every successful `ready`/`no-ledger` state.
      `refresh()` becomes stale-aware: no-op when the last load is under 30s old and state
      is `ready` or `no-ledger`. Add `forceRefresh()` to the context (bumps attempt, sets
      `refreshing`) and use it for pull-to-refresh (`RefreshControl onRefresh`) and the
      error banner buttons. `retry()` stays forceful as today.
      Careful: existing callers pass event objects (`onPress={data.refresh}`), so `refresh`
      takes no params.
- [ ] `src/app/(tabs)/activity.tsx` and `src/app/(tabs)/profile.tsx`: add
      `useFocusEffect` calling `refresh()` (skip-first is unnecessary, staleTime covers it).
- [ ] Seed screens from provider data when the ledger matches the selected one, so a
      warm provider means no blocking fetch:
  - `src/app/members/index.tsx`: use `data.state.data.members` when ready and
    `data.state.data.ledger.id === ledgerId`; skip the `getLedger` fetch.
  - `src/app/recurring/index.tsx`: seed `templates` from `data.state.data.templates`
    under the same guard (members already come from the provider at line 128).
  - `src/app/expenses/new.tsx`: seed members from the provider under the same guard,
    and find the edited expense in provider `allExpenses` when present. Fall back to
    the current fetch when the provider has no match. If the provider is ready and the
    expense is absent from `allExpenses`, show the existing not-found error.
  - `src/app/settlements/new.tsx`: fetch payment recipient details from the server on entry.
    Recheck immediately before opening the UPI app and require review if the destination changed.
    Keep the fetch paths as fallback. Do not persist balances to disk; balances cost
    money when stale, so they always come from the network load.
- Verify: typecheck + lint at root. Device check in step 6 covers the flows.

### 4. Loading shape (`src/components/LoadingScreen.tsx`)

- [ ] Delay first paint by 300ms: render a plain background `View` (flex 1, app
      background) until a timer fires, then render content. Fast loads never flash.
- [ ] New optional prop `variant?: 'default' | 'skeleton'`. Skeleton renders the brand
      row plus neutral blocks (hero block, three card blocks) in `colors.surface`/`border`
      instead of the illustration. Keep the default illustration for auth screens.
- [ ] Pass `variant="skeleton"` at: Home (`(tabs)/index.tsx:125`), Activity
      (`activity.tsx:75`), expense form (`expenses/new.tsx:391`), settlement form
      (`settlements/new.tsx:280`), members (`members/index.tsx:166`), recurring
      (`recurring/index.tsx:356`), invites (`invites/index.tsx:184`).
- Verify: device check, watch for flash on fast loads and for the skeleton shape.

### 5. Shell: error boundary, predictive back, drawer gesture, bottom insets

- [ ] `src/app/_layout.tsx`: add named export `ErrorBoundary({ error, retry })`
      (Expo Router convention). Shows brand, `error.message`, and a "Try again" button
      that calls `retry`. Needs `Pressable`/`Text`/`View` imports and small styles.
- [ ] `app.json:23`: set `predictiveBackGestureEnabled: true`. Takes effect on the
      next native build; note it in the handoff, do not rebuild as part of this plan
      unless a device check needs it.
- [ ] Home drawer (`src/app/(tabs)/index.tsx`):
  - `BackHandler`: while `drawerOpen`, hardware back closes the drawer and returns
    `true`. Register with `useEffect` near the other hooks at the top of `HomeScreen`
    (before the early returns).
  - Swipe: `PanResponder` on the drawer panel (line 484). Claim the gesture only when
    `dx < -12` and horizontal dominates. Track an `Animated.Value` capped at 0,
    translate the panel. On release, close when `dx < -90` or velocity `vx < -0.8`,
    else spring back to 0. Reset the value to 0 whenever the drawer opens.
  - Add a visible "Close" text button in the drawer user row (after the grow view at
    line 487), `accessibilityLabel="Close ledger drawer"`.
- [ ] Bottom insets on the two form screens: `src/app/expenses/new.tsx` and
      `src/app/settlements/new.tsx`. `useSafeAreaInsets()`, then
      `contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}`.
- Verify: typecheck + lint. Device check covers drawer back + swipe.

### 6. Forms and toggles

Home and profile toggles stay server-confirmed (single-field edits, Clerk-backed name).
Only the two list toggles and the money forms change.

- [ ] Optimistic pause/resume: `src/app/recurring/index.tsx:282`. Flip `paused` in local
      state first, then call the API. On success call `data.forceRefresh()` (no local
      reload). On failure revert only that bill and set `actionError`. Track pending toggles
      per bill so a second tap cannot race the first. Save (create/edit) keeps the reload path.
- [ ] Optimistic mark-former: `src/app/members/index.tsx:118`. On confirm: flip the
      member to `former` locally and close the dialog first, then call the API. On
      failure revert and set `actionError`. On success call `data.forceRefresh()`.
      The dialog `confirmBusy` prop becomes unused on this path; leave the prop wired.
- [ ] Expense delete becomes undo, `src/app/expenses/new.tsx`:
  - Remove the `ConfirmDialog` usage (lines 762-773) and `confirmDeleteOpen` state.
  - Delete button calls `handleDelete` directly (existing busy state stays).
  - On success set a new `deleted` state and render a deleted card in place of the
    form: text with `accessibilityRole="status"`, an Undo button (calls
    `restoreExpense`, then `goHome(router)`), and a "Back to your ledger" button.
  - A 10s timer hides the Undo button (card stays, back button stays).
  - On restore failure show `errorMessage` and keep Undo available.
- [ ] Drafts (expense new + settlement), same pattern both screens:
  - Key: expense `kaesu.draft.v2.<userId>.expense.<ledgerId>` (new expenses only, never edits);
    settlement `kaesu.draft.v2.<userId>.settlement.<ledgerId>.<fromId>.<toId>`.
    Unscoped drafts cannot be safely attributed to an account, so the new forms do not read them.
  - Restore once after load is ready, only when no prefill params are present
    (expense: `prefillPaidBy/Participants/Category/Note` all empty). Parse with
    `unknown` narrowing, no `any`. Fields: expense amount, payer, participants,
    split mode, share texts, category, happened-on (store ISO date string), note,
    make-recurring, due day. Settlement: amount, note, utr, paid-on.
  - Save debounced about 1s after any field change while ready, gated on the restore
    having run, so initial empty state never overwrites a saved draft.
  - Show a small "Draft saved on this device" note near the submit button once a
    write lands.
  - Delete the draft on successful submit. Do not delete on error.
- [ ] Blur validation:
  - Expense form: `touched` state for amount, shares (per user), due day. `onBlur`
    marks touched. Amount error under the amount input when touched and invalid.
    Share error under the share row when touched and the share is missing or zero.
    Due-day error under its input when touched and outside 1-28. Submit errors stay
    as the fallback summary at the bottom.
  - Settlement form: amount touched on blur, error under the amount input.
  - Sign-in (`src/app/sign-in.tsx`): touched email and code; email error under the
    input when touched and it fails a simple `^\S+@\S+\.\S+$` check. Submit checks stay.
  - Recurring form: due-day and amount touched-on-blur errors next to their inputs.
- [ ] Idempotency keys from forms: `const submitKeyRef = useRef(newIdempotencyKey())`
      in expense form (create path only), settlement form, and recurring create path.
      Pass it to the create calls from step 2. Update expense keeps no key (PUT is
      naturally repeatable). Rotating the key after success is unnecessary; the form
      unmounts on success via `goHome`.
- [x] Profile and settlement UPI saves invalidate the shared cache after server confirmation.
- Verify: typecheck + lint + root tests.

### 7. Verify, then stop

- [x] Repo root: strict lint, typecheck, and tests (96 passed).
- [x] Server: tests (68 passed) and typecheck.
- [x] Format only touched files (prettier per file). Check `git status` after, revert
      anything outside this plan.
- [x] Device check on the emulator via Argent (Pixel_10_Pro, per memory notes; see verification notes below):
  1. Open Home, Activity, Profile in a row; no full-screen reload flash under 30s.
  2. Slow network: pause a recurring bill; row flips at once. Kill the API mid-call
     once (server down) and confirm the flip reverts with an error.
  3. Mark a member former and undo the server by restoring active in the dev DB is
     not needed; confirm the optimistic flip and the error path by stopping the API.
  4. Expense form: type amount and note, back out, reopen; draft is restored.
     Submit on a dead network twice with the same form; confirm one expense only
     (check via Activity or dev DB). Throttle or stop the API to force the timeout.
  5. Delete an expense; undo from the deleted card; expense is back.
  6. Drawer: swipe left closes it, hardware back closes it, Close button closes it.
  7. Fast loads show no 300ms flash; slow loads show the skeleton blocks.
  8. Note in the handoff: predictive back needs a native rebuild to take effect;
     the emulator dev build will not show it until rebuilt.
- [x] Update this file: tick boxes, add commit hashes if Atharv asked for commits.
- [ ] Update memory (`~/.claude/memory/`) only at session end per CLAUDE.md, and say
      which files changed in one line.

## Risks and decisions already made

- SecureStore draft values are small form JSON, well under platform limits. Full
  ledger payloads are never persisted; cold start still waits for the network, and
  balances never paint stale. The cache win is in-session (staleTime, focus refetch,
  provider seeding) plus instant revisits, matching the skill pass bar.
- Idempotency rows accumulate forever. Add cleanup later (delete rows older than
  7 days in a scheduler tick) as a follow-up, not in this plan.
- Retry on 5xx for GETs means the 500 and network-failure client tests now call the
  mock 3 times. Assertions there check the error, not the count, except where noted
  in step 2.
- `refresh()` callers pass RN event objects in places (`onPress={data.refresh}`).
  Any signature change there must stay parameterless.
- The settlement UPI intent flow is confirm-to-record (decision D-007). It stays
  server-confirmed. Optimistic updates apply only to pause and mark-former.

## Status

- [x] Audit done, report delivered in chat 2026-12-20
- [x] Scope picked: fix all fails
- [x] This plan saved
- [x] Step 1 server (typecheck clean, 68 tests pass, migration `0006_glorious_salo`)
- [x] Step 2 client API (typecheck clean, 96 root tests pass)
- [x] Step 3 cache behaviour
- [x] Step 4 loading shape
- [x] Step 5 shell
- [x] Step 6 forms and toggles (lint strict clean after fixing seed/ref warnings)
- [x] Step 7 verify + device check (automated checks and Android flows completed; exact frame timing and native predictive back remain unmeasured).

### Android verification (2026-12-20, resumed)

- Passed: strict lint and both TypeScript checks using the installed binaries, 96 app tests, 68 server tests, and formatting on touched files. The `npm run` wrapper exited with Windows error `-1073741502`, so the direct binaries were used.
- Passed: Home, Activity, and Profile rendered from the warm provider; the drawer closed by swipe, hardware Back, and the visible Close button.
- Passed: a ₹73 draft survived leaving and reopening the expense form. Amount and note also restored together for a second ₹19 draft. After saving the `QA cache refresh` expense, both Home and Activity showed one matching row without a manual refresh.
- Passed: deleting and undoing the existing ₹250 test expense restored its row on Home. The create/update, delete, and restore success paths use `forceRefresh()`.
- Passed: the Electricity bill paused and resumed. With the local API stopped, the pause action reverted and showed a network error. Marking a member former also reverted while offline, then succeeded after the API restarted; the test member in Drawer flat is now former.
- Passed: with the API down, the second form blocked a repeat tap during submission and retained its draft when the request failed. Retrying the same form after recovery produced one `QA retry 19` expense. Read-only SQLite queries confirmed exactly one active row for each of the two labeled QA expenses. The server test independently exercises replaying the identical idempotency key.
- Passed: pausing the API produced the branded skeleton on the emulator; the request eventually timed out and the retry recovered when the API returned. The 300 ms delay is present in code and warm tabs rendered directly; exact frame timing was not measured.
- The local Docker API was restarted and `/health` returned `ok`. The emulator's Argent screenshot stream was stale, so screen state was confirmed through live element trees and direct emulator captures.
- Predictive back still needs the next native build.

### Review corrections (2026-12-20)

- [x] Each delete/undo cycle receives a fresh replay key; retries of the same Undo retain its key.
- [x] Replay records and writes commit atomically, including notification scheduling after commit.
- [x] Changed request bodies and legacy replay records with unknown bodies return 409.
- [x] Settlement forms verify the current UPI ID before opening a payment intent and require review if it changed.
- [x] Concurrent recurring bill toggles roll back only the affected row.
- [x] Draft keys include the authenticated account. Legacy unscoped drafts remain unread.
- [x] Accepting an invite forces a ledger reload immediately.
- [x] Strict lint, both TypeScript checks, and regression suites passed (102 app tests, 70 server tests).
- [x] Docker applied migration 0007 to the existing development database and returned healthy. Two consecutive delete/undo cycles on Android both restored the ₹19 QA expense; SQLite confirmed two distinct restore replay records and one active expense.

The UPI destination checks were tested with mocked API responses; no actual payment was initiated.

Implementation commits:

- `c05aca0` server mutations, migrations and integration tests.
- `ecf52a9` client retries and restore action keys.
- `a4e543a` Android UI, payment freshness, draft ownership, cache invalidation and client regression tests.
