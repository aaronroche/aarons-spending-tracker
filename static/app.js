/* Aaron's Spending Tracker - dashboard logic.
 * Data is kept in this browser's localStorage under STORE_KEY. Opened on claude.ai
 * it is also saved to the viewer's Claude account (db capability), so the phone and
 * the computer see the same data, and the coach asks Claude directly (sample).
 * Self-hosted, the optional /api/coach endpoint adds Claude-written advice;
 * without either, a built-in coach is used. */
(() => {
'use strict';

const STORE_KEY = 'spendingTracker.v1';

// ---------- categories ----------
// Order matters: the first category whose keyword matches wins
// (so "uber eats" is Dining before "uber" is Transport).
const CATEGORIES = [
  { name: 'Housing', essential: true, kw: ['rent', 'mortgage', 'landlord', 'hoa ', 'property mgmt', 'apartments'] },
  { name: 'Bills & Utilities', essential: true, kw: ['electric', 'energy', 'water bill', 'utility', 'utilities', 'comcast', 'xfinity', 'verizon', 'at&t', 't-mobile', 'tmobile', 'internet', 'phone bill', 'insurance', 'geico', 'progressive', 'state farm', 'spectrum', 'pg&e', 'con ed'] },
  { name: 'Groceries', essential: true, kw: ['grocery', 'safeway', 'kroger', 'trader joe', 'whole foods', 'aldi', 'costco', 'walmart', 'publix', 'wegmans', 'heb ', 'food lion', 'sprouts', 'market'] },
  { name: 'Dining & Coffee', essential: false, kw: ['starbucks', 'coffee', 'cafe', 'dunkin', 'mcdonald', 'chipotle', 'restaurant', 'pizza', 'burger', 'doordash', 'uber eats', 'ubereats', 'grubhub', 'taco', 'sushi', ' bar ', 'grill', 'diner', 'kitchen', 'bakery', 'subway', 'wendy', 'chick-fil-a', 'panera', 'sweetgreen', 'shake shack'] },
  { name: 'Transport', essential: true, kw: ['uber', 'lyft', 'shell', 'chevron', 'exxon', 'bp ', 'gas station', 'fuel', 'parking', 'transit', 'metro', 'toll', 'mta ', 'auto repair', 'jiffy lube'] },
  { name: 'Subscriptions', essential: false, kw: ['netflix', 'spotify', 'hulu', 'disney', 'apple.com/bill', 'icloud', 'youtube', 'prime video', 'hbo', 'max.com', 'patreon', 'adobe', 'dropbox', 'chatgpt', 'claude.ai', 'audible', 'paramount', 'peacock', 'subscription', 'membership fee'] },
  { name: 'Shopping', essential: false, kw: ['amazon', 'amzn', 'target', 'best buy', 'ebay', 'etsy', 'nike', 'zara', 'h&m', 'apple store', 'ikea', 'shein', 'old navy', 'macy', 'nordstrom', 'tj maxx'] },
  { name: 'Entertainment', essential: false, kw: ['cinema', 'amc ', 'movie', 'theater', 'theatre', 'ticketmaster', 'steam', 'playstation', 'xbox', 'nintendo', 'concert', 'bowling', 'stubhub', 'eventbrite', 'topgolf'] },
  { name: 'Health & Fitness', essential: true, kw: ['pharmacy', 'cvs', 'walgreens', 'gym', 'fitness', 'doctor', 'dental', 'clinic', 'hospital', 'medical', 'peloton', 'optometr'] },
  { name: 'Travel', essential: false, kw: ['airline', 'airbnb', 'hotel', 'delta air', 'united air', 'american air', 'southwest', 'expedia', 'booking.com', 'marriott', 'hilton', 'jetblue'] },
  { name: 'Personal Care', essential: false, kw: ['salon', 'barber', 'spa ', 'sephora', 'ulta', 'nail'] },
  { name: 'Other', essential: false, kw: [] },
];
const CAT_NAMES = CATEGORIES.map(c => c.name);
const isEssential = name => (CATEGORIES.find(c => c.name === name) || {}).essential === true;

const TACTICS = {
  'Dining & Coffee': 'Cook two more dinners a week and make coffee at home on weekdays.',
  'Shopping': 'Try a 48-hour rule: leave items in your cart for two days before buying.',
  'Entertainment': 'Pick one paid outing a week and swap the rest for free plans.',
  'Subscriptions': "Cancel anything you haven't used in the last 30 days. You can always re-subscribe.",
  'Transport': 'Batch errands and swap a few rideshares for transit, biking or walking.',
  'Groceries': 'Plan the week\'s meals and shop with a list; buy store brands.',
  'Travel': 'Set a trip budget before booking and book further ahead.',
  'Personal Care': 'Stretch the time between appointments by a couple of weeks.',
  'Bills & Utilities': 'Call your phone, internet and insurance providers and ask for a better rate.',
  'Health & Fitness': 'Check you use your gym or fitness memberships every week.',
  'Housing': 'Housing is hard to cut quickly, so focus on the flexible categories.',
  'Other': "Recategorize what's in Other. Hidden spending often lives there.",
};

const INCOME_RE = /payroll|direct dep|salary|paycheck|transfer|xfer|payment thank you|autopay payment|interest paid|interest earned|refund|zelle from|venmo cashout|deposit/i;

// ---------- utilities ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = n => Math.round(n * 100) / 100;
const sum = arr => arr.reduce((a, b) => a + b, 0);
function money(n, digits) {
  const d = digits ?? (Math.abs(n) >= 1000 ? 0 : 2);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: d, maximumFractionDigits: d }).format(n || 0);
}
const pct = n => `${Math.round(n)}%`;
function localISO(d = new Date()) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
const TODAY = localISO();
const monthOf = date => date.slice(0, 7);
const CURRENT_MONTH = monthOf(TODAY);
function daysInMonth(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); }
function monthLabel(m, short) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: 'numeric' }); }
function shiftMonth(m, delta) { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function dateLabel(iso) { return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function merchantKey(desc) {
  return String(desc).toLowerCase().replace(/[#*]+\S*/g, ' ').replace(/\d+/g, ' ').replace(/[^a-z&.' ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
}
function futureValue(start, monthly, apy, years) {
  const r = (apy || 0) / 100 / 12; const n = years * 12;
  if (r === 0) return start + monthly * n;
  return start * Math.pow(1 + r, n) + monthly * ((Math.pow(1 + r, n) - 1) / r);
}

// ---------- state ----------
function defaultState() {
  return {
    transactions: [],
    rules: {},
    budgets: {
      monthlyLimit: 3200, warnAt: 80,
      categories: { 'Housing': 1650, 'Bills & Utilities': 220, 'Groceries': 420, 'Dining & Coffee': 260, 'Transport': 200, 'Subscriptions': 50, 'Shopping': 180, 'Entertainment': 80, 'Health & Fitness': 60, 'Travel': 0, 'Personal Care': 40, 'Other': 40 },
    },
    savings: { snapshots: [], goal: 10000, monthlyTarget: 500, apy: 4, rewards: [] },
    notified: {},
    coach: null,
  };
}
function normalize(raw) {
  const d = defaultState();
  if (!raw || !Array.isArray(raw.transactions)) return d;
  return { ...d, ...raw, budgets: { ...d.budgets, ...raw.budgets, categories: { ...d.budgets.categories, ...(raw.budgets || {}).categories } }, savings: { ...d.savings, ...raw.savings } };
}
function load() {
  try { return normalize(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { return defaultState(); }
}
let state = load();
function writeLocal() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; } catch (e) { return false; } }
function save() {
  const ok = writeLocal();
  if (cloud.db) cloud.schedule();
  else if (!ok && !HAS_CLAUDE) toast('Could not save. Browser storage may be full or disabled.');
}

// ---------- sync to your Claude account (claude.ai only) ----------
// One private document for settings ("meta") and one per month of transactions
// ("tx-YYYY-MM"), under data/users/<your id>/, which only you can read.
const HAS_CLAUDE = typeof window.claude?.use === 'function';
const cloud = {
  db: null, base: null, written: {}, timer: null, busy: false, again: false, dirty: false,
  docs() {
    const { transactions, ...meta } = state;
    const out = { meta: JSON.stringify(meta) };
    const byMonth = {};
    for (const t of transactions) (byMonth[monthOf(t.date)] ||= []).push(t);
    for (const [m, tx] of Object.entries(byMonth)) out[`tx-${m}`] = JSON.stringify({ tx });
    return out;
  },
  schedule() { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 700); setSync('saving'); },
  async flush(retried) {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const docs = this.docs();
      for (const k of new Set([...Object.keys(docs), ...Object.keys(this.written)])) {
        if (docs[k] === this.written[k]) continue;
        const ref = this.db.collection(this.base).doc(k);
        if (docs[k] == null) { await ref.delete(); delete this.written[k]; }
        else { await ref.set(JSON.parse(docs[k])); this.written[k] = docs[k]; }
      }
      if (!this.again) { this.dirty = false; setSync('saved'); }
    } catch (e) {
      if (e && e.code === 'quota_exceeded') setSync('full');
      else if (!retried && (!e || e.code === 'unavailable')) { this.busy = false; setTimeout(() => this.flush(true), 2000 + Math.random() * 2000); return; }
      else setSync('error');
    } finally {
      this.busy = false;
      if (this.again) { this.again = false; this.flush(); }
    }
  },
  apply(remote) {
    const tx = Object.keys(remote).filter(k => k.startsWith('tx-')).flatMap(k => remote[k].tx || []);
    state = normalize({ ...(remote.meta || {}), transactions: tx.map(t => ({ ...t })) });
    writeLocal();
  },
};
const SYNC_TEXT = {
  local: 'Saved in this browser', connecting: 'Connecting…', saving: 'Saving…', saved: 'Synced to your Claude account',
  slow: "Can't reach your Claude account yet. Changes are kept on this device", error: "Couldn't sync. Changes are kept on this device",
  full: 'Your Claude storage for this page is full. Delete old months to keep syncing', signedout: 'Sign in to Claude to sync across devices',
};
function setSync(status) { const el = $('#sync'); if (el) { el.textContent = SYNC_TEXT[status] || status; el.dataset.status = status; } }

async function connectCloud() {
  if (!HAS_CLAUDE) { setSync('local'); return; }
  setSync('connecting');
  let db = null, id = null;
  try {
    const [d, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    db = d; id = user ? await user.id() : null;
  } catch (e) { /* treated as unavailable */ }
  if (!db || !id) { setSync('signedout'); return; }
  cloud.db = db; cloud.base = `data/users/${id}`;
  let loaded = false;
  const slow = setTimeout(() => { if (!loaded) setSync('slow'); }, 10000);
  db.collection(cloud.base).onSnapshot(snap => {
    if (!snap.metadata.fromCache) { clearTimeout(slow); }
    if (snap.metadata.hasPendingWrites || cloud.dirty || cloud.busy) return;
    const remote = {}; const remoteStr = {};
    for (const d of snap.docs) { remote[d.id] = d.data(); remoteStr[d.id] = JSON.stringify(remote[d.id]); }
    if (!snap.docs.length) {
      if (snap.metadata.fromCache) return;
      loaded = true;
      // Nothing in your account yet: upload what this browser already has.
      if (state.transactions.length || state.savings.snapshots.length) cloud.schedule(); else setSync('saved');
      return;
    }
    if (!snap.metadata.fromCache) { loaded = true; setSync('saved'); }
    const keys = Object.keys(remoteStr);
    const same = keys.length === Object.keys(cloud.written).length && keys.every(k => remoteStr[k] === cloud.written[k]);
    if (same) return;
    cloud.written = remoteStr;
    cloud.apply(remote);
    renderAll();
  }, () => { clearTimeout(slow); setSync('error'); });
}
let selectedMonth = CURRENT_MONTH;
let aiEnabled = false;

// ---------- categorization ----------
function categorize(desc) {
  const learned = state.rules[merchantKey(desc)];
  if (learned) return learned;
  const text = ` ${String(desc).toLowerCase()} `;
  for (const c of CATEGORIES) if (c.kw.some(k => text.includes(k))) return c.name;
  return 'Other';
}

// ---------- analysis ----------
const txIn = m => state.transactions.filter(t => monthOf(t.date) === m);
function byCategory(m) {
  const out = Object.fromEntries(CAT_NAMES.map(n => [n, 0]));
  for (const t of txIn(m)) out[t.category] = (out[t.category] || 0) + t.amount;
  return out;
}
function monthsWithData() {
  const set = new Set(state.transactions.map(t => monthOf(t.date)));
  set.add(CURRENT_MONTH);
  return [...set].sort().reverse();
}
// Fixed bills land once a month, so they aren't extrapolated. Flexible spending is
// projected from this month's daily rate, blended with your recent monthly average
// early in the month so one big weekend doesn't swing the forecast.
const FIXED = new Set(['Housing', 'Bills & Utilities', 'Subscriptions']);
function projectCategory(c, spent, prevAvg, elapsed, dim) {
  if (elapsed >= dim) return spent;
  if (FIXED.has(c)) return Math.max(spent, prevAvg);
  const w = prevAvg > 0 ? Math.min(1, elapsed / 15) : 1;
  const rate = w * (spent / elapsed) + (1 - w) * (prevAvg / dim);
  return spent + rate * (dim - elapsed);
}
function monthStats(m) {
  const spent = sum(txIn(m).map(t => t.amount));
  const dim = daysInMonth(m);
  const isCurrent = m === CURRENT_MONTH;
  const elapsed = isCurrent ? Number(TODAY.slice(8, 10)) : dim;
  const cats = byCategory(m);
  const { avg } = isCurrent ? prevAverages(m) : { avg: {} };
  const projCats = Object.fromEntries(CAT_NAMES.map(c => [c, isCurrent ? projectCategory(c, cats[c] || 0, avg[c] || 0, elapsed, dim) : cats[c] || 0]));
  const projected = sum(Object.values(projCats));
  const limit = Number(state.budgets.monthlyLimit) || 0;
  return { spent, dim, elapsed, isCurrent, projected, limit, cats, projCats };
}
function prevAverages(m, n = 3) {
  const months = [];
  for (let i = 1; i <= 6 && months.length < n; i++) { const pm = shiftMonth(m, -i); if (txIn(pm).length) months.push(pm); }
  const avg = Object.fromEntries(CAT_NAMES.map(c => [c, 0]));
  if (!months.length) return { avg, months };
  for (const pm of months) { const c = byCategory(pm); for (const k of CAT_NAMES) avg[k] += (c[k] || 0) / months.length; }
  return { avg, months };
}
function detectSubscriptions() {
  const groups = {};
  for (const t of state.transactions) (groups[merchantKey(t.desc)] ||= []).push(t);
  const recentCutoff = shiftMonth(CURRENT_MONTH, -1);
  const subs = [];
  for (const [key, list] of Object.entries(groups)) {
    const months = new Set(list.map(t => monthOf(t.date)));
    if (months.size < 2 || list.length > months.size * 1.5) continue;
    const amounts = list.map(t => t.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    if (!amounts.every(a => Math.abs(a - median) <= Math.max(1, median * 0.1))) continue;
    const last = list.map(t => t.date).sort().pop();
    if (monthOf(last) < recentCutoff) continue;
    const cat = list[list.length - 1].category;
    if (cat === 'Housing') continue;
    subs.push({ name: list[list.length - 1].desc, key, amount: round2(median), category: cat, months: months.size });
  }
  return subs.sort((a, b) => b.amount - a.amount);
}
function frequentSmall(m) {
  const groups = {};
  for (const t of txIn(m)) if (t.amount < 25 && !isEssential(t.category)) (groups[merchantKey(t.desc)] ||= []).push(t);
  return Object.values(groups).filter(l => l.length >= 4)
    .map(l => ({ name: l[0].desc.replace(/\s*#\S*$/, ''), count: l.length, total: round2(sum(l.map(t => t.amount))), category: l[0].category }))
    .sort((a, b) => b.total - a.total);
}

function computeAlerts(m) {
  const s = monthStats(m);
  const warnAt = (Number(state.budgets.warnAt) || 80) / 100;
  const alerts = [];
  if (s.limit > 0) {
    if (s.spent > s.limit) alerts.push({ level: 'critical', key: `${m}:total:over`, title: `You're ${money(s.spent - s.limit)} over your monthly limit`, body: `You've spent ${money(s.spent)} against a ${money(s.limit)} limit in ${monthLabel(m)}.` });
    else if (s.isCurrent && s.projected > s.limit * 1.02) alerts.push({ level: 'warning', key: `${m}:total:pace`, title: `On pace to go over your limit by ${money(s.projected - s.limit)}`, body: `At your current pace you'll spend about ${money(s.projected)} this month. To stay on track, keep the rest of the month under ${money(Math.max(0, (s.limit - s.spent)) / (s.dim - s.elapsed + 1))} a day.` });
    else if (s.spent >= s.limit * warnAt) alerts.push({ level: 'warning', key: `${m}:total:warn`, title: `You've used ${pct(s.spent / s.limit * 100)} of your monthly limit`, body: `${money(s.limit - s.spent)} left for ${monthLabel(m)}.` });
  }
  for (const c of CAT_NAMES) {
    const b = Number(state.budgets.categories[c]) || 0; const v = s.cats[c] || 0;
    if (!b) { if (v > 0 && c !== 'Other' && !isEssential(c) && state.budgets.categories[c] === 0) alerts.push({ level: 'warning', key: `${m}:${c}:nobudget`, title: `${c}: ${money(v)} with no budget set`, body: 'Set a limit for it in Budgets & settings.' }); continue; }
    if (v > b) alerts.push({ level: 'critical', key: `${m}:${c}:over`, title: `${c} is over budget by ${money(v - b)}`, body: `${money(v)} spent of ${money(b)}.` });
    else if (v >= b * warnAt && !FIXED.has(c)) alerts.push({ level: 'warning', key: `${m}:${c}:warn`, title: `${c} is at ${pct(v / b * 100)} of its budget`, body: `${money(b - v)} left.` });
  }
  if (s.isCurrent && s.limit > 0 && !alerts.length && state.transactions.length) alerts.push({ level: 'good', key: `${m}:ok`, title: 'Nice. Every budget is on track this month', body: `You could move ${money(Math.max(0, s.limit - s.projected) / 2)} of your projected leftover into savings.` });
  return alerts;
}

function computeCuts(m) {
  const s = monthStats(m);
  const { avg, months } = prevAverages(m);
  const scale = s.spent > 0 ? s.projected / s.spent : 1;
  const overLimit = s.limit > 0 && s.projected > s.limit;
  const cuts = [];
  for (const c of CAT_NAMES) {
    if (c === 'Housing') continue;
    const spent = s.cats[c] || 0; if (spent <= 0) continue;
    const proj = s.projCats[c];
    const budget = Number(state.budgets.categories[c]) || 0;
    const reasons = []; let saveAmt = 0;
    if (budget && proj > budget) { saveAmt = Math.max(saveAmt, proj - budget); reasons.push(s.isCurrent ? `heading for ${money(proj)} against a ${money(budget)} budget` : `${money(proj - budget)} over its ${money(budget)} budget`); }
    if (months.length && avg[c] > 20 && proj > avg[c] * 1.2) { saveAmt = Math.max(saveAmt, proj - avg[c]); reasons.push(`up ${pct((proj / avg[c] - 1) * 100)} on your ${months.length}-month average of ${money(avg[c])}`); }
    if (overLimit && !isEssential(c) && proj > 50) { saveAmt = Math.max(saveAmt, proj * 0.15); if (!reasons.length) reasons.push(`one of your biggest flexible costs while you're over your overall limit`); }
    if (saveAmt >= 5 && reasons.length) cuts.push({ title: `Cut ${c} by ${money(saveAmt, 0)}`, save: saveAmt, detail: `${c} is ${reasons.join(' and ')}. ${TACTICS[c] || ''}`, category: c });
  }
  for (const f of frequentSmall(m).slice(0, 2)) {
    const monthly = f.total * scale;
    cuts.push({ title: `${f.count} trips to ${f.name} (${money(f.total)})`, save: monthly / 2, detail: `Small buys add up: halving these saves about ${money(monthly / 2, 0)} a month, or ${money(monthly * 6, 0)} a year.`, category: f.category });
  }
  const subs = detectSubscriptions();
  if (subs.length) {
    const total = sum(subs.map(x => x.amount));
    const cheapest = [...subs].sort((a, b) => a.amount - b.amount).slice(0, Math.max(1, Math.floor(subs.length / 2)));
    cuts.push({ title: `Review ${subs.length} recurring charges (${money(total)}/mo)`, save: sum(cheapest.map(x => x.amount)), detail: `${subs.slice(0, 6).map(x => `${x.name} ${money(x.amount)}`).join(', ')}. Cancelling the ones you use least saves ${money(sum(cheapest.map(x => x.amount)) * 12, 0)} a year.`, category: 'Subscriptions' });
  }
  // de-duplicate per category, keep the biggest
  const best = {};
  for (const c of cuts) if (!best[c.title] ) best[c.title] = c;
  return Object.values(best).sort((a, b) => b.save - a.save).slice(0, 6);
}

// ---------- savings ----------
function savingsStats() {
  const sv = state.savings;
  const snaps = [...sv.snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const balance = snaps.length ? snaps[snaps.length - 1].balance : 0;
  const monthEnd = {};
  for (const sn of snaps) monthEnd[monthOf(sn.date)] = sn.balance;
  const months = Object.keys(monthEnd).sort();
  const saved = {};
  for (let i = 1; i < months.length; i++) saved[months[i]] = monthEnd[months[i]] - monthEnd[months[i - 1]];
  const target = Number(sv.monthlyTarget) || 0;
  let streak = 0;
  const savedMonths = Object.keys(saved).sort().reverse();
  for (const m of savedMonths) {
    if (m === CURRENT_MONTH && saved[m] < target) continue; // month isn't over yet
    if (target > 0 && saved[m] >= target) streak++; else break;
  }
  const totalSaved = snaps.length > 1 ? balance - snaps[0].balance : 0;
  const goal = Number(sv.goal) || 0;
  const lastSnap = snaps[snaps.length - 1];
  const daysSinceUpdate = lastSnap ? Math.round((new Date(TODAY) - new Date(lastSnap.date)) / 86400000) : null;
  const recent = savedMonths.slice(0, 3).map(m => saved[m]);
  const avgSaved = recent.length ? sum(recent) / recent.length : 0;
  const underBudgetMonths = monthsWithData().filter(m => m !== CURRENT_MONTH && txIn(m).length && state.budgets.monthlyLimit && monthStats(m).spent <= state.budgets.monthlyLimit).length;

  const badges = [
    { icon: '🌱', name: 'First step', desc: 'Log your savings balance', earned: snaps.length > 0 },
    { icon: '💵', name: '$1K club', desc: 'Reach $1,000 saved', earned: balance >= 1000 },
    { icon: '💰', name: '$5K club', desc: 'Reach $5,000 saved', earned: balance >= 5000 },
    { icon: '🏦', name: '$10K club', desc: 'Reach $10,000 saved', earned: balance >= 10000 },
    { icon: '🔥', name: 'On a roll', desc: 'Hit your target 3 months running', earned: streak >= 3 },
    { icon: '🚀', name: 'Unstoppable', desc: 'Hit your target 6 months running', earned: streak >= 6 },
    { icon: '🎯', name: 'Halfway there', desc: 'Reach 50% of your goal', earned: goal > 0 && balance >= goal / 2 },
    { icon: '🏆', name: 'Goal crusher', desc: 'Reach your savings goal', earned: goal > 0 && balance >= goal },
    { icon: '🛡️', name: 'Budget keeper', desc: 'Finish a month under your limit', earned: underBudgetMonths >= 1 },
  ];
  const earnedCount = badges.filter(b => b.earned).length;
  const points = Math.max(0, Math.floor(totalSaved / 100) * 10) + streak * 50 + earnedCount * 25 + underBudgetMonths * 40;
  const LEVELS = [[0, 'Starter'], [200, 'Saver'], [500, 'Builder'], [1000, 'Grower'], [2000, 'Wealth Builder'], [4000, 'Money Master']];
  let li = 0; LEVELS.forEach(([p], i) => { if (points >= p) li = i; });
  const level = { name: LEVELS[li][1], index: li + 1, points, floor: LEVELS[li][0], next: LEVELS[li + 1] ? { name: LEVELS[li + 1][1], at: LEVELS[li + 1][0] } : null };
  return { snaps, balance, saved, streak, totalSaved, goal, target, daysSinceUpdate, avgSaved, badges, level, savedThisMonth: saved[CURRENT_MONTH] ?? null };
}

// ---------- alerts & notifications ----------
function notifyNew(alerts) {
  const fresh = alerts.filter(a => a.level !== 'good' && a.key.startsWith(CURRENT_MONTH) && !state.notified[a.key]);
  if (!fresh.length) return;
  for (const a of fresh) state.notified[a.key] = TODAY;
  save();
  const canNotify = 'Notification' in window && Notification.permission === 'granted';
  if (canNotify) {
    for (const a of fresh.slice(0, 3)) {
      const title = `Spending alert: ${a.title}`; const opts = { body: a.body, tag: a.key, icon: 'icons/icon-192.png' };
      // iPhone only shows notifications from a service worker (Home Screen app).
      if (swReg) swReg.showNotification(title, opts).catch(() => {});
      else { try { new Notification(title, opts); } catch (e) { /* needs a service worker */ } }
    }
  }
  toast(fresh.length === 1 ? `⚠ ${fresh[0].title}` : `⚠ ${fresh.length} new spending alerts`);
}
let swReg = null;
function registerServiceWorker() {
  if (HAS_CLAUDE || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
}
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function setupNotifyButton() {
  const btn = $('#notify-btn');
  const supported = 'Notification' in window && !HAS_CLAUDE;
  const update = () => {
    if (!supported) {
      btn.textContent = 'Alerts: on this page';
      btn.onclick = () => toast(HAS_CLAUDE
        ? 'Alerts show at the top of this page. For phone notifications, run the self-hosted version and add it to your Home Screen.'
        : IS_IOS && !IS_STANDALONE ? 'On iPhone, tap Share → Add to Home Screen, open the app from there, then turn on alerts.'
        : "This browser can't show notifications. Alerts show at the top of the page.");
      return;
    }
    btn.textContent = Notification.permission === 'granted' ? 'Alerts on ✓' : Notification.permission === 'denied' ? 'Alerts blocked' : 'Enable alerts';
  };
  btn.addEventListener('click', async () => {
    if (!supported) return;
    if (Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) { /* ignore */ } }
    else if (Notification.permission === 'denied') toast('Alerts are blocked. Allow notifications for this site in your browser settings.');
    else toast("Alerts are on. You'll be notified when you near or pass a limit.");
    update();
  });
  update();
}

// ---------- tooltip & toast ----------
const tip = $('#tooltip');
function showTip(html, ev) {
  tip.innerHTML = html; tip.hidden = false;
  const pad = 14; const w = tip.offsetWidth, h = tip.offsetHeight;
  const touch = ev.pointerType && ev.pointerType !== 'mouse';
  // Under a finger, show the tip above the touch point so it isn't hidden.
  let x = touch ? ev.clientX - w / 2 : ev.clientX + pad;
  let y = touch ? ev.clientY - h - 28 : ev.clientY + pad;
  x = Math.min(Math.max(8, x), innerWidth - w - 8);
  if (!touch && x < ev.clientX && x + w > ev.clientX) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  if (y < 8) y = ev.clientY + 28;
  tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${y}px`;
}
let tipOwner = null;
const hideTip = () => { tip.hidden = true; tipOwner = null; };
// Mouse: hover. Touch: tap (or drag) to show, tap elsewhere to hide.
function hover(el, show, leave = hideTip) {
  el.addEventListener('pointermove', ev => { tipOwner = el; show(ev); });
  el.addEventListener('pointerdown', ev => { tipOwner = el; show(ev); });
  el.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') leave(); });
  el._leave = leave;
}
document.addEventListener('pointerdown', ev => {
  if (tipOwner && !tipOwner.contains(ev.target)) { const l = tipOwner._leave; hideTip(); if (l && l !== hideTip) l(); }
}, true);
addEventListener('scroll', () => { if (tipOwner) { const l = tipOwner._leave; hideTip(); if (l && l !== hideTip) l(); } }, { passive: true });

// In-page confirm dialog (browser confirm() is blocked inside claude.ai).
function ask(message, yes = 'OK', danger = false) {
  return new Promise(resolve => {
    const d = $('#dialog'); $('#dialog-msg').textContent = message;
    const y = $('#dialog-yes'); y.textContent = yes; y.classList.toggle('danger-solid', danger);
    d.hidden = false; y.focus();
    const done = v => { d.hidden = true; y.onclick = n.onclick = d.onclick = document.onkeydown = null; resolve(v); };
    const n = $('#dialog-no');
    y.onclick = () => done(true); n.onclick = () => done(false);
    d.onclick = e => { if (e.target === d) done(false); };
    document.onkeydown = e => { if (e.key === 'Escape') done(false); };
  });
}
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4500); }

// ---------- charts (plain SVG) ----------
function niceTicks(max, count = 4) {
  if (max <= 0) return [0, 1];
  let step = Math.pow(10, Math.floor(Math.log10(max / count)));
  for (const m of [1, 2, 2.5, 5, 10]) if (max / (step * m) <= count) { step *= m; break; }
  const ticks = []; for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}
const shortMoney = v => v >= 1000 ? `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(v)}`;
function barPath(x, y, w, h, r = 4) {
  if (w <= 0) return '';
  r = Math.min(r, w, h / 2);
  return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z`;
}

function renderCategoryChart(m) {
  const el = $('#category-chart');
  const s = monthStats(m);
  const rows = CAT_NAMES.map(c => ({ name: c, spent: s.cats[c] || 0, budget: Number(state.budgets.categories[c]) || 0 }))
    .filter(r => r.spent > 0).sort((a, b) => b.spent - a.spent);
  if (!rows.length) { el.innerHTML = '<p class="chart-empty">No spending recorded for this month.</p>'; return; }
  const W = Math.round(el.clientWidth) || 600; el._w = W;
  const narrow = W < 440;
  const labelW = narrow ? 108 : 132, valueW = narrow ? 84 : 120, rowH = narrow ? 36 : 32, barH = 16, top = 4;
  const plotW = W - labelW - valueW;
  const max = Math.max(...rows.map(r => Math.max(r.spent, r.budget))) || 1;
  const x = v => labelW + (v / max) * plotW;
  const H = top + rows.length * rowH + 4;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending by category for ${monthLabel(m)}">`;
  svg += `<line x1="${labelW}" x2="${labelW}" y1="0" y2="${H}" stroke="var(--axis)" stroke-width="1"/>`;
  rows.forEach((r, i) => {
    const y = top + i * rowH; const by = y + (rowH - barH) / 2;
    const over = r.budget > 0 && r.spent > r.budget;
    const near = !over && !FIXED.has(r.name) && r.budget > 0 && r.spent >= r.budget * (state.budgets.warnAt / 100);
    const fill = over ? 'var(--critical)' : 'var(--series-1)';
    svg += `<g class="cat-row" data-i="${i}">`;
    svg += `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>`;
    svg += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end">${esc(r.name)}</text>`;
    svg += `<path d="${barPath(labelW, by, x(r.spent) - labelW, barH)}" fill="${fill}"/>`;
    if (r.budget > 0) svg += `<line x1="${x(r.budget)}" x2="${x(r.budget)}" y1="${by - 4}" y2="${by + barH + 4}" stroke="var(--text-primary)" stroke-width="2"/>`;
    const lbl = narrow ? (r.budget > 0 ? `${shortMoney(r.spent)}/${shortMoney(r.budget)}` : shortMoney(r.spent))
      : r.budget > 0 ? `${money(r.spent, 0)} / ${money(r.budget, 0)}` : money(r.spent, 0);
    svg += `<text class="val" x="${Math.max(x(r.spent), r.budget ? x(r.budget) : 0) + 8}" y="${y + rowH / 2 + 4}">${over ? '⚠ ' : near ? '! ' : ''}${lbl}</text>`;
    svg += `</g>`;
  });
  svg += `</svg>`;
  el.innerHTML = svg + `<div class="legend"><span><i style="border-color:var(--series-1);border-top-width:8px"></i>Spent</span><span><i style="border-color:var(--critical);border-top-width:8px"></i>⚠ Over budget</span><span><i style="border-color:var(--text-primary);width:2px;height:12px;border-top:0;border-left:2px solid"></i>Budget</span></div>`;
  $$('.cat-row', el).forEach(g => {
    const r = rows[Number(g.dataset.i)];
    hover(g, ev => {
      const status = !r.budget ? 'No budget set' : r.spent > r.budget ? `⚠ ${money(r.spent - r.budget)} over budget` : `${money(r.budget - r.spent)} left (${pct(r.spent / r.budget * 100)} used)`;
      showTip(`<b>${esc(r.name)}</b>Spent ${money(r.spent)}${r.budget ? ` of ${money(r.budget)}` : ''}<br>${status}<br>${pct(r.spent / s.spent * 100)} of this month's spending`, ev);
    });
  });
}

function renderPaceChart(m) {
  const el = $('#pace-chart');
  const s = monthStats(m);
  if (!txIn(m).length) { el.innerHTML = '<p class="chart-empty">No spending recorded for this month.</p>'; return; }
  const daily = Array(s.dim + 1).fill(0);
  for (const t of txIn(m)) daily[Number(t.date.slice(8, 10))] += t.amount;
  const cum = []; let run = 0;
  for (let d = 1; d <= s.elapsed; d++) { run += daily[d]; cum[d] = run; }
  const W = Math.round(el.clientWidth) || 600; el._w = W;
  const narrow = W < 440;
  const H = narrow ? 220 : 260, L = 44, R = narrow ? 52 : 84, T = 12, B = 28;
  const yMax = niceTicks(Math.max(s.limit, run) * 1.05);
  const top = yMax[yMax.length - 1];
  const x = d => L + ((d - 1) / Math.max(1, s.dim - 1)) * (W - L - R);
  const y = v => T + (1 - v / top) * (H - T - B);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative spending in ${monthLabel(m)} compared with an even pace to the limit">`;
  for (const t of yMax) svg += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)" stroke-width="1"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${shortMoney(t)}</text>`;
  svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)" stroke-width="1"/>`;
  (narrow ? [1, 15, s.dim] : [1, 8, 15, 22, s.dim]).forEach(d => { svg += `<text x="${x(d)}" y="${H - 8}" text-anchor="middle">${monthLabel(m, true).split(' ')[0]} ${d}</text>`; });
  if (s.limit > 0) {
    svg += `<line x1="${x(1)}" y1="${y(s.limit / s.dim)}" x2="${x(s.dim)}" y2="${y(s.limit)}" stroke="var(--text-secondary)" stroke-width="2" stroke-dasharray="5 4"/>`;
    svg += `<text x="${x(s.dim) + 6}" y="${y(s.limit) + 4}">${narrow ? '' : 'Limit '}${shortMoney(s.limit)}</text>`;
  }
  const pts = []; for (let d = 1; d <= s.elapsed; d++) pts.push(`${x(d)},${y(cum[d])}`);
  const lineColor = s.limit && run > s.limit ? 'var(--critical)' : 'var(--series-1)';
  svg += `<polyline points="${pts.join(' ')}" fill="none" stroke="${lineColor}" stroke-width="2" stroke-linejoin="round"/>`;
  svg += `<circle cx="${x(s.elapsed)}" cy="${y(run)}" r="4.5" fill="${lineColor}" stroke="var(--surface-1)" stroke-width="2"/>`;
  const endLabelY = Math.abs(y(run) - y(s.limit)) < 14 ? y(run) + 16 : y(run) + 4;
  svg += `<text class="val" x="${x(s.elapsed) + 8}" y="${endLabelY}">${shortMoney(run)}</text>`;
  svg += `<line class="xhair" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--axis)" stroke-width="1" visibility="hidden"/>`;
  svg += `<circle class="xdot" r="4" fill="${lineColor}" stroke="var(--surface-1)" stroke-width="2" visibility="hidden"/>`;
  svg += `<rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>`;
  svg += `</svg>`;
  el.innerHTML = svg + `<div class="legend"><span><i style="border-color:${lineColor}"></i>Spent so far</span>${s.limit ? '<span><i class="dash" style="border-color:var(--text-secondary)"></i>Even pace to your limit</span>' : ''}</div>`;
  const svgEl = $('svg', el), hit = $('.hit', el), xh = $('.xhair', el), xd = $('.xdot', el);
  hover(hit, ev => {
    const box = svgEl.getBoundingClientRect(); const sx = (ev.clientX - box.left) * (W / box.width);
    const d = Math.min(s.elapsed, Math.max(1, Math.round((sx - L) / (W - L - R) * (s.dim - 1)) + 1));
    xh.setAttribute('x1', x(d)); xh.setAttribute('x2', x(d)); xh.setAttribute('visibility', 'visible');
    xd.setAttribute('cx', x(d)); xd.setAttribute('cy', y(cum[d])); xd.setAttribute('visibility', 'visible');
    const pace = s.limit * d / s.dim;
    const diff = cum[d] - pace;
    showTip(`<b>${dateLabel(`${m}-${String(d).padStart(2, '0')}`)}</b>Spent that day: ${money(daily[d])}<br>Month so far: ${money(cum[d])}${s.limit ? `<br>Even pace: ${money(pace)}<br>${diff > 0 ? `⚠ ${money(diff)} ahead of pace` : `${money(-diff)} under pace`}` : ''}`, ev);
  }, () => { hideTip(); xh.setAttribute('visibility', 'hidden'); xd.setAttribute('visibility', 'hidden'); });
}

function renderSavingsChart(st) {
  const el = $('#savings-chart');
  if (!st.snaps.length) { el.innerHTML = '<p class="chart-empty">Log your savings account balance below to start tracking.</p>'; return; }
  const W = Math.round(el.clientWidth) || 600; el._w = W;
  const narrow = W < 440;
  const H = narrow ? 210 : 240, L = 48, R = narrow ? 52 : 88, T = 12, B = 28;
  const t0 = new Date(st.snaps[0].date).getTime(), t1 = new Date(st.snaps[st.snaps.length - 1].date).getTime();
  const span = Math.max(1, t1 - t0);
  const x = iso => st.snaps.length === 1 ? (L + W - R) / 2 : L + ((new Date(iso).getTime() - t0) / span) * (W - L - R);
  const ticks = niceTicks(Math.max(st.goal, ...st.snaps.map(s => s.balance)) * 1.05);
  const top = ticks[ticks.length - 1];
  const y = v => T + (1 - v / top) * (H - T - B);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Savings account balance over time">`;
  for (const t of ticks) svg += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${shortMoney(t)}</text>`;
  svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--axis)"/>`;
  if (st.goal > 0) svg += `<line x1="${L}" x2="${W - R}" y1="${y(st.goal)}" y2="${y(st.goal)}" stroke="var(--text-secondary)" stroke-width="2" stroke-dasharray="5 4"/><text x="${W - R + 6}" y="${y(st.goal) + 4}">${narrow ? '' : 'Goal '}${shortMoney(st.goal)}</text>`;
  const labelIdx = new Set([0, st.snaps.length - 1]);
  [...labelIdx].forEach(i => { const sn = st.snaps[i]; svg += `<text x="${x(sn.date)}" y="${H - 8}" text-anchor="middle">${dateLabel(sn.date)}</text>`; });
  svg += `<polyline points="${st.snaps.map(sn => `${x(sn.date)},${y(sn.balance)}`).join(' ')}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round"/>`;
  st.snaps.forEach((sn, i) => { svg += `<circle class="pt" data-i="${i}" cx="${x(sn.date)}" cy="${y(sn.balance)}" r="4.5" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/><circle class="pt-hit" data-i="${i}" cx="${x(sn.date)}" cy="${y(sn.balance)}" r="14" fill="transparent"/>`; });
  const last = st.snaps[st.snaps.length - 1];
  const gap = Math.abs(y(last.balance) - y(st.goal)) < 14;
  svg += `<text class="val" x="${x(last.date) + 10}" y="${y(last.balance) + (gap ? 18 : 4)}">${shortMoney(last.balance)}</text></svg>`;
  el.innerHTML = svg + `<div class="legend"><span><i style="border-color:var(--series-1)"></i>Balance</span>${st.goal ? '<span><i class="dash" style="border-color:var(--text-secondary)"></i>Goal</span>' : ''}</div>`;
  $$('.pt-hit', el).forEach(c => {
    const i = Number(c.dataset.i); const sn = st.snaps[i]; const prev = st.snaps[i - 1];
    let armed = false;
    hover(c, ev => { showTip(`<b>${dateLabel(sn.date)}, ${sn.date.slice(0, 4)}</b>Balance ${money(sn.balance)}${prev ? `<br>${sn.balance >= prev.balance ? '+' : '−'}${money(Math.abs(sn.balance - prev.balance))} since ${dateLabel(prev.date)}` : ''}<br><span class="muted">Click, or tap twice, to remove</span>`, ev); });
    c.addEventListener('click', async ev => {
      // Mouse: one click. Touch: the first tap shows details, the second offers removal.
      if (ev.pointerType && ev.pointerType !== 'mouse' && !armed) { armed = true; setTimeout(() => { armed = false; }, 4000); return; }
      armed = false; hideTip();
      if (await ask(`Remove the ${money(sn.balance)} balance logged on ${dateLabel(sn.date)}, ${sn.date.slice(0, 4)}?`, 'Remove', true)) {
        state.savings.snapshots = state.savings.snapshots.filter(x => x !== sn); save(); renderAll();
      }
    });
  });
}

// ---------- rendering ----------
function tile(label, value, note, meter) {
  return `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div>${note ? `<div class="note">${note}</div>` : ''}${meter != null ? `<div class="meter"><span style="width:${Math.min(100, Math.max(0, meter.v))}%;background:${meter.c || 'var(--series-1)'}"></span></div>` : ''}</div>`;
}
function statusTag(level, text) {
  const icon = { good: '✓', warning: '!', serious: '!', critical: '⚠' }[level];
  return `<span class="status ${level}"><span class="dot" style="background:var(--${level})"></span>${icon} ${text}</span>`;
}

function renderOverview() {
  const m = selectedMonth; const s = monthStats(m); const st = savingsStats();
  $('#empty-state').hidden = state.transactions.length > 0;
  const left = s.limit - s.spent;
  const usedPct = s.limit ? s.spent / s.limit * 100 : 0;
  const lvl = s.spent > s.limit ? 'critical' : (s.isCurrent && s.projected > s.limit) || usedPct >= state.budgets.warnAt ? 'warning' : 'good';
  const tiles = [
    tile(`Spent in ${monthLabel(m)}`, money(s.spent, 0),
      s.limit ? `${statusTag(lvl, lvl === 'good' ? 'On track' : lvl === 'warning' ? 'Watch it' : 'Over limit')} · ${pct(usedPct)} of ${money(s.limit, 0)}` : 'No monthly limit set',
      s.limit ? { v: usedPct, c: `var(--${lvl === 'good' ? 'series-1' : lvl})` } : null),
    tile(left >= 0 ? 'Left to spend' : 'Over your limit', money(Math.abs(left), 0),
      s.isCurrent && left > 0 ? `${money(left / Math.max(1, s.dim - s.elapsed + 1))} a day for the ${s.dim - s.elapsed + 1} days left` : s.isCurrent ? 'Pause non-essential spending to recover' : 'Month closed'),
    tile(s.isCurrent ? 'Projected month total' : 'Month total', money(s.projected, 0),
      s.limit ? (s.projected > s.limit ? `⚠ ${money(s.projected - s.limit, 0)} over your limit` : `${money(s.limit - s.projected, 0)} under your limit`) : ''),
    tile('Savings balance', money(st.balance, 0),
      st.goal ? `${pct(st.balance / st.goal * 100)} of your ${money(st.goal, 0)} goal${st.streak ? ` · 🔥 ${st.streak}-month streak` : ''}` : '',
      st.goal ? { v: st.balance / st.goal * 100, c: 'var(--good)' } : null),
  ];
  $('#tiles').innerHTML = tiles.join('');
  renderCategoryChart(m);
  renderPaceChart(m);
  const cuts = computeCuts(m);
  $('#cuts').innerHTML = cuts.length
    ? cuts.map(c => `<li><strong>${esc(c.title)} <span class="save">save ~${money(c.save, 0)}/mo</span></strong><p>${esc(c.detail)}</p></li>`).join('')
    : `<li><strong>Nothing urgent to cut</strong><p>${state.transactions.length ? "You're inside your budgets. Consider moving what's left over into savings." : 'Add some transactions to get suggestions.'}</p></li>`;
  renderCoach();
}

function renderAlerts() {
  const alerts = computeAlerts(selectedMonth);
  const st = savingsStats();
  if (selectedMonth === CURRENT_MONTH && st.snaps.length && st.daysSinceUpdate > 14) alerts.push({ level: 'warning', key: 'savings-stale', title: `Your savings balance was last updated ${st.daysSinceUpdate} days ago`, body: 'Log your balance on the Savings tab to keep your streak and rewards current.' });
  const icon = { critical: '⚠', warning: '!', good: '✓' };
  $('#alerts').innerHTML = alerts.slice(0, 5).map(a => `<div class="alert ${a.level}"><span class="icon">${icon[a.level]}</span><div><strong>${esc(a.title)}</strong>${esc(a.body)}</div></div>`).join('')
    + (alerts.length > 5 ? `<p class="muted">+ ${alerts.length - 5} more alerts</p>` : '');
  if (selectedMonth === CURRENT_MONTH) notifyNew(alerts);
}

function renderTransactions() {
  const q = $('#tx-search').value.trim().toLowerCase();
  const cf = $('#tx-cat-filter').value;
  const list = txIn(selectedMonth).filter(t => (!q || t.desc.toLowerCase().includes(q)) && (!cf || t.category === cf))
    .sort((a, b) => b.date.localeCompare(a.date));
  const opts = c => CAT_NAMES.map(n => `<option${n === c ? ' selected' : ''}>${esc(n)}</option>`).join('');
  $('#tx-table tbody').innerHTML = list.length ? list.map(t => `<tr data-id="${esc(t.id)}">
      <td class="tx-date">${dateLabel(t.date)}</td><td class="tx-desc">${esc(t.desc)}</td>
      <td class="tx-catcell"><select class="tx-cat" aria-label="Category for ${esc(t.desc)}">${opts(t.category)}</select></td>
      <td class="num tx-amt">${money(t.amount)}</td>
      <td class="tx-act"><button class="icon-btn tx-del" title="Delete" aria-label="Delete ${esc(t.desc)}">×</button></td></tr>`).join('')
    : `<tr><td colspan="5" class="muted">No transactions in ${monthLabel(selectedMonth)}${q || cf ? ' match your filter' : ''}.</td></tr>`;
  if (list.length) $('#tx-table tbody').insertAdjacentHTML('beforeend', `<tr class="tx-total"><td colspan="3"><strong>Total (${list.length})</strong></td><td class="num"><strong>${money(sum(list.map(t => t.amount)))}</strong></td><td></td></tr>`);
}

function renderSavings() {
  const st = savingsStats(); const sv = state.savings;
  const thisMonth = st.savedThisMonth;
  const tiles = [
    tile('Balance', money(st.balance, 0), st.goal ? `${pct(st.balance / st.goal * 100)} of ${money(st.goal, 0)} goal` : '', st.goal ? { v: st.balance / st.goal * 100, c: 'var(--good)' } : null),
    tile('Saved this month', thisMonth == null ? '—' : money(thisMonth, 0), st.target ? (thisMonth == null ? 'Log a balance this month to track it' : thisMonth >= st.target ? statusTag('good', `Target of ${money(st.target, 0)} hit`) : `${money(st.target - thisMonth, 0)} to go to hit ${money(st.target, 0)}`) : '', st.target && thisMonth != null ? { v: thisMonth / st.target * 100, c: 'var(--good)' } : null),
    tile('Target streak', `🔥 ${st.streak} month${st.streak === 1 ? '' : 's'}`, st.streak ? 'Months in a row hitting your savings target' : 'Hit your monthly target to start a streak'),
    tile('Total saved since you started', money(st.totalSaved, 0), st.snaps.length > 1 ? `since ${dateLabel(st.snaps[0].date)}, ${st.snaps[0].date.slice(0, 4)}` : ''),
  ];
  $('#savings-tiles').innerHTML = tiles.join('');
  renderSavingsChart(st);

  const L = st.level;
  const prog = L.next ? (L.points - L.floor) / (L.next.at - L.floor) * 100 : 100;
  $('#level').innerHTML = `<div class="level-name">Level ${L.index}: ${L.name}</div>
    <div class="muted">${L.points} points${L.next ? ` · ${L.next.at - L.points} to ${L.next.name}` : ' · top level reached 🎉'}</div>
    <div class="meter"><span style="width:${prog}%;background:var(--good)"></span></div>
    <p class="muted" style="margin-top:8px">Earn points: 10 per $100 saved, 50 per month in your streak, 40 per month under budget, 25 per badge.</p>`;
  $('#badges').innerHTML = st.badges.map(b => `<li class="badge ${b.earned ? '' : 'locked'}"><span class="b-icon">${b.icon}</span><strong>${b.name}${b.earned ? ' ✓' : ''}</strong>${b.desc}</li>`).join('');

  const rewards = [...sv.rewards].sort((a, b) => a.threshold - b.threshold);
  $('#rewards').innerHTML = rewards.length ? rewards.map(r => {
    const done = st.balance >= r.threshold;
    return `<li><div class="r-top"><strong>${done ? '🎁 Unlocked: ' : ''}${esc(r.label)}</strong><button class="icon-btn rw-del" data-id="${r.id}" aria-label="Remove reward">×</button></div>
      <div class="muted">${done ? `You reached ${money(r.threshold, 0)}. Enjoy it, you earned it!` : `${money(r.threshold - st.balance, 0)} to go (at ${money(r.threshold, 0)})${st.avgSaved > 0 ? `, about ${Math.ceil((r.threshold - st.balance) / st.avgSaved)} month(s) at your current pace` : ''}`}</div>
      <div class="meter"><span style="width:${Math.min(100, st.balance / r.threshold * 100)}%;background:var(--good)"></span></div></li>`;
  }).join('') : '<li class="muted">No rewards yet. Add one below.</li>';

  const nudges = [];
  const monthly = st.target || st.avgSaved || 200;
  const apy = Number(sv.apy) || 0;
  if (!st.snaps.length) nudges.push('Start by logging your savings account balance. Every update builds your streak and unlocks badges.');
  else {
    if (st.daysSinceUpdate != null && st.daysSinceUpdate > 14) nudges.push(`⏰ It's been ${st.daysSinceUpdate} days since you logged your balance. Update it to keep your points current.`);
    if (thisMonth != null && st.target && thisMonth >= st.target) nudges.push(`🎉 You've hit this month's target of ${money(st.target, 0)}. Anything extra you save this month is a bonus. Can you add another ${money(Math.max(25, Math.round(st.target * 0.1 / 5) * 5), 0)}?`);
    else if (st.target) nudges.push(`💪 Save ${money(Math.max(0, st.target - (thisMonth || 0)), 0)} more this month to hit your target${st.streak ? ` and stretch your streak to ${st.streak + 1} months` : ' and start a streak'}.`);
    const s = monthStats(CURRENT_MONTH);
    if (s.limit && s.projected < s.limit) nudges.push(`💡 You're on pace to finish ${money(s.limit - s.projected, 0)} under your spending limit. Move half of that (${money((s.limit - s.projected) / 2, 0)}) into savings now, before it gets spent.`);
    if (st.goal > st.balance && monthly > 0) {
      const months = Math.ceil((st.goal - st.balance) / monthly);
      nudges.push(`🎯 At ${money(monthly, 0)}/month you'll reach your ${money(st.goal, 0)} goal in about ${months} month${months === 1 ? '' : 's'}. Adding $100/month would get you there ${Math.max(0, months - Math.ceil((st.goal - st.balance) / (monthly + 100)))} month(s) sooner.`);
    }
    nudges.push(`📈 Keep saving ${money(monthly, 0)}/month${apy ? ` at ${apy}% APY` : ''} and you'll have <strong>${money(futureValue(st.balance, monthly, apy, 1), 0)}</strong> in a year and <strong>${money(futureValue(st.balance, monthly, apy, 5), 0)}</strong> in five years.`);
    const nextBadge = st.badges.find(b => !b.earned);
    if (nextBadge) nudges.push(`${nextBadge.icon} Next badge: <strong>${nextBadge.name}</strong>: ${nextBadge.desc.toLowerCase()}.`);
  }
  $('#savings-nudges').innerHTML = nudges.map(n => `<p>${n}</p>`).join('');
}

function renderSettings() {
  const b = state.budgets; const f = $('#budget-form');
  f.monthlyLimit.value = b.monthlyLimit; f.warnAt.value = b.warnAt;
  $('#category-budgets').innerHTML = CAT_NAMES.map(c => `<label>${esc(c)} <input type="number" min="0" step="1" data-cat="${esc(c)}" value="${Number(b.categories[c]) || 0}"></label>`).join('');
  const sf = $('#savings-form'); sf.goal.value = state.savings.goal; sf.monthlyTarget.value = state.savings.monthlyTarget; sf.apy.value = state.savings.apy;
}

function renderMonthSelect() {
  const sel = $('#month-select');
  sel.innerHTML = monthsWithData().map(m => `<option value="${m}"${m === selectedMonth ? ' selected' : ''}>${monthLabel(m, true)}${m === CURRENT_MONTH ? ' (now)' : ''}</option>`).join('');
}

function renderAll() {
  renderMonthSelect(); renderAlerts(); renderOverview(); renderTransactions(); renderSavings(); renderSettings();
}

// ---------- AI coach ----------
function buildSummary() {
  const m = selectedMonth; const s = monthStats(m); const { avg } = prevAverages(m); const st = savingsStats();
  return {
    month: monthLabel(m), today: TODAY, is_current_month: s.isCurrent, days_elapsed: s.elapsed, days_in_month: s.dim,
    monthly_limit: s.limit, spent_so_far: round2(s.spent), projected_month_total: round2(s.projected),
    categories: CAT_NAMES.filter(c => s.cats[c] || state.budgets.categories[c]).map(c => ({ name: c, essential: isEssential(c), spent: round2(s.cats[c] || 0), budget: Number(state.budgets.categories[c]) || 0, avg_previous_3_months: round2(avg[c] || 0) })),
    suggested_cuts: computeCuts(m).map(c => ({ title: c.title, monthly_saving: round2(c.save) })),
    recurring_charges: detectSubscriptions().map(x => ({ name: x.name, monthly: x.amount })),
    frequent_small_purchases: frequentSmall(m),
    savings: { balance: st.balance, goal: st.goal, monthly_target: st.target, apy_percent: Number(state.savings.apy) || 0, saved_this_month: st.savedThisMonth, average_saved_per_month: round2(st.avgSaved), streak_months: st.streak, level: st.level.name, rewards: state.savings.rewards.map(r => ({ at: r.threshold, reward: r.label })) },
  };
}

function localCoach(question) {
  const m = selectedMonth; const s = monthStats(m); const st = savingsStats(); const cuts = computeCuts(m);
  const lines = [];
  if (question) lines.push(`_The built-in coach can't answer free-form questions. Run the app with Claude connected (see the README) to ask anything. Here's your current plan:_`, '');
  lines.push('### Where you stand');
  if (s.limit) lines.push(`- You've spent **${money(s.spent, 0)}** of your **${money(s.limit, 0)}** limit (${pct(s.spent / s.limit * 100)}).` + (s.isCurrent ? ` At this pace you'll finish around **${money(s.projected, 0)}**.` : ''));
  const top = CAT_NAMES.filter(c => !isEssential(c)).map(c => [c, s.cats[c] || 0]).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] > 0) lines.push(`- Your biggest flexible category is **${top[0]}** at ${money(top[1], 0)}.`);
  lines.push('', '### Top ways to save');
  if (cuts.length) cuts.slice(0, 3).forEach(c => lines.push(`- **${c.title}** (save ~${money(c.save, 0)}/mo): ${TACTICS[c.category] || c.detail}`));
  else lines.push('- You\'re within budget everywhere. Lock that in by moving leftover money to savings early in the month.');
  const total = sum(cuts.slice(0, 3).map(c => c.save));
  lines.push('', '### Your savings');
  if (st.snaps.length) {
    lines.push(`- Balance **${money(st.balance, 0)}**${st.goal ? `, ${pct(st.balance / st.goal * 100)} of your ${money(st.goal, 0)} goal` : ''}.${st.streak ? ` You're on a **${st.streak}-month streak** 🔥` : ''}`);
    if (total > 0) lines.push(`- If you redirect the **${money(total, 0)}/mo** from the cuts above into savings, that's **${money(futureValue(0, total, state.savings.apy, 1), 0)}** extra in a year and **${money(futureValue(0, total, state.savings.apy, 5), 0)}** in five.`);
  } else lines.push('- Log your savings balance on the Savings tab so I can track your progress and rewards.');
  lines.push('', '### This week');
  lines.push(`- ${cuts[0] ? (TACTICS[cuts[0].category] || 'Pick one cut above and start today.') : 'Set up an automatic transfer to savings on payday, so you save first and spend what\'s left.'}`);
  return lines.join('\n');
}

function mdToHtml(md) {
  const out = []; let list = null;
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)_(.+?)_(?=\W|$)/g, '$1<em>$2</em>').replace(/`(.+?)`/g, '<code>$1</code>');
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) { if (!list) { list = []; } list.push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) out.push(`<h3>${inline(h[2])}</h3>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return out.join('');
}

function renderCoach() {
  const out = $('#coach-output'); const src = $('#coach-source');
  const c = state.coach;
  if (c && c.month === selectedMonth && c.source === 'claude') {
    out.innerHTML = mdToHtml(c.text) + `<p class="muted">Claude's advice from ${new Date(c.at).toLocaleString()}.${c.question ? ` You asked: “${esc(c.question)}”` : ''}</p>`;
    src.textContent = 'Claude';
  } else {
    out.innerHTML = mdToHtml(localCoach());
    src.textContent = aiEnabled ? 'Built-in tips · Claude ready' : 'Built-in tips';
  }
  $('#coach-refresh').textContent = aiEnabled ? 'Get advice from Claude' : 'Refresh tips';
}

const COACH_PROMPT = `You are a friendly, direct personal finance coach inside a spending dashboard. Below is a JSON summary of the user's spending this month (by category, with budgets), recent trends, likely subscriptions, frequent small purchases and their savings account history.
Give concrete, numbers-based advice that fits their data:
- Name the 2-3 categories where cutting back would save the most, with a realistic monthly dollar target for each and a specific tactic.
- Point out subscriptions or habits worth reviewing.
- Comment on savings progress: celebrate wins, show the next milestone, and show what extra saving would add up to over 1 and 5 years.
- End with one small action they can take this week.
Use short markdown sections with ### headings and bullet points, under 350 words. Use only the numbers in the summary; don't invent transactions. You are not a licensed financial adviser; don't recommend specific investments.`;
let sampleFn = null;

async function askCoach(question) {
  const out = $('#coach-output');
  if (!aiEnabled) { out.innerHTML = mdToHtml(localCoach(question)); return; }
  const buttons = $$('#coach-form button, #coach-refresh'); buttons.forEach(b => { b.disabled = true; });
  out.innerHTML = '<p class="loading">Claude is looking over your numbers…</p>';
  if (sampleFn) {
    try {
      const input = `${COACH_PROMPT}\n\nMy finances (JSON):\n${JSON.stringify(buildSummary())}\n\n${question ? `My question: ${question}` : 'How can I cut my spending and keep growing my savings?'}`;
      const r = await sampleFn(input, { modelTier: 'default', cache: false, onText: ({ text }) => { if (text) out.innerHTML = mdToHtml(text); } });
      state.coach = { month: selectedMonth, text: r.text + (r.truncated ? '\n\n_(Response was cut short.)_' : ''), source: 'claude', at: Date.now(), question: question || '' };
      save(); renderCoach();
    } catch (e) {
      const why = e && e.code === 'rate_limited' ? "You've asked Claude a lot just now. Try again in a minute."
        : e && e.code === 'not_granted' ? 'Claude access was not allowed for this page, so these are built-in tips.'
        : "Couldn't reach Claude, so these are built-in tips.";
      if (e && e.code === 'not_granted') { aiEnabled = false; sampleFn = null; }
      out.innerHTML = mdToHtml(localCoach(question)) + `<p class="muted">${esc(why)}</p>`;
    } finally { buttons.forEach(b => { b.disabled = false; }); }
    return;
  }
  try {
    const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: buildSummary(), question }) });
    const data = await res.json();
    if (data.source === 'claude') {
      state.coach = { month: selectedMonth, text: data.text, source: 'claude', at: Date.now(), question: question || '' }; save(); renderCoach();
    } else {
      out.innerHTML = mdToHtml(localCoach(question)) + `<p class="muted">${esc(data.error || 'Claude is not configured on the server, so these are built-in tips.')}</p>`;
    }
  } catch (e) {
    out.innerHTML = mdToHtml(localCoach(question)) + '<p class="muted">Could not reach the server, so these are built-in tips.</p>';
  } finally { buttons.forEach(b => { b.disabled = false; }); }
}

