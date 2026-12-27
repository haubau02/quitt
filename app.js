import { parseMoney, parseHours, entryBase, dayCrew, earning, wage, monthResult, RATE, WAGE } from './calc.js';
import * as store from './store.js';
import { readReceipt, findMember } from './receipt.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const euro = c => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const plain = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 });
const clock = m => `${Math.floor(m / 60)}:${pad(m % 60)}`;
const hoursText = m => clock(m) + ' Std.';
const uid = p => p + [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const day = d => new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });

let items = [], tab = 'entry', month = today().slice(0, 7), editing = null, toastTimer, dirty = false, kind = 'revenue', person = '', backTo = 'entry';
let me = localStorage.getItem('quitt-ich') || '';
const form = $('#entry'), f = form.elements;

const of = kind => items.filter(i => i.kind === kind).map(i => ({ ...i.data, id: i.id }));
const members = () => of('member').sort((a, b) => a.pos - b.pos);
const entries = () => of('entry').filter(e => e.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
const who = () => person;
const date = () => f.date.value;
const entriesOn = d => of('entry').filter(e => e.date === d);
const dayInfo = d => of('day').find(x => x.date === d);
const crewOn = d => dayCrew(of('entry'), d, of('day'));
// Wer da war, aber noch keinen Betrag hat und nicht als „ohne eigenen Umsatz“ markiert ist.
const openOn = d => crewOn(d).filter(id => !entriesOn(d).some(e => e.member === id) && !dayInfo(d)?.none?.includes(id));
const allOpen = (from = '') => [...new Set([...of('entry'), ...of('day')].map(x => x.date))].filter(d => d.startsWith(from)).sort().reverse()
  .flatMap(d => openOn(d).map(id => ({ date: d, id })));
const nameOf = id => members().find(m => m.id === id)?.name ?? '?';
const nextPerson = d => { const open = openOn(d); return open.includes(me) ? me : open[0] ?? ''; };

// Hält fest, wer an dem Tag da war. Der Reihe nach, damit schnelles Antippen nichts überschreibt.
let queue = Promise.resolve();
const inOrder = work => (queue = queue.then(work, work));
async function saveDay(d, edit) {
  const info = { date: d, crew: crewOn(d), none: dayInfo(d)?.none ?? [] };
  edit(info);
  info.none = info.none.filter(id => info.crew.includes(id));
  if (info.crew.length) await store.put('d-' + d, 'day', info); else await store.remove('d-' + d);
}

function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 3500);
}
// Sperrt den Knopf, speichert, lädt neu und meldet Fehler sichtbar.
async function act(button, work, done) {
  if (button) button.disabled = true;
  try { await work(); await refresh(true); if (done) toast(done); return true; }
  catch (e) { toast(e.message); return false; }
  finally { if (button) button.disabled = false; }
}
async function refresh(force) {
  const fresh = await store.pull();
  const changed = JSON.stringify(fresh) !== JSON.stringify(items);
  items = fresh;
  if (force || (changed && !dirty && !document.activeElement?.closest('#tab-month, #tab-team, #setup'))) render();
}

