// Alle Geldbeträge sind ganze Cent, damit keine Rundungsfehler entstehen.

// "1.234,50", "1234.5", "1.234" -> Cent. Ungültig -> null, leer -> 0.
export function parseMoney(text) {
  let s = String(text ?? '').replace(/[€\s]/g, '');
  if (!s) return 0;
  if (s.includes(',')) {
    if (!/^(\d+|\d{1,3}(\.\d{3})+),\d{0,2}$/.test(s)) return null;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

// "8,5" oder "8:30" -> Minuten. Ungültig oder über 24 Stunden -> null.
export function parseHours(text) {
  const s = String(text ?? '').trim();
  const c = s.match(/^(\d{1,2}):([0-5]\d)$/);
  const minutes = c ? c[1] * 60 + +c[2] : /^\d{1,2}([.,]\d{0,2})?$/.test(s) ? Math.round(Number(s.replace(',', '.')) * 60) : null;
  return minutes !== null && minutes <= 1440 ? minutes : null;
}

// Fix im Betrieb: 8 % vom Umsatz nach Abzügen oder 15 € pro Stunde.
export const RATE = 8;
export const WAGE = 1500;
export const wage = minutes => Math.round(minutes * WAGE / 60);
export const commission = base => Math.round(base * RATE / 100);

export const entryBase = e => e.umsatz - e.storno - e.getraenke - e.essen;

// Alle, die an dem Tag da waren: wer selbst etwas eingetragen hat und wer für den Tag angetippt ist.
// days: [{date, crew}]. Ältere Einträge ohne Tagesliste haben die Mitarbeitenden noch selbst in „team“.
export function dayCrew(entries, date, days = []) {
  const own = entries.filter(e => e.date === date), info = days.find(d => d.date === date);
  return [...new Set([...own.map(e => e.member), ...(info ? info.crew : own.flatMap(e => e.team ?? []))])];
}
// Was die Schicht einbringt, ungerundet in Cent.
export const earning = e => e.minutes ? e.minutes * WAGE / 60 : entryBase(e) * RATE / 100;

// calculated = was die Firma an diese Person auszahlen müsste (läuft über ihren Namen)
// claim = was ihr zusteht, wenn alles vom selben Tag zusammenkommt und durch alle Anwesenden geteilt wird
// members: [{id,name}], entries: Schichten des Monats (Umsatz oder {minutes}), payouts: {memberId: Cent}
export function monthResult(members, entries, payouts = {}, days = []) {
  const crews = Object.fromEntries([...new Set(entries.map(e => e.date))].map(d => [d, dayCrew(entries, d, days)]));
  const rows = members.map(m => {
    const own = entries.filter(e => e.member === m.id);
    const base = own.reduce((sum, e) => sum + (e.minutes ? 0 : entryBase(e)), 0);
    const minutes = own.reduce((sum, e) => sum + (e.minutes ?? 0), 0);
    const joined = entries.filter(e => crews[e.date].includes(m.id));
    const claim = joined.reduce((sum, e) => sum + earning(e) / crews[e.date].length, 0);
    return { ...m, own: own.length, days: new Set(joined.map(e => e.date)).size, claim, base, minutes, calculated: commission(base) + wage(minutes), actual: payouts[m.id] ?? null };
  });
  const sum = get => rows.reduce((s, r) => s + get(r), 0);
  const started = rows.some(r => r.actual !== null);
  const missing = rows.filter(r => r.own && r.actual === null);
  const complete = started && !missing.length;
  const expected = sum(r => r.calculated);
  const pool = complete ? sum(r => r.actual ?? 0) : expected;

  const total = sum(r => r.claim);
  const part = r => total ? Math.floor(pool * r.claim / total + 1e-6) : 0;
  let rest = pool - sum(part);
  for (const r of rows) {
    r.share = part(r) + (r.claim && rest-- > 0 ? 1 : 0);
    r.diff = complete && total ? r.share - (r.actual ?? 0) : 0; // positiv = bekommt noch Geld
    r.delta = complete ? (r.actual ?? 0) - r.calculated : 0; // Ist minus Soll
    r.revenueGap = Math.round(r.delta * 100 / RATE); // so viel Umsatz steckt hinter der Differenz
    r.minutesGap = Math.round(r.delta * 60 / WAGE);
  }
  return { rows, pool, expected, started, missing, complete, solvable: total > 0, transfers: settle(rows) };
}

function settle(rows) {
  const give = rows.filter(r => r.diff < 0).map(r => ({ id: r.id, left: -r.diff })).sort((a, b) => b.left - a.left);
  const get = rows.filter(r => r.diff > 0).map(r => ({ id: r.id, left: r.diff })).sort((a, b) => b.left - a.left);
  const out = [];
  while (give.length && get.length) {
    const amount = Math.min(give[0].left, get[0].left);
    out.push({ from: give[0].id, to: get[0].id, amount });
    give[0].left -= amount;
    get[0].left -= amount;
    if (!give[0].left) give.shift();
    if (!get[0].left) get.shift();
  }
  return out;
}