async function detectAI() {
  if (HAS_CLAUDE) {
    try { sampleFn = await claude.use('sample'); } catch (e) { sampleFn = null; }
    aiEnabled = !!sampleFn; return;
  }
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (res.ok) aiEnabled = !!(await res.json()).ai_enabled;
  } catch (e) { aiEnabled = false; }
}

// ---------- CSV import ----------
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
function parseDate(s) {
  s = String(s).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  const d = new Date(s); return isNaN(d) ? null : localISO(d);
}
function parseAmount(s) {
  if (s == null) return NaN; s = String(s).trim(); if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s) || s.includes('-');
  const n = parseFloat(s.replace(/[^0-9.]/g, ''));
  return isNaN(n) ? NaN : neg ? -n : n;
}
function importCSV(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { added: 0, skipped: 0, error: 'The file looks empty.' };
  const head = rows[0].map(h => h.trim().toLowerCase());
  const find = (...names) => head.findIndex(h => names.some(n => h === n || h.includes(n)));
  const iDate = find('transaction date', 'posted date', 'date');
  const iDesc = find('description', 'merchant', 'payee', 'name', 'memo', 'details');
  const iAmt = head.findIndex(h => h === 'amount' || h.includes('amount'));
  const iDebit = find('debit', 'withdrawal'); const iCredit = find('credit', 'deposit');
  const iType = head.findIndex(h => h === 'type' || h === 'transaction type');
  if (iDate < 0 || iDesc < 0 || (iAmt < 0 && iDebit < 0)) return { added: 0, skipped: 0, error: `Couldn't find date, description and amount columns. Found: ${rows[0].join(', ')}` };
  const body = rows.slice(1);
  let spendNegative = false;
  if (iAmt >= 0 && iDebit < 0) {
    const vals = body.map(r => parseAmount(r[iAmt])).filter(v => !isNaN(v) && v !== 0);
    spendNegative = vals.filter(v => v < 0).length >= vals.filter(v => v > 0).length;
  }
  const existing = new Set(state.transactions.map(t => `${t.date}|${t.desc}|${t.amount}`));
  let added = 0, skipped = 0;
  for (const r of body) {
    const date = parseDate(r[iDate]); const desc = (r[iDesc] || '').trim();
    let amount;
    if (iDebit >= 0) { amount = Math.abs(parseAmount(r[iDebit])); if (isNaN(amount) || !amount) { skipped++; continue; } }
    else { const v = parseAmount(r[iAmt]); if (isNaN(v) || !v || (spendNegative ? v > 0 : v < 0)) { skipped++; continue; } amount = Math.abs(v); }
    if (iType >= 0 && /credit|deposit/i.test(r[iType] || '') && iDebit < 0 && !spendNegative) { skipped++; continue; }
    if (!date || !desc || INCOME_RE.test(desc)) { skipped++; continue; }
    amount = round2(amount);
    const k = `${date}|${desc}|${amount}`;
    if (existing.has(k)) { skipped++; continue; }
    existing.add(k);
    state.transactions.push({ id: uid(), date, desc, amount, category: categorize(desc), auto: true });
    added++;
  }
  return { added, skipped };
}

