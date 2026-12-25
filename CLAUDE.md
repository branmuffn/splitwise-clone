# Split Tea: project context

@AGENTS.md

Frontier Commons build bootcamp, Week 3. A Splitwise clone that grew past the original 3-feature
brief: it now has groups, multi-currency expenses with five split types, payments, recurring
expenses, receipts, comments, charts, CSV export, live updates, and more. See README.md for the full
feature list.

## Where everything lives

| Piece | Where | Notes |
|---|---|---|
| Code | this folder; GitHub `branmuffn/split-tea` (`main`; called `splitwise-clone` until 2026-12-24, the old address forwards) | Push to `main` and Vercel deploys production automatically |
| Live site | https://split-tea.vercel.app | Vercel project `branmuffn/split-tea` and Supabase project "Split Tea" (both renamed by Brian 2026-12-24) |
| Database / auth / storage / realtime | Supabase project `tvtlsgeenqftstbqhotv` (region us-west-2, Oregon) | Schema is `supabase/schema.sql` |
| Server region | `vercel.json` `regions: ["pdx1"]` (Portland, next to the database; was iad1, 2026-11-15) | Each page makes several database trips, so this matters |
| Env vars | `.env.local` (git-ignored) and Vercel Production | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |

## Working rules (the user's preferences)

- **Stack, no substitutions or extra libraries:** Next.js App Router + TypeScript + Tailwind,
  `@supabase/supabase-js` + `@supabase/ssr`, Vercel. Charts are hand-built (no chart library).
- **Never ask for the Supabase secret/service_role key.** Everything runs as the signed-in user
  under row level security.
- **Database changes:** edit `supabase/schema.sql` (it must stay re-runnable and upgrade older
  versions in place), test it, run `pbcopy < supabase/schema.sql`, then STOP and ask the user to run
  it in the Supabase SQL Editor and reply "done". Don't push app code that needs the new schema
  until they have. Verify afterwards via the REST API (a new table returns `[]`, not `PGRST205`).
  The SQL Editor runs the whole file as one transaction, so one error cancels everything.
- Small steps, one clear git commit per feature, test before committing. Commit and push only
  when asked, or as part of an agreed deploy.
- The user isn't deeply technical: explain status plainly (done / what to check / what's next),
  and put SQL they need to run on their clipboard.

## Commands

```bash
npm run dev            # local dev at http://localhost:3000
npm run build && npx next start -p 3123   # production build locally (what the e2e tests target)
npm test               # unit tests: money, splits, balances, conversion, CSV, filters (node --test)
npm run lint
npx next typegen       # regenerate route types (PageProps<"/groups/[id]">) after adding routes
npm run test:e2e       # end-to-end against SITE (default http://localhost:3123), see below
```

Deploy = `git push` (Vercel builds `main`). Manual fallback: `npx vercel --prod --yes`.

## One-click demo (Demo Day request)

- "✨ Try the demo (no sign-up)" on `/login` and `/signup` (`src/app/auth/demo-button.tsx`) calls
  `startDemo` (`src/app/auth/actions.ts`), which runs `createDemoAccount` in `src/lib/demo.ts`.
- Each click signs up a **fresh** reviewer account (`demo-<id>@example.com`, display name "Alex (demo)",
  random password nobody knows) on the cookie-backed client, so the reviewer ends up signed in. It
  also signs up two sample friends, Sam and Riley (`demo-friend-<id>@example.com`), on throwaway
  clients, then seeds the data. **Beach trip 🏖️** has equal, itemized (with tax), shares, a percent
  split in EUR, and exact expenses, plus Riley's $100 payment and a comment. **Apartment 🏠** has
  monthly recurring Rent and Internet. It lands on the trip group in about 3 s.
- Why per-click accounts and not one shared login: a shared account could have its data deleted or
  password changed by one reviewer, breaking it for everyone. No service key and no schema change
  needed. It does need Supabase **Confirm email OFF** (sign-up must return a session).
- `isDemoEmail()` drives the amber banner in `AppHeader`. Its "Create a real account" button signs
  out to `/signup`. Signing out ends a demo: the random password is never shown.
