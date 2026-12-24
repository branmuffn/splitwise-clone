# Split Tea

A cost-splitting app for groups and friends (Splitwise-style).

### [▶ Try the demo: split-tea.vercel.app](https://split-tea.vercel.app)

No sign-up. Every click makes a fresh sandbox with made-up friends and expenses.

![A group in Split Tea on a computer: the expenses on the left, who owes whom and the balances on the right](docs/screenshots/group.png)

Next.js (App Router) + TypeScript + Tailwind, Supabase for auth and data, deployed on Vercel.
Pushing to `main` on GitHub deploys to production automatically.

## Features

- **One-click demo** (for reviewers): "✨ Try the demo" on the sign-in and sign-up pages creates a
  private sample account with two groups, two sample friends, and expenses showing every feature, then
  signs you in. Each click is a fresh sandbox, so reviewers can't affect each other.
- **Start now (no sign-up)**: start with just a name. The account lives in that browser until you add an
  email and password on your profile (same account, nothing lost). A reminder suggests adding one, and signing
  out of a name-only account asks first.
- **Invite links**: every group has a link (`/join/<code>`). Friends open it, type their name, and land in the
  group. Phones open the share sheet; computers copy the link.
- **Add people before they join**: add friends by name, then log and split every expense yourself. When a friend
  opens the invite link they pick their name ("Which one are you?") and take over everything logged for them.
  Someone already in the group can tap "That's me" instead.
- **Accounts**: email + password sign up / sign in / sign out, forgot-password email, change password,
  editable display name and default currency.
- **Groups**: create (auto 10-character join code; older 6-character codes still work) or join by code; rename, set a default currency,
  regenerate the code, remove settled members (the invite code changes too), leave (must be settled), delete (creator only).
- **Currencies**: 26, including the Chinese yuan, shown as RMB everywhere (stored as its ISO code CNY). Amounts can be typed with
  a currency mark after the number, the way people write them: 88元, 88 RMB, 1500円, 100€.
- **Expenses**: description, amount, currency, payer, category, date, notes. Split equally among any
  subset, by exact amounts, by percentages, by shares, or **itemized** (items per person, tax and tip
  shared proportionally), with a live per-person preview. View, edit, and delete.
- **Receipts**: attach a photo or PDF (private Supabase Storage; members only).
- **Recurring expenses**: weekly, every 2 weeks, monthly, or yearly; due copies are added
  automatically when anyone in the group opens the app. They stop by themselves when someone in them leaves the group.
- **Comments** on each expense.
- **Balances**: per-member, per-currency net balances. Suggested payments either simplified (fewest
  transfers) or pairwise ("who owes whom"), toggled per group.
- **Settle up**: record payments (prefilled from suggestions), delete them to undo.
- **Activity feed** per group: expenses added/edited/deleted, payments, comments, joins/leaves/removals,
  renames, automatic recurring adds.
- **Dashboard**: your total "you are owed" / "you owe" across groups, per currency, plus an approximate
  overall total converted to your default currency.
- **Friends**: a Friends tab on the home page lists everyone you share a group with and what you owe each other
  across all groups. A friend's page breaks it down by group, with Remind, Record payment, and Settle up.
- **Currency conversion**: view a group's balances and suggested payments all in its default currency
  at today's rates (open.er-api.com, no key needed).
- **Search & filters** (text, category, person, currency, dates) and **CSV export**.
- **Charts**: spending by category, by month, and paid-vs-share per person.
- **Reminders**: "Remind" opens a prefilled email to whoever owes you. For friends without an email (name-only
  or not joined yet), phones open the share sheet with the same message and computers copy it.
- **Dark mode**: follows your phone or computer, or pick Light or Dark on your profile.
- **Live updates**: group pages refresh automatically via Supabase Realtime.
- **Works offline**: installable to the home screen. Pages opened before still show with no connection, under a small
  "Offline" strip (tap to fold it). Expenses added or edited offline are kept on the phone and sent when it's back online.
  If someone else changed the same expense meanwhile, both versions are shown and you pick one; nothing is overwritten
  on its own (online too). Step-by-step setup is in the app under Profile › Use it offline.

Not built: real payments, push notifications, and server-sent email (reminders use your own email app;
sending from the server would need an email provider API key).

## Setup

1. Run `supabase/schema.sql` in the Supabase SQL Editor. It's re-runnable and upgrades older versions
   of this schema in place.
2. In Supabase **Authentication → Sign In / Providers → Email**, enable the Email provider.
   Turning off "Confirm email" makes testing easier.
3. For password-reset emails, set **Authentication → URL Configuration → Site URL** to your deployed
   URL and add `<your-url>/**` and `http://localhost:3000/**` to Redirect URLs.
4. Create `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<project-id>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
5. `npm install && npm run dev`

`npm test` runs the money, split, and balance unit tests (Node's built-in test runner).

### Demo accounts

Each demo click creates three users (`demo-…@example.com` and two `demo-friend-…@example.com`). This needs
**Confirm email** turned off in Supabase (otherwise the demo shows "couldn't be set up"). Demo accounts older
than 30 days are deleted automatically every day, along with their groups and expenses, as long as nobody else was ever in
those groups (`supabase/migrations/20261222100000_review_fixes.sql`, a pg_cron job). Real people's groups and history are never
deleted. `supabase/cleanup_preview.sql` counts what would go, without deleting. To run it now, in the SQL Editor:

```sql
select public.cleanup_old_demo_accounts();
```

## How it works

- Money is stored as integers in each currency's minor unit (cents, or whole yen for JPY).
  `src/lib/money.ts` parses and formats using `Intl.NumberFormat` decimals for each currency.
- `src/lib/splits.ts` turns a split choice into exact per-person shares that always sum to the total
  (largest-remainder rounding, ties to earlier members). The form uses it for the live preview; the
  server action recomputes with the same code and saves through the `save_expense` RPC, which writes
  the expense and its splits in one transaction and re-checks that shares add up.
- `src/lib/balances.ts` computes per-currency balances from expenses, splits, and payments, plus both
  settle-up modes.
- Row level security on every table: you only see groups you belong to, plus their members, expenses,
  splits, payments, and activity. Policies use the `SECURITY DEFINER` helper `is_group_member(group_id)`
  to avoid recursion on `group_members`. Joining, leaving, removing members, and regenerating codes go
  through RPCs; the activity log is written only by triggers.

## About

Frontier Commons build bootcamp, Week 3.

**Coming back to this project?** See [RESUME.md](RESUME.md) for how to restart, where everything lives, and what to say to Claude.

## License

MIT. See [LICENSE](LICENSE).