// ---------- demo data ----------
function loadDemo() {
  let seed = 42; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const between = (a, b) => round2(a + rnd() * (b - a));
  const tx = [];
  const add = (date, desc, amount) => tx.push({ id: uid(), date, desc, amount: round2(amount), category: categorize(desc), auto: true });
  const months = [shiftMonth(CURRENT_MONTH, -3), shiftMonth(CURRENT_MONTH, -2), shiftMonth(CURRENT_MONTH, -1), CURRENT_MONTH];
  months.forEach((m, mi) => {
    const last = m === CURRENT_MONTH ? Number(TODAY.slice(8, 10)) : daysInMonth(m);
    const day = d => `${m}-${String(Math.min(d, last)).padStart(2, '0')}`;
    const within = d => d <= last;
    const heat = mi === 3 ? 1.35 : 0.8; // this month runs hot to show alerts
    if (within(1)) add(day(1), 'Rent - Parkview Apartments', 1650);
    if (within(5)) add(day(5), 'Verizon Wireless phone bill', 65);
    if (within(9)) add(day(9), 'Xfinity Internet', 79.99);
    if (within(14)) add(day(14), 'PG&E Electric', between(70, 110));
    if (within(3)) add(day(3), 'Netflix.com', 15.49);
    if (within(7)) add(day(7), 'Spotify USA', 11.99);
    if (within(12)) add(day(12), 'Disney Plus', 13.99);
    if (within(2)) add(day(2), 'Planet Fitness gym', 24.99);
    if (within(18)) add(day(18), 'Adobe Creative Cloud subscription', 22.99);
    for (let d = 2; d <= last; d += 7) add(day(d), ['Trader Joe\'s', 'Safeway', 'Whole Foods Market', 'Costco Wholesale'][Math.floor(rnd() * 4)], between(55, 125));
    const coffees = Math.round(last / 31 * 14 * heat);
    for (let i = 0; i < coffees; i++) add(day(1 + Math.floor(rnd() * last)), 'Starbucks #4821', between(5.2, 8.9));
    const meals = Math.round(last / 31 * 9 * heat);
    for (let i = 0; i < meals; i++) add(day(1 + Math.floor(rnd() * last)), ['Chipotle Mexican Grill', 'DoorDash order', 'Uber Eats order', 'Sushi Ran', 'Shake Shack', 'Local Pizza Kitchen'][Math.floor(rnd() * 6)], between(14, 58) * heat);
    const rides = Math.round(last / 31 * 6);
    for (let i = 0; i < rides; i++) add(day(1 + Math.floor(rnd() * last)), rnd() > 0.5 ? 'Uber trip' : 'Lyft ride', between(11, 32));
    for (let d = 6; d <= last; d += 9) add(day(d), 'Shell gas station', between(38, 56));
    const shops = Math.round(last / 31 * (mi === 3 ? 6 : 4));
    for (let i = 0; i < shops; i++) add(day(1 + Math.floor(rnd() * last)), ['Amazon.com order', 'Target store', 'Best Buy', 'Nike online'][Math.floor(rnd() * 4)], between(18, 95));
    if (within(20)) add(day(20), ['AMC Theatres', 'Ticketmaster concert', 'Steam games'][mi % 3], between(25, 70));
    if (within(16)) add(day(16), 'CVS Pharmacy', between(12, 35));
    if (within(23) && mi % 2 === 0) add(day(23), 'Great Clips barber', 28);
  });
  state = defaultState();
  state.transactions = tx;
  const snaps = []; let bal = 4200;
  months.forEach((m, i) => {
    if (i === 0) snaps.push({ date: `${shiftMonth(m, -1)}-28`, balance: bal });
    const last = m === CURRENT_MONTH ? Number(TODAY.slice(8, 10)) : 28;
    bal += [520, 610, 540, 300][i];
    snaps.push({ date: `${m}-${String(Math.min(last, 28)).padStart(2, '0')}`, balance: bal });
  });
  state.savings = { snapshots: snaps, goal: 10000, monthlyTarget: 500, apy: 4.1, rewards: [{ id: uid(), threshold: 5000, label: 'Nice dinner out' }, { id: uid(), threshold: 7500, label: 'Weekend trip to the coast' }, { id: uid(), threshold: 10000, label: 'New noise-cancelling headphones' }] };
  save(); selectedMonth = CURRENT_MONTH; renderAll(); toast('Demo data loaded. Explore, then delete it from Budgets & settings.');
}