function render() {
  dirty = false;
  const team = members(), ready = team.length > 0;
  $('#mode').textContent = store.online ? '' : 'Testmodus';
  $('#setup').hidden = ready;
  $('#nav').hidden = !ready;
  $('#tab-entry').hidden = !ready || tab !== 'entry';
  $('#tab-days').hidden = !ready || tab !== 'days';
  $('#tab-month').hidden = !ready || tab !== 'month';
  $('#tab-team').hidden = !ready || tab !== 'team';
  $('#month-nav').hidden = !ready || !['days', 'month'].includes(tab);
  if (!ready) return renderSetup();
  document.querySelectorAll('#nav button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#month-name').textContent = new Date(month + '-15T12:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const last = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  $('#month-range').textContent = `1. bis ${last}.`;
  if (!f.date.value) f.date.value = today();
  if (!person && !editing) person = nextPerson(date());
  renderForm(team);
  renderDays(team); renderMonth(team); renderTeam(team); preview();
}

const memberRow = (m, n) => `<div class="line member"><input name="name" maxlength="40" aria-label="Name ${n}" placeholder="Name ${n}" value="${esc(m.name)}" required></div>`;
const fold = (title, body) => `<details><summary>${title}<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></summary>${body}</details>`;

function renderSetup() {
  const start = `<form id="found"><h2>Wer ist im Team?</h2><p class="hint">Es gibt 8 % vom Umsatz nach Abzügen oder 15 € pro Stunde.</p>${[1, 2, 3, 4, 5].map(n => memberRow({ name: '' }, n)).join('')}<button class="primary">Team anlegen</button></form>`;
  const join = `<form id="join"><h2>Zum Team</h2><label class="line"><span>Link</span><input name="link" placeholder="Einladungslink einfügen" required></label><button class="primary">Beitreten</button></form>`;
  $('#setup').innerHTML = `<p class="lead">Am Monatsende seid ihr quitt.</p>` + (store.online ? join + start : start);
}

const chip = (type, group, m, checked, mark = '') => `<label><input type="${type}" name="${group}" value="${esc(m.id)}" ${checked ? 'checked' : ''}><span>${esc(m.name)}${mark}</span></label>`;
function renderForm(team) {
  const d = date(), crew = [...new Set([...crewOn(d), ...(person ? [person] : [])])], done = entriesOn(d).map(e => e.member), none = dayInfo(d)?.none ?? [];
  f.date.max = today();
  $('#day-name').textContent = d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Tag wählen';
  $('#day-prev').hidden = !!editing;
  $('#day-next').hidden = !!editing;
  $('#day-next').disabled = !d || d >= today();
  $('#crew').innerHTML = team.map(m => chip('checkbox', 'crew', m, crew.includes(m.id))).join('');
  $('#who').innerHTML = team.filter(m => crew.includes(m.id)).map(m => chip('radio', 'member', m, m.id === person, done.includes(m.id) ? ' ✓' : none.includes(m.id) ? ' –' : '')).join('');
  $('#who-set').hidden = !crew.length;
  $('#amounts').hidden = !person;
  $('#entry-title').hidden = !editing;
  $('#entry-title').textContent = editing ? `Eintrag von ${nameOf(person)} ändern` : '';
  $('#no-revenue').hidden = !person || !!editing || none.includes(person);
  $('#no-revenue').textContent = `${nameOf(person)} hat keinen eigenen Umsatz`;
  $('#cancel').hidden = $('#delete').hidden = !editing;
  $('#day-status').textContent = !crew.length || person ? '' : openOn(d).length ? '' : crew.length === 1 ? `Bisher nur ${nameOf(crew[0])}. War noch jemand da? Dann oben antippen.` : 'Für diesen Tag ist alles eingetragen.';
  const open = allOpen().filter(o => o.date !== d);
  const unfolded = $('#open-list details')?.open; // bleibt beim Abhaken aufgeklappt
  $('#open-list').innerHTML = open.length && !editing ? fold(open.length === 1 ? 'An einem anderen Tag fehlt noch ein Eintrag' : `An anderen Tagen fehlen noch ${open.length} Einträge`, `<div>${open.map(o => missingRow(o.date, o.id, day(o.date))).join('')}</div>`) : '';
  if (unfolded && open.length && !editing) $('#open-list details').open = true;
}

function goTo(d, id = nextPerson(d)) {
  clearEntry();
  f.date.value = d; person = id;
  const existing = id && entriesOn(d).find(e => e.member === id);
  if (existing) return editEntry(existing.id);
  renderForm(members()); preview();
}

// „Passt so“: war da und bekommt den Anteil. „War nicht da“: zählt an dem Tag nicht mit.
const missingRow = (d, id, note = 'Betrag fehlt noch') => `<div class="gap"><p>${esc(nameOf(id))}<small>${note}</small></p>
  <div><button type="button" data-open="${d}" data-person="${esc(id)}">Eintragen</button><button type="button" data-confirm="none" data-day="${d}" data-person="${esc(id)}">Passt so</button><button type="button" data-confirm="absent" data-day="${d}" data-person="${esc(id)}">War nicht da</button></div></div>`;
const markNone = (button, d, id) => inOrder(() => act(button, () => saveDay(d, info => { info.crew = [...new Set([...info.crew, id])]; info.none = [...new Set([...info.none, id])]; }), `${nameOf(id)}: passt so, ohne eigenen Umsatz`));
const markAbsent = (button, d, id) => inOrder(() => act(button, () => saveDay(d, info => { info.crew = info.crew.filter(x => x !== id); }), `${nameOf(id)} ist am ${day(d)} rausgenommen`));

function renderDays(team) {
  const list = entries(), dates = [...new Set([...list, ...of('day').filter(x => x.date.startsWith(month))].map(x => x.date))].sort().reverse();
  const row = e => {
    const minus = e.minutes ? 0 : e.umsatz - entryBase(e);
    return `<button class="row" data-edit="${esc(e.id)}"><span>${esc(nameOf(e.member))}${minus ? `<small>${euro(minus)} Abzüge</small>` : ''}</span>
      <span>${e.minutes ? hoursText(e.minutes) : euro(e.umsatz)}<small>${e.minutes ? `× ${euro(WAGE)}` : `${RATE} %`} = ${euro(earning(e))}</small></span></button>`;
  };
  $('#tab-days').innerHTML = dates.map(d => {
    const own = list.filter(e => e.date === d), crew = crewOn(d), open = openOn(d), total = own.reduce((s, e) => s + earning(e), 0);
    const names = ids => team.filter(m => ids.includes(m.id)).map(m => esc(m.name)).join(', ');
    const none = crew.filter(id => !open.includes(id) && !own.some(e => e.member === id));
    return `<article class="day"><div class="day-head"><h2>${day(d)}</h2><span><strong>${euro(total / crew.length)}</strong><small>${open.length ? 'bisher ' : ''}${crew.length > 1 ? 'pro Person' : 'allein gearbeitet'}</small></span></div>
      <p>${names(crew)}</p>${own.map(row).join('')}${open.map(id => missingRow(d, id)).join('')}
      ${none.map(id => `<button class="row" data-open="${d}" data-person="${esc(id)}"><span>${esc(nameOf(id))}</span><span>✓<small>ohne eigenen Umsatz</small></span></button>`).join('')}
</article>`;
  }).join('') || '<p class="hint" style="text-align:center">In diesem Monat ist noch nichts eingetragen.</p>';
}

const resultFor = (m, team) => monthResult(team, of('entry').filter(e => e.date.startsWith(m)),
  Object.fromEntries(of('payout').filter(p => p.month === m).map(p => [p.member, p.amount])), of('day'));
const percent = (n, digits = 2) => n.toLocaleString('de-DE', { maximumFractionDigits: digits }) + ' %';
const signed = c => (c > 0 ? '+' : '') + euro(c);
const change = (now, before) => {
  const p = before ? Math.round((now / before - 1) * 1000) / 10 : 0;
  return p ? (p > 0 ? '+' : '') + percent(p, 1) : '';
};

function reasons(r) {
  const gap = r.pool - r.expected, lines = [];
  lines.push(gap ? `Insgesamt kamen ${euro(Math.abs(gap))} ${gap < 0 ? 'weniger' : 'mehr'} an als berechnet${change(r.pool, r.expected) ? ` (${change(r.pool, r.expected)})` : ''}.` : 'Insgesamt kam genau so viel an wie berechnet.');
  const moved = r.expected ? Math.round(r.rows.reduce((s, p) => s + Math.max(0, (p.actual ?? 0) - p.calculated * r.pool / r.expected), 0)) : 0;
  if (moved > r.rows.length) lines.push(`${euro(moved)} wurden anders verteilt, als es zu euren Schichten passt.`);
  for (const p of r.rows) if (p.actual && !p.own) lines.push(`${p.name} hat Geld bekommen, aber es läuft keine Schicht über den Namen. Fehlt da etwas?`);
  return lines;
}

function renderMonth(team) {
  const r = resultFor(month, team), name = Object.fromEntries(team.map(m => [m.id, m.name]));
  const settlement = !r.complete
    ? (r.started ? `<p class="hint">Es fehlt noch die Auszahlung von ${r.missing.map(m => esc(m.name)).join(', ')}.</p>` : '')
    : !r.solvable ? '<p class="hint">Für diesen Monat sind keine Schichten eingetragen, deshalb lässt sich nichts ausgleichen.</p>'
    : r.transfers.map(t => `<div class="row pay"><span>${esc(name[t.from])}<svg viewBox="0 0 24 24" role="img" aria-label="gibt"><path d="M4 12h15M13 6l6 6-6 6"/></svg>${esc(name[t.to])}</span><strong>${euro(t.amount)}</strong></div>`).join('') || '<p class="hint">Ihr seid quitt. Niemand muss etwas zahlen.</p>';
  const inputs = `<p class="hint">Was hat jeder für diesen Monat bekommen? Bitte den Bruttobetrag von der Abrechnung eintragen.</p>
      ${r.rows.map(p => `<label class="line"><span>${esc(p.name)}</span><input name="${esc(p.id)}" inputmode="decimal" placeholder="ca. ${plain(p.calculated)}" value="${p.actual === null ? '' : plain(p.actual)}"></label>`).join('')}
      <button class="primary">${r.complete ? 'Speichern' : 'Ausgleich berechnen'}</button>`;
  const people = r.rows.map(p => `<div class="row"><span>${esc(p.name)}<small>${p.days} ${p.days === 1 ? 'Tag' : 'Tage'}${r.complete ? `, Soll ${euro(Math.round(p.claim))}` : ''}</small></span>
      <span>${euro(p.share)}${r.complete && p.claim ? `<small>${change(p.share, p.claim) ? change(p.share, p.claim) + ' zum Soll' : 'genau das Soll'}</small>` : ''}</span></div>`).join('');
  const why = () => reasons(r).map(l => `<p>${esc(l)}</p>`).join('') + r.rows.filter(p => p.own || p.actual).map(p => `<div class="row"><span>${esc(p.name)}<small>Erwartet ${euro(p.calculated)}<br>Bekommen ${euro(p.actual ?? 0)}</small></span><span>${signed(p.delta)}${p.delta && (p.base || !p.minutes) ? `<small>= ${euro(Math.abs(p.revenueGap))} Umsatz</small>` : ''}${p.delta && p.minutes ? `<small>${p.base ? 'oder' : '='} ${hoursText(Math.abs(p.minutesGap))}</small>` : ''}</span></div>`).join('')
    + '<p class="hint">Den genauen Grund zeigt nur die Abrechnung vom Chef. Weil 8 % und 15 € fix sind, liegt es meist an den Schichten: Eine fehlt, wurde auf jemand anderen gebucht, oder Stunden, Storno und Personalessen weichen ab.</p>';
  const open = allOpen(month).length;
  $('#tab-month').innerHTML = (open ? `<button class="row missing" data-tab="days"><span>${open === 1 ? 'Ein Eintrag fehlt' : `${open} Einträge fehlen`}<small>Die Abrechnung ist noch nicht vollständig</small></span><span>Ansehen</span></button>` : '') + `<div class="total"><span>${r.complete ? 'Zusammen ausgezahlt' : 'Zusammen erwartet'}</span><strong>${euro(r.pool)}</strong>${r.complete ? `<span>Soll ${euro(r.expected)}</span>` : ''}</div>`
    + (r.complete
      ? `<h2>Wer gibt wem?</h2>${settlement}` + fold('Das hat jeder am Ende', `<div>${people}</div>`) + fold('Woher kommt die Differenz?', `<div>${why()}</div>`) + fold('Auszahlungen ändern', `<form id="payouts">${inputs}</form>`)
      : `<form id="payouts"><h2>Geld ist da?</h2>${settlement}${inputs}</form>` + fold('Soll pro Person', `<div>${people}</div>`));
}

function renderTeam(team) {
  const option = (v, text, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(text)}</option>`;
  $('#tab-team').innerHTML = `
    <label class="line"><span>Ich bin</span><select id="me">${option('', 'Name wählen', !me)}${team.map(m => option(m.id, m.name, m.id === me)).join('')}</select></label>
    <form id="team"><h2>Team</h2><p class="hint">Es gibt 8 % vom Umsatz nach Abzügen oder 15 € pro Stunde. Alles vom selben Tag wird zusammengerechnet und durch die geteilt, die gearbeitet haben.</p>${team.map((m, i) => memberRow(m, i + 1)).join('')}<button class="primary">Speichern</button></form>
    ${store.online ? `<h2>Einladen</h2><p class="hint">Wer den Link hat, kann alles sehen und ändern. Nur ans Team schicken.</p><button class="primary" id="invite">Link teilen</button>` : ''}`;
}

const AMOUNTS = ['umsatz', 'storno', 'getraenke', 'essen'];
function setKind(k) {
  kind = k;
  const hours = k === 'hours';
  document.querySelectorAll('#kind input').forEach(i => { i.checked = i.value === k; });
  document.querySelectorAll('.only-revenue').forEach(el => { el.hidden = hours; });
  $('.only-hours').hidden = !hours;
  f.umsatz.required = !hours; f.stunden.required = hours;
}
function readEntry() {
  const e = { member: person, date: date() };
  if (kind === 'hours') return { ...e, minutes: parseHours(f.stunden.value) };
  for (const k of AMOUNTS) e[k] = parseMoney(f[k].value);
  return e;
}
function entryError(e) {
  if (!e.date) return 'Bitte ein Datum wählen.';
  if (!e.member) return 'Bitte antippen, für wen du einträgst.';
  if (kind === 'hours') return e.minutes ? undefined : 'Bitte Stunden wie 8,5 oder 8:30 eingeben.';
  if (AMOUNTS.some(k => e[k] === null)) return 'Bitte Beträge wie 1.234,50 eingeben.';
  if (!e.umsatz) return 'Bitte den Umsatz eintragen.';
  if (entryBase(e) < 0) return 'Die Abzüge sind höher als der Umsatz.';
  if (entriesOn(e.date).some(x => x.member === e.member && x.id !== editing)) return `${nameOf(e.member)} hat an dem Tag schon einen Eintrag. Tippe ihn unter „Tage“ an, um ihn zu ändern.`;
}
function preview() {
  const e = readEntry();
  if (entryError(e)) { $('#preview').textContent = ''; return; }
  const all = [...entriesOn(e.date).filter(x => x.id !== editing), e], n = new Set([...crewOn(e.date), person]).size, total = all.reduce((s, x) => s + earning(x), 0);
  const waiting = openOn(e.date).some(id => id !== person);
  $('#preview').innerHTML = (kind === 'hours' ? `${hoursText(e.minutes)} × ${euro(WAGE)} = ${euro(earning(e))}` : `${euro(entryBase(e))} nach Abzug, davon ${RATE} %: ${euro(earning(e))}`)
    + (n > 1 ? `<br>${waiting ? 'Tag bisher' : 'Ganzer Tag'}: ${euro(total)} durch ${n} = <strong>${euro(total / n)} pro Person</strong>` : '');
}
function clearEntry() {
  editing = null; backTo = 'entry';
  delete form.dataset.id;
  $('#receipt-result').innerHTML = '';
  for (const k of [...AMOUNTS, 'stunden']) f[k].value = '';
}
function editEntry(id) {
  const e = of('entry').find(x => x.id === id);
  if (!e) return;
  clearEntry();
  editing = id; person = e.member; f.date.value = e.date;
  setKind(e.minutes ? 'hours' : 'revenue');
  if (e.minutes) f.stunden.value = clock(e.minutes);
  else for (const k of AMOUNTS) f[k].value = e[k] ? plain(e[k]) : '';
  renderForm(members()); preview();
}
// Nach dem Speichern bleibt der Tag stehen, und die nächste Person ohne Betrag ist gewählt.
function leaveEntry(d) {
  tab = backTo;
  goTo(d);
  render(); scrollTo(0, 0);
}
function readTeam(el) {
  const names = [...el.querySelectorAll('[name=name]')].map(i => i.value.trim());
  if (names.includes('')) return toast('Bitte alle Namen eintragen.');
  return names.map((name, pos) => ({ name, pos }));
}

form.addEventListener('input', ev => {
  if (ev.target.name === 'kind') setKind(ev.target.value);
  if (['crew', 'member', 'date'].includes(ev.target.name)) return; // laufen über „change“
  preview();
});
form.addEventListener('change', ev => {
  const { name, value, checked } = ev.target, d = date();
  if (name === 'date' && value) {
    if (editing) { renderForm(members()); preview(); } // Eintrag wird auf den neuen Tag verschoben
    else goTo(value);
  } else if (name === 'member') {
    const existing = entriesOn(d).find(e => e.member === value);
    if (existing) return editEntry(existing.id);
    if (editing) clearEntry();
    person = value; renderForm(members()); preview();
  } else if (name === 'crew') {
    if (!checked && entriesOn(d).some(e => e.member === value)) { toast(`${nameOf(value)} hat an dem Tag schon einen Eintrag.`); return renderForm(members()); }
    if (!checked && person === value) person = '';
    inOrder(() => act(null, () => saveDay(d, info => { info.crew = info.crew.filter(id => id !== value); if (checked) info.crew.push(value); })));
  }
});
document.addEventListener('input', ev => { if (ev.target.closest('#payouts, #team')) dirty = true; });
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const el = ev.target, button = el.querySelector('.primary');
  if (el.id === 'entry') {
    const e = readEntry(), error = entryError(e);
    if (error) return toast(error);
    // ID einmal festlegen: Ein zweiter Versuch nach Netzfehler legt nichts doppelt an.
    const id = editing ?? (form.dataset.id ||= uid('e-'));
    const before = editing && of('entry').find(x => x.id === editing)?.date;
    const saved = await inOrder(() => act(button, async () => {
      if (before && before !== e.date) await saveDay(before, info => { info.crew = info.crew.filter(x => x !== e.member); });
      await saveDay(e.date, info => { info.crew = [...new Set([...info.crew, e.member])]; info.none = info.none.filter(x => x !== e.member); });
      await store.put(id, 'entry', e);
      month = e.date.slice(0, 7);
    }));
    if (saved) {
      const open = openOn(e.date).map(nameOf);
      toast(open.length ? `Gespeichert. Es fehlt noch: ${open.join(', ')}` : crewOn(e.date).length === 1 ? 'Gespeichert' : 'Gespeichert. Der Tag ist komplett.');
      leaveEntry(e.date);
    }
  } else if (el.id === 'found') {
    const team = readTeam(el);
    if (team) act(button, async () => { await store.createTeam(team.map(data => ({ id: uid('m-'), kind: 'member', data }))); tab = 'team'; }, 'Team angelegt');
  } else if (el.id === 'join') {
    store.joinWith(el.elements.link.value);
    act(button, async () => {}, 'Willkommen');
  } else if (el.id === 'team') {
    const team = readTeam(el), old = members();
    if (team) act(button, () => Promise.all(old.map((m, i) => store.put(m.id, 'member', team[i]))), 'Gespeichert');
  } else if (el.id === 'payouts') {
    const list = members().map(m => ({ member: m.id, text: el.elements[m.id].value.trim() })).map(p => ({ ...p, amount: parseMoney(p.text) }));
    if (list.some(p => p.amount === null)) return toast('Bitte Beträge wie 1.234,50 eingeben.');
    const target = month;
    act(button, () => Promise.all(list.map(p => {
      const id = `p-${target}-${p.member}`;
      return p.text ? store.put(id, 'payout', { member: p.member, month: target, amount: p.amount }) : store.remove(id);
    })), 'Gespeichert');
  }
});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.open) { tab = 'entry'; goTo(b.dataset.open, b.dataset.person); render(); scrollTo(0, 0); }
  else if (b.dataset.confirm) {
    const { day: d, person: id } = b.dataset;
    if (person === id && date() === d) person = '';
    (b.dataset.confirm === 'none' ? markNone : markAbsent)(b, d, id);
  }
  else if (b.dataset.tab) { tab = b.dataset.tab; render(); scrollTo(0, 0); }
  else if (b.dataset.edit) { tab = 'entry'; editEntry(b.dataset.edit); backTo = 'days'; render(); scrollTo(0, 0); }
  else if (b.id === 'cancel') leaveEntry(date());
  else if (b.id === 'day-prev' || b.id === 'day-next') {
    const d = new Date(date() + 'T12:00'); d.setDate(d.getDate() + (b.id === 'day-next' ? 1 : -1));
    goTo(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  } else if (b.id === 'no-revenue') {
    const d = date(), id = person;
    if (await markNone(b, d, id)) goTo(d);
  }
  else if (b.id === 'delete') {
    const id = editing, e = of('entry').find(x => x.id === id);
    if (e && confirm('Diesen Eintrag wirklich löschen?') && await inOrder(() => act(b, async () => {
      // War es der letzte Eintrag, verschwindet der ganze Tag. Sonst bleibt die Person als „fehlt noch“ stehen.
      if (entriesOn(e.date).length === 1) await store.remove('d-' + e.date); else await saveDay(e.date, () => {});
      await store.remove(id);
    }, 'Gelöscht'))) leaveEntry(e.date);
  } else if (b.id === 'prev' || b.id === 'next') {
    const [y, m] = month.split('-').map(Number), d = new Date(y, m - 1 + (b.id === 'next' ? 1 : -1), 1);
    month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; render();
  } else if (b.id === 'invite') {
    const url = store.inviteLink();
    try { if (navigator.share) await navigator.share({ title: 'Quitt', url }); else { await navigator.clipboard.writeText(url); toast('Link kopiert'); } }
    catch (e) { if (e.name !== 'AbortError') prompt('Link kopieren:', url); }
  }
});
$('#receipt').addEventListener('change', async ev => {
  const input = ev.target, file = input.files[0];
  if (!file) return;
  const label = $('#receipt-label'), idle = label.textContent;
  input.disabled = true; label.textContent = 'Beleg wird gelesen …'; $('#receipt-result').innerHTML = '';
  try {
    const r = await readReceipt(file);
    const names = { umsatz: 'Umsatz', date: 'Datum', storno: 'Storno', getraenke: 'Getränke', essen: 'Essen' };
    const owner = findMember(r.text, members());
    const found = Object.keys(names).filter(k => r[k] !== null), open = Object.keys(names).filter(k => r[k] === null);
    const d = r.date ?? date(), id = owner?.id ?? person, existing = id && entriesOn(d).find(e => e.member === id);
    if (existing) { if (editing !== existing.id) editEntry(existing.id); }
    else { if (editing) clearEntry(); f.date.value = d; person = id; }
    if (found.length) setKind('revenue');
    for (const k of AMOUNTS) if (r[k] !== null) f[k].value = plain(r[k]);
    renderForm(members());
    $('#receipt-result').innerHTML = `<p>${found.length ? `<strong>Bitte prüfen:</strong> ${[...(owner ? [esc(owner.name)] : []), ...found.map(k => names[k])].join(', ')} übernommen.` : 'Ich konnte auf dem Foto nichts zuordnen. Am besten gerade und bei gutem Licht fotografieren.'}${found.length && open.length ? ` Nicht auf dem Beleg gefunden: ${open.map(k => names[k]).join(', ')}. Falls es das gab, bitte selbst eintragen.` : ''}${existing && found.length ? ' <strong>Für den Tag gibt es schon einen Eintrag, Speichern ersetzt ihn.</strong>' : ''}${found.length && !id ? ' Tippe unten an, wer gearbeitet hat und von wem der Beleg ist.' : ''}</p>`
      + fold('Erkannter Text', `<pre>${esc(r.text || 'Kein Text erkannt')}</pre>`);
    preview();
  } catch (e) { toast(e.message || 'Der Beleg konnte nicht gelesen werden.'); }
  finally { input.disabled = false; input.value = ''; label.textContent = idle; }
});
document.addEventListener('change', ev => {
  if (ev.target.id !== 'me') return;
  me = ev.target.value; localStorage.setItem('quitt-ich', me);
});

const sync = () => { if (!document.hidden && store.hasCode() && members().length) refresh().catch(() => {}); };
document.addEventListener('visibilitychange', sync);
setInterval(sync, 30000);

if (store.hasCode()) refresh(true).catch(e => { render(); toast(e.message); });
else render();
