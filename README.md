# Aaron's Spending Tracker

A personal dashboard that tracks your spending, warns you before you go over your
limits, tells you what to cut, and keeps you motivated to save, with an AI coach
powered by Claude.

## Features

**Spending**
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

ant auth login                     # or: export ANTHROPIC_API_KEY=sk-ant-...
python server.py
```

Open http://localhost:5000 and click **Load demo data** to explore, or import your own
CSV (`sample-transactions.csv` shows the format).

Claude is optional. Without credentials, everything works except the Claude coach, which
falls back to built-in tips. Run `ant auth login` to sign in with a Claude Console
account in your browser, or create an API key in the Claude Console and set
`ANTHROPIC_API_KEY`. The coach uses `claude-opus-5-5` by default; set `COACH_MODEL`
to change it.

## Privacy

- Your transactions, budgets and savings history are stored in your browser
  (`localStorage`) and nowhere else. Use **Budgets & settings → Download backup**
  now and then, and **Restore backup** to move to another browser.
- The server stores nothing. When you ask the coach, it sends a summary (totals per
  category, recurring charges, savings figures; not your full transaction list) to
  Claude for that one request.
- The server listens on `127.0.0.1` only.

## Connecting your bank automatically

This version reads CSV exports, which every bank offers. If you want automatic syncing
later, an aggregator such as Plaid can feed transactions and the savings balance into the
same data model (`transactions[]` and `savings.snapshots[]`).

## Development

```bash
pip install -r requirements-dev.txt
python -m pytest
```

| File | What it does |
|---|---|
| `server.py` | Flask app: serves the dashboard and `/api/coach` (Claude) |
| `static/index.html` | Page layout |
| `static/app.js` | Categorization, alerts, cut-down analysis, savings rewards, charts, coach |
| `static/app.css` | Styles (light and dark mode) |
| `tests/test_server.py` | API tests (Claude is mocked) |