// ---------- events ----------
function bind() {
  $$('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.goto)));
  $('#month-select').addEventListener('change', e => { selectedMonth = e.target.value; renderAll(); });
  $('#demo-btn').addEventListener('click', loadDemo);
  $('#demo-btn-2').addEventListener('click', async () => { if (!state.transactions.length || await ask('Replace all your data with demo data? This cannot be undone.', 'Replace', true)) loadDemo(); });

  const catSel = $('#tx-form select[name=category]');
  catSel.insertAdjacentHTML('beforeend', CAT_NAMES.map(c => `<option>${esc(c)}</option>`).join(''));
  $('#tx-cat-filter').insertAdjacentHTML('beforeend', CAT_NAMES.map(c => `<option>${esc(c)}</option>`).join(''));
  $('#tx-form').date.value = TODAY; $('#snapshot-form').date.value = TODAY;

  $('#tx-form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    const desc = f.desc.value.trim(); const amount = round2(Number(f.amount.value));
    if (!desc || !(amount > 0)) return;
    const category = f.category.value || categorize(desc);
    if (f.category.value) state.rules[merchantKey(desc)] = category;
    state.transactions.push({ id: uid(), date: f.date.value, desc, amount, category, auto: !f.category.value });
    save(); selectedMonth = monthOf(f.date.value);
    f.desc.value = ''; f.amount.value = ''; f.category.value = '';
    renderAll(); toast(`Added ${money(amount)} at ${desc} → ${category}`);
  });
  $('#tx-table').addEventListener('change', e => {
    if (!e.target.classList.contains('tx-cat')) return;
    const id = e.target.closest('tr').dataset.id; const t = state.transactions.find(x => x.id === id); if (!t) return;
    const key = merchantKey(t.desc); const cat = e.target.value;
    t.category = cat; t.auto = false; state.rules[key] = cat;
    let n = 0; for (const o of state.transactions) if (o !== t && o.auto && merchantKey(o.desc) === key && o.category !== cat) { o.category = cat; n++; }
    save(); renderAll(); toast(`Got it: “${key}” is now ${cat}${n ? ` (updated ${n} similar)` : ''}.`);
  });
  $('#tx-table').addEventListener('click', e => {
    if (!e.target.classList.contains('tx-del')) return;
    const id = e.target.closest('tr').dataset.id; state.transactions = state.transactions.filter(x => x.id !== id); save(); renderAll();
  });
  $('#tx-search').addEventListener('input', renderTransactions);
  $('#tx-cat-filter').addEventListener('change', renderTransactions);
  $('#csv-input').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    const r = importCSV(await file.text()); e.target.value = '';
    $('#import-result').textContent = r.error || `Imported ${r.added} transactions, skipped ${r.skipped} (income, transfers, duplicates or unreadable rows).`;
    if (r.added) { save(); const latest = state.transactions.map(t => t.date).sort().pop(); selectedMonth = monthOf(latest); renderAll(); }
  });

  $('#snapshot-form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target; const before = savingsStats();
    const snap = { date: f.date.value, balance: round2(Number(f.balance.value)) };
    state.savings.snapshots = state.savings.snapshots.filter(s => s.date !== snap.date).concat(snap);
    save(); f.balance.value = ''; renderAll();
    const after = savingsStats();
    const newBadges = after.badges.filter((b, i) => b.earned && !before.badges[i].earned);
    const newRewards = state.savings.rewards.filter(r => after.balance >= r.threshold && before.balance < r.threshold);
    if (newRewards.length) toast(`🎁 Reward unlocked: ${newRewards[0].label}!`);
    else if (newBadges.length) toast(`${newBadges[0].icon} Badge earned: ${newBadges[0].name}!`);
    else if (after.level.index > before.level.index) toast(`⬆ Level up! You're now a ${after.level.name}.`);
    else toast(snap.balance >= before.balance ? `Balance logged. +${money(snap.balance - before.balance)} since last time. Keep it up!` : 'Balance logged.');
  });
  $('#reward-form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    state.savings.rewards.push({ id: uid(), threshold: Number(f.threshold.value), label: f.label.value.trim() });
    f.threshold.value = ''; f.label.value = ''; save(); renderSavings();
  });
  $('#rewards').addEventListener('click', e => {
    if (!e.target.classList.contains('rw-del')) return;
    state.savings.rewards = state.savings.rewards.filter(r => r.id !== e.target.dataset.id); save(); renderSavings();
  });

  $('#budget-form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    state.budgets.monthlyLimit = Number(f.monthlyLimit.value) || 0;
    state.budgets.warnAt = Math.min(100, Math.max(10, Number(f.warnAt.value) || 80));
    $$('#category-budgets input').forEach(i => { state.budgets.categories[i.dataset.cat] = Number(i.value) || 0; });
    const catTotal = sum(Object.values(state.budgets.categories));
    save(); renderAll();
    toast(catTotal > state.budgets.monthlyLimit && state.budgets.monthlyLimit ? `Saved. Your category limits add up to ${money(catTotal, 0)}, more than your ${money(state.budgets.monthlyLimit, 0)} overall limit.` : 'Limits saved.');
  });
  $('#savings-form').addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    state.savings.goal = Number(f.goal.value) || 0; state.savings.monthlyTarget = Number(f.monthlyTarget.value) || 0; state.savings.apy = Number(f.apy.value) || 0;
    save(); renderAll(); toast('Savings goals saved.');
  });
  $('#export-btn').addEventListener('click', async () => {
    const filename = `spending-tracker-backup-${TODAY}.json`; const json = JSON.stringify(state, null, 2);
    if (HAS_CLAUDE) {
      const dl = await claude.use('downloads');
      if (!dl) { toast("Backups can't be downloaded here. Open the page in a browser on a computer."); return; }
      try { await dl.save({ filename, data: json }); toast('Backup saved.'); }
      catch (e) { if (e && e.code !== 'declined') toast(e && e.code === 'host_unavailable' ? 'This app cannot save files. Open the page in a browser to back up.' : 'The backup could not be saved.'); }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
  });
  $('#restore-input').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.transactions)) throw new Error('bad');
      state = normalize(data); save(); renderAll(); toast('Backup restored.');
    } catch (err) { toast("That file isn't a spending tracker backup."); }
    e.target.value = '';
  });
  $('#reset-btn').addEventListener('click', async () => {
    if (!await ask(`Delete all transactions, budgets and savings history${cloud.db ? ' from this page on every device' : ' from this browser'}? Download a backup first if you might want it.`, 'Delete everything', true)) return;
    state = defaultState(); save(); selectedMonth = CURRENT_MONTH; renderAll(); toast('All data deleted.');
  });

  $('#coach-form').addEventListener('submit', e => { e.preventDefault(); const q = $('#coach-q').value.trim(); if (q) { askCoach(q); $('#coach-q').value = ''; } });
  $('#coach-refresh').addEventListener('click', () => askCoach(''));
}

