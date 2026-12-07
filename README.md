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
3. **Same Wi-Fi (quick test).** Run `HOST=0.0.0.0 python server.py` and open
   `http://<your computer's IP>:5000` on your phone. Notifications and offline mode
   need HTTPS, so they're off in this mode.

Data saved in one browser isn't copied to another automatically (except on the claude.ai
page). Use **Download backup** and **Restore backup** to move it.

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
| `static/app.css` | Styles (light and dark mode, phone and foldable layouts) |
| `static/sw.js`, `static/manifest.webmanifest`, `static/icons/` | Home Screen app: offline support, notifications, icons |
| `tests/test_server.py` | API tests (Claude is mocked) |
