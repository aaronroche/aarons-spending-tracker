# Aaron's Spending Tracker

A personal dashboard that tracks your spending, warns you before you go over your
limits, tells you what to cut, and keeps you motivated to save, with an AI coach
powered by Claude.

## Features

**Spending**
- **Link your bank** (self-hosted version) through Plaid: purchases, paychecks and your
  savings balance sync automatically and read-only. See
  [Connecting your bank](#connecting-your-bank).
- Import transactions from your bank as CSV (date / description / amount, or
  debit/credit columns). Income, transfers and duplicates are skipped.
- Add transactions by hand.
- Transactions are sorted into 12 categories automatically. Change a category once and
  similar transactions are categorized that way from then on.
- A month selector to look back at past months.

**Limits & alerts**
- An overall monthly limit plus a limit for each category.
- Alerts when you reach a warning threshold (80% by default), go over a limit, or are
  *on pace* to go over by the end of the month. The forecast blends this month's pace
  with your recent average, so one big weekend doesn't throw it off.
- Browser notifications (click **Enable alerts**) and in-page banners. Each alert fires
  once.

**Spending guards: same place, similar purchases**
- The dashboard recognizes the same place however your bank spells it
  (`SQ *STARBUCKS 0912`, `STARBUCKS #4821`), and groups similar purchases across
  places into habits: coffee shops, food delivery, fast food, rideshare, bars,
  online shopping and gaming.
- Set a monthly limit (dollars, visits or both) on a place 📍 or a habit 🔁, or accept a
  suggested one. With **automatic guards** on, places you go often get a limit about
  15% below your usual spending there.
- At 75% of a limit you're warned. **Go over it and you get a strike:**
  - a full-screen notice you clear by typing the place's name
  - the place is in **timeout** for the rest of the month; spending there anyway adds
    to the penalty
  - the overage (rounded up to $5) goes into a **penalty jar**; your personal rewards
    stay locked and your streak shows frozen until you move that money into savings
    and tap **I moved $X to savings**
  - you lose 100 points
- **Check before you buy:** type a place and an amount to see whether it fits your
  guard and budget, or would cost you a strike.
- The app can't block your card (bank access is read-only), so the guards work by
  making overspending visible and costly to your savings, not by declining purchases.

**Paycheck savings plan**
- Enter your take-home pay per paycheck and how often you're paid (weekly, every 2
  weeks, twice a month or monthly), plus your salary if you like. Paychecks found in
  your bank data or CSV imports are suggested automatically.
- It works out a reasonable amount to save **from each paycheck**: what's left after
  your average essential spending and a 15% trim of flexible spending, kept between
  5% and 30% of take-home pay and rounded to $5. With no spending data yet it uses the
  50/30/20 rule (20%).
- It shows where each month's pay goes, how much flexible spending that leaves, when
  you'll reach a 3-month emergency fund, and a reminder to save the extra paychecks
  you get twice a year when you're paid every 2 weeks.
- **Ask Claude to fine-tune** sends those numbers to Claude for a personalized amount
  with reasoning and three tips. Claude's figure is capped at 50% of your pay.
  **Use as my monthly target** sets your savings target from the plan.

**What to cut down**
- A ranked list of savings opportunities with dollar amounts: categories over budget,
  categories trending above your 3-month average, frequent small purchases (like daily
  coffee) and recurring subscriptions it finds in your history.

**Savings & incentives**
- Log your savings account balance whenever you check it, and see it charted against
  your goal.
- A monthly savings target with a 🔥 streak counter.
- Points and levels (Starter → Saver → Builder → Grower → Wealth Builder → Money Master)
  and 9 badges.
- **Personal rewards**: "When my savings reach $7,500, I'll treat myself to a weekend
  trip", with progress bars and an estimate of how many months away each one is.