function switchTab(name) {
  $$('.tab').forEach(t => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  hideTip();
  scrollTo({ top: 0 });
}

// ---------- phones & foldables ----------
// Charts are drawn at their real pixel width, so they redraw when their box changes
// size: rotating, folding or unfolding an iPhone Duo, or resizing a window.
const chartRO = new ResizeObserver(entries => {
  for (const e of entries) {
    const el = e.target; const w = Math.round(e.contentRect.width);
    if (!w || el._w === w) continue;
    if (el.id === 'category-chart') renderCategoryChart(selectedMonth);
    else if (el.id === 'pace-chart') renderPaceChart(selectedMonth);
    else renderSavingsChart(savingsStats());
  }
});
['#category-chart', '#pace-chart', '#savings-chart'].forEach(sel => chartRO.observe($(sel)));

// Keep your place across a fold or unfold: remember the card at the top of the
// screen, and bring it back to the top after the layout changes width.
let anchor = null; let lastWidth = innerWidth; let restoring = false;
function trackAnchor() {
  if (restoring) return;
  for (const c of $$('.panel.active .card, .panel.active .tiles')) {
    const r = c.getBoundingClientRect();
    if (r.bottom > 90) { anchor = { el: c, off: Math.max(0, r.top) }; return; }
  }
}
addEventListener('scroll', trackAnchor, { passive: true });
addEventListener('resize', () => {
  if (Math.abs(innerWidth - lastWidth) < 80) return;
  lastWidth = innerWidth;
  const a = anchor; if (!a || !a.el.isConnected || scrollY < 40) return;
  restoring = true;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    scrollTo({ top: a.el.getBoundingClientRect().top + scrollY - Math.min(a.off, 96) });
    setTimeout(() => { restoring = false; trackAnchor(); }, 50);
  }));
});

// ---------- start ----------
bind();
setupNotifyButton();
registerServiceWorker();
renderAll();
trackAnchor();
detectAI().then(renderCoach);
connectCloud();
// Re-check limits every 30 minutes for a tab left open.
setInterval(renderAlerts, 30 * 60 * 1000);

// exposed for tests
window.__tracker = { categorize, importCSV, parseCSV, computeCuts, computeAlerts, savingsStats, merchantKey, getState: () => state };
})();