- If you change the sample data, update the exact balances asserted in `tests/e2e/demo.mjs`
  (reviewer owed $398.96 and €57.60).
- Cleanup is automatic: a daily pg_cron job (`cleanup-demo-accounts`) deletes demo accounts older than 30 days (Brian's
  choice, 2026-11-14). By hand: `select public.cleanup_old_demo_accounts();`. The rules are in
  `supabase/migrations/20261222100000_review_fixes.sql` (`cleanup_plan()`): only demo and test accounts whose groups never had
  anyone else, and accounts nobody used, are ever deleted. **Anyone else with history (group, expense, share, payment, comment)
  is never deleted; when it isn't clear, keep.** Don't run the older clean-up files again. Count first, read-only:
  `supabase/cleanup_preview.sql`.
- A demo account can't join a real group (`demoJoinError` in `src/lib/demo.ts`).

## Start now, invite links, stand-ins (Brian, 2026-11-15)

- **Start now** (`/start`): a name-only account = Supabase anonymous sign-in (needs Authentication > "Allow anonymous
  sign-ins" ON; it is). Profile email is `''`; `getCurrentUser().nameOnly`. Home shows a reminder to add an email; the
  header's Sign out goes to a warning on `/profile?signout=1`. Profile > "Add an email" = `updateUser({ email, password })`
  (same user id, groups kept); trigger `on_auth_user_email_changed` copies the email to `profiles`.
- **Invite links** `/join/<code>` (public): `group_invite_preview(code)` shows name + member count; a name is enough to
  join (anonymous sign-in, then `join_group`), or sign in with email. Group page and settings: "Copy invite link".
- **Stand-ins**: Settings > Members > "Add someone who isn't here yet". `addStandIn` signs in a fresh anonymous account on
  a throwaway client, then `add_standin(gid, sid)` marks it (`profiles.standin_group`) and adds it to the group. The invite
  page asks "Which one are you?" (`group_standins(code)`); picking one, or "That's me" in Settings, runs
  `claim_standin(sid)`: moves shares (summed if both on an expense), expenses, payments (drops payments between the two),
  comments, activity, `split_details` ids, then deletes the stand-in. `log_activity` is muted during the move
  (`splitwise.quiet`) and one `standin_claimed` entry is written.
- **Hand over** (Brian, 2026-12-25: "both places"): what is logged for someone who LEFT moves to a member or a new name, so old
  expenses can be edited and deleted again. Group settings > People who left (`#left`), and on an expense when Delete is refused
  (`ActionButton`'s `ifLeft`). One sheet: `src/app/groups/hand-over.tsx`; action `handOver` in `standin-actions.ts`. SQL
  `supabase/migrations/20261225100000_hand_over.sql`: `people_who_left(gid)` (names, counts, settled) and `hand_over(gid, from, to)`.
  **Until Brian has run that SQL the buttons don't show** and people who left are "Former member", as before. Comments, "Added by"
  and activity keep the old name. Someone who wasn't settled up (old data) can only be taken over by yourself.
- SQL: `supabase/migrations/20261115120000_name_only_accounts.sql` and `20261115130000_standins.sql` (both run in
  production 2026-11-15, mirrored in schema.sql). The nightly cleanup also removes test accounts after 1 day
  (`claude-e2e-*@example.com`, name-only "E2E *"), and stand-ins (1 day) and name-only accounts (30 days) that are in no
  group **and never had anything logged** (corrected 2026-12-22; it used to delete people who had settled up and left).
- Supabase rate-limits anonymous sign-ins (all come from Vercel's servers): keep the limit raised (Auth > Rate Limits).
- Tests: `tests/e2e/nameonly.mjs` (26 checks), `tests/e2e/standins.mjs` (25 checks); both in `npm run test:e2e`.

## Friends, Remind, dark mode (Brian, 2026-11-15)

- **Friends (F1)**: Home has Groups | Friends tabs (`/?tab=friends`); `/friends/[id]` shows totals and a per-group
  breakdown with Remind / Record payment / Settle up. Pure logic `src/lib/friends.ts` (`friendBalances`, unit-tested):
  per group it uses the same transfers as the group page (simplified or pairwise), so numbers match. Loader
  `src/lib/friend-data.ts`. No schema change. 1-on-1 expenses outside groups (F3) were not chosen.
- **Remind, no email service** (Brian declined a domain/email provider): `src/components/remind-button.tsx` +
  `src/lib/remind.ts`. With an email: mailto draft. Without one (name-only, stand-ins): share sheet on phones, copy on
  computers; stand-ins get the invite link. `data-remind-text` holds the message (tests read it).
- **Dark mode (D1 Charcoal)**: all in `globals.css`. Cards/inputs use `bg-surface`, hairlines `border-line` (never
  `bg-white`/`border-black/5` for surfaces; `text-white` stays white). Dark values override Tailwind's palette vars
  (gray scale flipped) under `:root[data-theme=dark]` and the OS media query (declared twice on purpose). Profile >
  Appearance (`src/app/profile/theme-switch.tsx`) writes a `theme` cookie; an inline script in `layout.tsx` applies it
  before paint (not read on the server, so /login, /signup, /start stay static). Chart colors are `--chart-*` vars
  (dark values validated with the dataviz palette validator). Primary buttons hover with `brightness`, not brand-600.
- Tests: `tests/e2e/friends.mjs` (22 checks) in `npm run test:e2e`; unit tests `friends.test.ts`, `remind.test.ts`.
- **RMB (Brian, 2026-12-11: "change CNY to RMB, the more common designation")**: the yuan is stored as its ISO code
  `CNY` (exchange rates and Intl need it; form values and `?currency=` stay CNY), but people only ever see "RMB":
  `shownCode()` in `money.ts` is used for pickers (`currencyLabel()`: "RMB · Chinese Yuan", "RMB" in the narrow
  boxes), the group header, "All in RMB", the converted notes (group, home, charts), "No rate for" and the CSV. Use
  `shownCode()` for any new place that prints a currency code. Amounts still format as CN¥ (Intl; keeps it apart
  from Japanese ¥). `parseAmount` also takes a currency mark after the number (88元, 88 块, 88 RMB,
  1500円, 100€) for every currency. The amount error names currencies with no decimals ("no decimals for JPY", also
  KRW/VND) via `decimalsHint()`. No schema change (the database takes any 3-letter code). Tests: `rmb.test.ts` (7),
  `tests/e2e/rmb.mjs` (30 checks: a whole trip in yuan, converted view, filter, CSV, payment, profile, settings).

## Look and touch rules (2026-11-27 review, Brian picked M1 A / M3 / M5 A / M6 A)

- **Colors:** brand teal `#0e7a63` (500 and 600) and orange `--color-owe: #c9461b` so white text on them and teal/orange
  text on white pass 4.5:1 (the old #1cc29f / #17a689 / #ff652f were 2.3-3.1:1). Dark mode: teal fills `#0c7360`; orange
  stays light for text, and `.bg-owe` buttons get `#c9461b` (unlayered rule in `globals.css`). Check contrast when adding colors.
- **V1 contrast (Brian picked A for all five, 2026-12-09):** light gray-400/500 are `#68707e`/`#666e7c` (4.6:1+), dark
  gray-400 `#868f94`; placeholders use gray-400. Text boxes use `border-field` (3:1: light `#899099`, dark `#6e787d`)
  and focus with `field-focus` + `field-halo` (bright teal `#34d3b1` in dark). Every picked segment (Groups/Friends,
  split type, converted view, stats range, Appearance) adds `ring-1 ring-field`. Avatars use the 700 shades; the header
  profile badge is white with a `#0b6b59` letter. `src/lib/contrast.test.ts` computes all of it from the code.
- **Confirms:** `ActionButton`'s `confirmText` opens the app's own small `<dialog>` (question, Cancel, the action's
  label; Esc, tap outside, Cancel close it). Never `window.confirm` / `alert`.
- **Icons:** `Chevron` in `src/components/ui.tsx` (left/right/down); never typed ‹ › ▸. Every `<summary>` hides the
  browser marker (`list-none [&::-webkit-details-marker]:hidden`).
- **Tap areas:** small links and chips get `tap-pad` (a bigger invisible area on touch screens, same look; `globals.css`).
- **Empty amounts:** show `$0.00` (`formatMoney(0, currency)`) in grey, never a dash; no em dashes in visible text.
- **Names:** on the group page a long name wraps to a second line instead of "…" (Brian, 2026-11-28, T25); "(you)" and
  "not joined yet" are `whitespace-nowrap`, so they are never cut or split. Row edges are tighter, and the amount label
  sits above the number.

## Second look fixes (Brian approved points 1 to 5, 2026-12-16; branch duet/second-look-fixes-2026-12)

- **Empty states:** home with no groups shows "Start a new group" and "Join with a code" only (no $0.00 totals, no
  Groups (0) / Friends (0) tabs). A group with only you shows one "Who are you splitting with?" card (add by name inline,
  Copy invite link, code) instead of Balances and Who owes whom; `AddStandInForm back="group"` posts `back=group` so
  `addStandIn` returns to the group page (`?added=1`). Nothing logged says "No expenses yet", never "settled up".
- **Add expense:** Description, Amount, Paid by and Split on top; Category, Date ("Today" in the summary), Repeat, Notes
  and Receipt fold into "More details" (`<details>`), open by itself when editing an expense that uses them
  (`moreDetailsInUse` in `src/lib/expense-details.ts`) or when the save error is about one of them. The date field is not
  `required` (a hidden required field blocks saving silently); the server says "Choose a date."
- **Split labels** (shorter since P5, 2026-12-24): "Equally / Amount / % / Shares / Items" with a one-line `hint` each (`SPLIT_TYPES`), the
  expense page heading is `splitHeading()` ("Split by amount"). Itemized chips and the remove button have `tap-pad`.
- **Settle up:** one name. The page is "Settle up"; suggested payments come first (yours first, the one a link picked at
  the very top) with one-tap "Mark as paid" (`MarkPaidButton`, same `recordPayment`); the free form is folded under "Record a
  different payment" and starts empty unless a link picked a payment. The group page's "Record" is "Mark paid".
  E2E tests pick the free form with the `note` field (the Mark as paid rows have none).
- **Invite:** the full invite block shows only while someone added by name hasn't joined; otherwise one small "Invite"
  button to Settings (`#invite`). Rules in `src/lib/group-view.ts`; guarded by `src/lib/second-look.test.ts`.

## The layout since 2026-12-24 (Brian picked P1 to P12)

- **Lists use the full card:** `<Card pad="p-0">`, rows bring `px-4` (`sm:px-5`). Never put a padding in `className` of a Card, or a
  smaller one on a Button: it loses in the built CSS (guarded by `small-bugs.test.ts`).
- **Page frame:** `src/components/page-frame.ts`. The green bar is 1160 px wide on every page; the page itself is 768, or 1160 with
  `<PageShell wide>` (a group), or 1160 from 1024 px with `wide="computer"`. First line of a page: `<PageTop href back>`, never a bare back link.
- **Two columns on a computer** (P6 to P12): `TWO.side / form / half` in `page-frame.ts`, on home, a group, settle up, add and edit an
  expense, one expense, settings and charts. Everything about them hangs on `lg:` (1024 px), so phones and tablets don't change;
  the parts keep the phone's order in the page. Its `loading.tsx` gets the same `wide`. Friend, activity and
  profile are one column. Test: `tests/e2e/computer.mjs` (who stands beside whom at 1024 to 1920 px, large text, long names).
- **A payment is one row** (`payment-row.tsx`): the other person's name, "owes you $20.00" under it, buttons at the right that
  drop under it when they don't fit. Same on the group page and Settle up. Own ones first, a long list folds ("Show 4 more").
- **Group page:** one set of links in three layouts (phone, tablet, computer from 1024 px). Phones: balances fold open under "Who owes
  whom" ("Everyone's balances"), Search and CSV are icons, filters in use are tags. Computers: expenses left, money right.
- **Home:** "+ New group" opens a `Sheet` (`sheet.tsx`: bottom on phones, middle on computers; Esc, tap outside, cross) with
  both forms. No groups yet: both forms stand on the page.
- **Expense form:** `SaveBar` (`save-bar.tsx`) keeps the result (`splitSummary`) and the button in sight, above the phone keyboard; the
  error after saving stands in it. The round + button hides while a field is in use.

## Accessibility rules (2026-12-08, PR #1; no visible change)

- Every page sets a tab title ("Group settings | Split Tea"; renamed from "Splitwise clone" 2026-12-17). Decorative symbols are `aria-hidden`.
- Delete and Remove buttons name their item ("Remove Sam"); the confirm sheet reads its question when it opens.
- Toggle states and field hints are read out; the Appearance switch is a group of toggle buttons (`aria-pressed`).
- Copy results, notices, form errors and a lost live-update connection are announced (live regions).
- Charts: Esc hides a tooltip; chart rows are not Tab stops.
- Keyboard focus never hides under the sticky header or the phone's + button; Windows High Contrast keeps field
  focus and a white ring in the header (High Contrast itself not checked: needs Windows).
- Checked then: unit 40/40, e2e 193/193, 9 signed-in pages pixel-identical before/after at 412 and 1440 px in
  Chromium and Firefox. Keep new UI to the same rules.

## Architecture

- `src/lib/`: pure, unit-tested logic: `money.ts` (minor units per currency via Intl),
  `splits.ts` (equal/exact/percent/shares/itemized; largest-remainder rounding), `balances.ts`
  (per-currency balances; simplified vs pairwise settle-up), `convert.ts` + `rates.ts`
  (open.er-api.com, no key, cached 1h; attribution link required), `filters.ts`, `csv.ts`.
  `group-data.ts` `loadGroup()` loads everything for a group page under RLS (and calls
  `materialize_recurring`).
- `src/lib/supabase/server.ts`: per-request server client (`createClient`, `getCurrentUser`);
  `client.ts`: browser client, used only for Realtime.
- `src/proxy.ts`: Next 16's renamed middleware. It refreshes the session and redirects signed-out users.
- Server actions live next to their pages (`src/app/groups/*-actions.ts`). They validate input,
  call Supabase, and `redirect()` on success.
- Writes that must be atomic go through SQL RPCs: `save_expense`, `create_group`, `join_group`,
  `leave_group`, `remove_member`, `regenerate_join_code`, `materialize_recurring`. The activity log
  is written only by triggers.
- **Editing an expense** (2026-12-22): `src/lib/expense-input.ts` (what the form opens with and sends) and
  `src/lib/save-expense.ts` (the save itself, unit-tested with a fake database). Every edit carries the `updated_at` it was
  based on; if someone saved in between, `TwoVersions` shows both and the person picks. Money can't change once someone in
  the expense left the group; title, category, date and notes can. New expenses carry a `client_id`, stored once.
- **Forms** use `useSafeAction` / `SafeForm` (`src/components/`): a dropped connection keeps the form and says so. They keep
  `action={...}`, so they still post without JavaScript.
- **Actions end with `go(path)`** (`src/lib/go.ts`), never `redirect()`: pages one tap away are loaded ahead (`prefetch`), and
  `go` throws those away after a save. `FreshCheck` refreshes one that was loaded over 30 s before the tap.
- **Saved ahead for offline** (`saveAhead` in `src/lib/kept-pages.ts`): installed, every page that can be reached (up to 160, 25
  expenses a group); in a browser tab, the pages one tap away. Tests: `tests/e2e/offline-all.mjs`, `looks.mjs`.
- **Every tap answers at once** (2026-12-24, Brian is often in China: 0.4 to 1 s per request): everything that can be tapped dims under
  the finger (`:active` in `globals.css`), and a tapped link stays dimmed (`data-going`, `tapScript` in `layout.tsx`) until its page is
  there. A new button that saves something shows its own word ("Saving…", `useSafeAction`). Money is only shown once the server has
  it; a comment stands there at once ("Sending…") and goes back into the box if it fails. Test: `tests/e2e/taps.mjs`.
- Someone left (Brian, 2026-12-24): an expense or payment they were part of can't be deleted (`whoLeft`, `cantDeleteMessage`), because they were settled
  up and would owe or be owed again. Money edits were already refused. Joining again with the same account opens everything. Test: `looks.mjs`.
- **Few trips:** a page starts all its reads at once (`first = read()` in `group-data.ts`, `friend-data.ts`, `app/page.tsx`) while the
  repeating expenses that have come due are added, and reads again only if there were any. `getCurrentUser` is one trip per page
  (`cache`). Long lists of links have `prefetch={false}`: each page loaded ahead is two requests, and only a few run at once.
- **Light**: the Supabase browser library (a quarter of the code) is only ever loaded with `import()` after the page works.
- **Offline**: `public/sw.js` keeps pages, `src/lib/kept-pages.ts` talks to it, `src/lib/offline-queue.ts` holds what
  waits (per account). Signing out clears the kept pages.
- Repeating expenses stop when someone in them leaves or is removed (`stop_repeats_of`), and removing a member makes a new
  invite code.
- Receipts: private Storage bucket `receipts`, path `<group_id>/<expense_id>/<file>`, shown via
  10-minute signed URLs.

## Gotchas learned the hard way

- **Next.js 16.4.6** (2026-11-27 security update; a first local build may stop once with an upgrade notice, rerun it)
  differs from older docs: `middleware.ts` became `proxy.ts`, `cookies()` and
  `params` are async, and the bundled docs are in `node_modules/next/dist/docs/`. Cache Components
  are deliberately OFF (`next.config.ts`).
- **Never `.bind()` a server action inside a client component.** It made no-JS form posts that
  return an error hang forever. Bind in the Server Component and pass the bound action as a prop
  (see `ExpenseForm`, `SettleForm`, `GroupSettingsForm`, `CommentForm`, `ActionButton`).
- Don't import plain values from a `"use client"` file into server code (you get a client
  reference, not the value). Shared constants go in `src/lib/` (e.g. `recurring.ts`).
- `createClient()` calls `await connection()` first: Supabase reads `Date.now()` during render.
- Money is always integers in the currency's minor unit (JPY has 0 decimals). Columns are named
  `*_cents` regardless.
- Supabase Realtime sends DB changes a moment *after* `SUBSCRIBED`. Wait for the
  `system` "Subscribed to PostgreSQL" message before expecting events.
- Supabase's built-in email sends only a few messages per hour. "Confirm email" is OFF in this
  project; password reset needs Site URL / Redirect URLs set to the Vercel domain.
- Server action uploads are capped at 5 MB (`next.config.ts`); the browser shrinks photos first.

## SQL tests (no Supabase needed, about 5 s)

`npm install --no-save @electric-sql/pglite` once, then `node supabase/tests/run-pglite.mjs` (who may do what) and
`node supabase/tests/review-fixes.mjs` (the 2026-12-21 review bugs as stories). `supabase/past_data_check.sql` counts what the
old bugs may have left in real data; it only reads, and nothing recorded is ever repaired automatically (Brian, 2026-12-22).

## End-to-end tests (`tests/e2e/`)

They submit the real HTML forms (as a browser with JS off would) as several fake users against a
running site and the **real** Supabase project: `core.mjs`, `extras.mjs` (receipts, Realtime), `demo.mjs`,
`nameonly.mjs`, `standins.mjs`, `friends.mjs`, `rmb.mjs`: 223 checks in all (2026-12-11). Counts of buttons by label must skip
closed `<dialog>`s (the confirm sheet repeats the label).
`SITE=https://split-tea.vercel.app npm run test:e2e` runs them against
production. They create users named `claude-e2e-*@example.com`; clean up with this in the SQL
Editor (cascades to their groups and data):

```sql
delete from auth.users where email like 'claude-e2e-%@example.com';
```

Parsing notes: streamed HTML arrives in pieces (`helpers.mjs` `assemble()` stitches React's `$RS`
segments), and every page contains Next's hidden "could not be found" template, so detect a real
404 with `isNotFound()`.

## Current status (as of 2026-12-11)

- **Everything below is built, deployed, and passing**: e2e 223 checks (7 files), 57 unit tests, and the SQL
  permission tests. Later additions: Start now / invite links / stand-ins, Friends + Remind, dark mode (2026-11-15);
  the 2026-11-27 look and touch fixes above; names wrap (2026-11-28); the accessibility pass (2026-12-08, PR #1).
  V1 contrast picks built 2026-12-09 (all A, see Colors); V2 phone fit built 2026-12-09 (see Phone fit below).
  - Phone fit (V2, Brian's picks 2026-12-09: 1 B, 2 A, 3 B, 4 A): split rows put the name on its own line on phones
    (amount box under it; from sm up one row with a real 6rem box, `sm:w-24!` because the field's w-full wins); names
    wrap instead of "..." (no `truncate` anywhere); expense rows keep a 5.5rem name column and hide the category
    picture visually under 360 px; past 6 months the month chart shows one letter per month on phones (full name
    sr-only); Suggested payments let Remind / Record drop under the name. Signed amounts use `formatSignedMoney`
    (a word joiner keeps "−" with "€28.80"). Guarded by src/lib/phone-fit.test.ts. Checked at 320/360/412/640 px in
    Firefox and Chromium, unit 50/50, e2e 193/193.
  - RMB built 2026-12-11 (see "RMB" above; #4 labels, #5 RMB instead of CNY on screen): unit 57/57, e2e 223/223,
    pickers checked at 320/360/412/640 px in Firefox and Chromium.
  - Demo Day follow-up: one-click demo login (see "One-click demo" above).
  - v1: auth, groups with join codes, equal-split expenses, balances.
  - v2: custom splits, multi-currency, categories, edit/delete, payments, activity, group
    settings, dashboard totals, profile, password reset.
  - v3: currency conversion, receipts, recurring, comments, search/filters, CSV, charts,
    reminders, Realtime, itemized bills.
- The live database matches `supabase/schema.sql` (the v3 version, with the guarded
  storage/realtime blocks).
- **Not yet verified by a human in a real browser** (automated tests can't): itemized-bill UI
  interactions, phone camera receipt upload and in-browser resizing, the live-update dot and
  auto-refresh across two browsers, the Remind button opening a mail app, CSV opening in Excel or
  Google Sheets, and chart hover. If the user reports problems, start there.
- Test accounts (`claude-e2e-*@example.com`) and demo accounts (`demo-*@example.com`) accumulate in
  Supabase; both cleanup statements are above.
- `RESUME.md` is the user's plain-language guide to stopping and restarting; keep it current if
  URLs, services, or workflow change.

## What's next (user said "good enough for now"; pick from these when they return)

Ask the user which they want; don't start unprompted.

1. **Server-sent reminder emails** (2026-11-15: Brian chose mailto + share instead, no provider for now), plus optional weekly automatic nudges. Needs an email
   provider (e.g. Resend): the user creates an account and adds `RESEND_API_KEY` to Vercel
   themselves. Call its HTTP API with `fetch` (no SDK, per the no-extra-libraries rule). Weekly
   nudges need a Vercel Cron job, and that needs a way to read balances without the service key
   (e.g. a SECURITY DEFINER RPC guarded by a cron secret).
2. **Friends**: DONE 2026-11-15 (F1). Still open: 1-on-1 expenses outside groups (like Splitwise's Friends tab). Simplest model:
   an implicit two-person group per friend pair.
3. **Installable PWA** (Brian said no for now, 2026-11-15): web app manifest, icons, and an offline view of balances.
4. **Polish**: dark mode DONE 2026-11-15; in-app confirm DONE 2026-11-27; still open: avatars/profile photos (Storage), and an "undo delete" for expenses.
5. **CI**: a GitHub Action running `npm test`, lint, build, and the e2e suite against a Vercel
   preview deployment on each pull request.