- Nudges with compound-interest projections ("keep saving $500/month and you'll have
  $X in five years") and reminders when your balance is out of date.

**AI coach**
- **Get advice from Claude** sends a summary of your month (category totals, budgets,
  trends, subscriptions, savings) to Claude and returns personalized advice. You can
  also ask it questions, such as "How do I save $500 more this month?"
- Without Claude configured, a built-in rule-based coach gives tips from the same data.

## Run it

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env               # optional: Claude and bank settings
ant auth login                     # or put ANTHROPIC_API_KEY in .env
python server.py
```

Open http://localhost:5000 and click **Load demo data** to explore, or import your own
CSV (`sample-transactions.csv` shows the format).

Claude is optional. Without credentials, everything works except the Claude coach, which
falls back to built-in tips. Run `ant auth login` to sign in with a Claude Console
account in your browser, or create an API key in the Claude Console and set
`ANTHROPIC_API_KEY`. The coach uses `claude-opus-5-5` by default; set `COACH_MODEL`
to change it.

## Use it on your phone (including iPhone Duo)

The layout adapts to any width:
- **Phones, and iPhone Duo folded (5.4" cover screen):** one column with a bottom tab
  bar, two-up summary tiles and transactions shown as cards.
- **iPhone Duo unfolded (7.6" inner screen) and tablets:** tabs on top, with charts and
  cards side by side.
- **Folding or unfolding:** the layout reflows in place, charts redraw at the new size
  and you stay on the card you were reading.
- **Touch:** tap a chart for details, drag along the spending line to scrub through
  days. Inputs bring up the number keypad and are sized so iPhone doesn't zoom in.

Three ways to get it onto your phone:

1. **claude.ai page (easiest).** Open your private link in Safari or the Claude app.
   Data is saved to your Claude account, so phone and computer stay in sync, and the AI
   coach uses Claude with no API key. Alerts show inside the page, not as phone
   notifications.
2. **Home Screen app (self-hosted, HTTPS).** Host this app anywhere with HTTPS, open it in
   Safari, then tap **Share → Add to Home Screen**. It opens full-screen with its own
   icon, works offline, and after you tap **Enable alerts** it can send spending alerts as
   iPhone notifications (iOS needs the Home Screen install for that).
3. **Same Wi-Fi (quick test).** Set `APP_ACCESS_TOKEN` in `.env`, run
   `HOST=0.0.0.0 python server.py` and open `http://<your computer's IP>:5000` on your
   phone; it asks for the code once. Notifications and offline mode
   need HTTPS, so they're off in this mode.

Data saved in one browser isn't copied to another automatically (except on the claude.ai
page). Use **Download backup** and **Restore backup** to move it.

## Privacy

- Your transactions, budgets and savings history are stored in your browser
  (`localStorage`) and nowhere else. Use **Budgets & settings → Download backup**
  now and then, and **Restore backup** to move to another browser.
- The server stores only your encrypted bank links (if you link a bank). When you ask
  the coach or the savings planner, it sends a summary (totals per category, recurring
  charges, guards, pay and savings figures; not your full transaction list or any
  account details) to Claude for that one request.
- The server listens on `127.0.0.1` only. See [Connecting your bank](#connecting-your-bank)
  for using it from other devices.

## Connecting your bank

Bank linking uses [Plaid](https://plaid.com), which connects to most US banks and
credit cards. It works in the self-hosted version only; the claude.ai page uses CSV
imports.

**How your bank details stay private**
- You sign in to your bank inside **Plaid's own window**. This app (and anyone who
  works on its code) never sees your bank username, password or security answers.
- The app asks Plaid only for **transactions** (read-only, with balances). It never
  requests the `auth` product, so full account and routing numbers are never available
  to it, and it can't move money. Accounts are shown by name and last 4 digits.
- Plaid gives the server one access key per bank. It's **encrypted** with your
  `BANK_ENCRYPTION_KEY` before being saved to `data/bank-links.json`, which only your
  user account can read and which is git-ignored. Your Plaid keys live in `.env`, also
  git-ignored.
- Transactions go straight to your browser. Claude only ever gets the summaries
  described above, never account names or numbers.
- The API only answers requests from this computer. To use it from your phone, set
  `APP_ACCESS_TOKEN`; other devices then need that code. Other websites can't call it.

**Set it up**
1. Create a free account at [dashboard.plaid.com](https://dashboard.plaid.com) and
   copy your `client_id` and **Sandbox** secret from *Developers → Keys*.
2. `cp .env.example .env`, then fill in `PLAID_CLIENT_ID`, `PLAID_SECRET` and
   `PLAID_ENV=sandbox`, and generate an encryption key:
   ```bash
   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```
   Put the output in `BANK_ENCRYPTION_KEY`. Keep a copy somewhere safe: without it, the
   saved links can't be read and you'd have to link your banks again.
3. Run `python server.py`, open **Budgets & settings → Bank accounts** and click
   **Link your bank**. In sandbox, pick any bank and sign in with `user_good` /
   `pass_good` to get test data.
4. For your real accounts, request Production access in the Plaid dashboard (the free
   Trial plan covers a few banks for personal use), then set `PLAID_ENV=production` and
   your production secret.

The app syncs when you open it (if it's been more than 6 hours) or when you tap **Sync
now**. Card payments and transfers are skipped; pending purchases are added once they
post. Paychecks go to the savings plan, and savings-account balances update your savings
history. Transactions you already imported by CSV are matched, not duplicated.

## Development

```bash
pip install -r requirements-dev.txt
python -m pytest
```

| File | What it does |
|---|---|
| `server.py` | Flask app: serves the dashboard, `/api/coach` and `/api/savings-plan` (Claude), and access protection |
| `bank.py` | Read-only Plaid bank linking (`/api/bank/*`) with encrypted storage |
| `.env.example` | Settings template: copy to `.env` (never committed) |
| `static/index.html` | Page layout |
| `static/app.js` | Categorization, alerts, cut-down analysis, savings rewards, charts, coach |
| `static/app.css` | Styles (light and dark mode, phone and foldable layouts) |
| `static/sw.js`, `static/manifest.webmanifest`, `static/icons/` | Home Screen app: offline support, notifications, icons |
| `tests/` | API, security and bank tests (Claude and Plaid are mocked; no real keys) |
