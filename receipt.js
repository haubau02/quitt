import { parseMoney } from './calc.js';

const AMOUNT = /(?<![\d.,])-?\s?(\d{1,3}(?:[. ]\d{3})+[.,]\d{2}|\d+[.,]\d{2})-?(?![\d%.,]|\s?%)/g;
const cents = raw => parseMoney(raw.replace(/ /g, '').replace(/[.,](?=\d{3})/g, '').replace('.', ','));

function amountIn(line) {
  const all = [...line.matchAll(AMOUNT)].map(m => cents(m[1])).filter(c => c !== null);
  return all.length ? all[all.length - 1] : null;
}
// Nimmt das erste gültige Datum, bei Bedienerbelegen also die erste Buchung:
// So bleibt eine Schicht über Mitternacht beim Tag, an dem sie begonnen hat.
function findDate(text, now) {
  const limit = now.getTime() + 864e5;
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})[.,\/-](\d{1,2})[.,\/-]\s?(20\d{2}|\d{2})(?!\d)/g)) {
    const d = +m[1], mo = +m[2], make = y => new Date(y, mo - 1, d, 12);
    let y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (Number.isNaN(+make(y)) || make(y).getDate() !== d || make(y).getMonth() !== mo - 1) continue;
    // Fast ein Jahr alt oder in der Zukunft: Jahreszahl verlesen (6 und 5 sehen auf Bons fast gleich aus).
    if (now - make(y) > 300 * 864e5 || +make(y) > limit) y = +make(now.getFullYear()) > limit ? now.getFullYear() - 1 : now.getFullYear();
    if (make(y).getDate() !== d) continue;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

// Welche Zeile zu welchem Feld gehört. Reihenfolge = Vorrang.
// Passt der Beleg eurer Kasse nicht, werden hier die Begriffe ergänzt.
const STAFF = /personal|mitarbeiter|eigenverbrauch/i, TAX = /steuer|mwst|ust\b|netto/i;
const RULES = {
  umsatz: [/ges\w{0,5}\s*-?umsatz|umsatz\s*-?gesamt|brutto\s*-?umsatz|tages\s*-?umsatz|umsatz\s*-?brutto/i, /umsatz(?!\s*\d)/i, /gesamt|summe|total|^soll\b/i],
  storno: [/st[o0]rn/i],
  getraenke: [/getr.{0,2}nk|drink/i],
  essen: [/essen|speise|verpflegung/i],
};
function fits(field, line) {
  if (TAX.test(line)) return false;
  if (field === 'getraenke' || field === 'essen') return STAFF.test(line); // „Getränke“ allein ist verkaufte Ware
  return field === 'storno' || (!STAFF.test(line) && !/st[o0]rn/i.test(line));
}

export function parseReceipt(text, now = new Date()) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), out = { date: findDate(text, now) };
  for (const field in RULES) {
    out[field] = null;
    for (const rule of RULES[field]) {
      const i = lines.findIndex((l, n) => rule.test(l) && fits(field, l) && (amountIn(l) ?? onlyAmount(lines[n + 1])) !== null);
      if (i < 0) continue;
      out[field] = amountIn(lines[i]) ?? onlyAmount(lines[i + 1]);
      break;
    }
  }
  // Der Gesamtumsatz steht auf dem Beleg mehrfach (Gesamt, Im Haus, Soll). Drei gleiche Beträge schlagen eine einzelne verlesene Zeile.
  const counts = new Map();
  for (const l of lines) { const c = amountIn(l); if (c && !STAFF.test(l) && !/st[o0]rn/i.test(l)) counts.set(c, (counts.get(c) ?? 0) + 1); }
  const [top, times] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (times >= 3 && (counts.get(out.umsatz) ?? 0) < 2) out.umsatz = top;
  return out;
}
// Genau ein Teamname auf dem Beleg: Dann gehört er dieser Person.
export function findMember(text, team) {
  const hits = team.filter(m => new RegExp(`(?<!\\p{L})${m.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'iu').test(text));
  return hits.length === 1 ? hits[0] : null;
}
// Manche Kassen drucken den Betrag allein in die nächste Zeile.
const onlyAmount = line => line && !/[a-zäöü]{3}/i.test(line) ? amountIn(line) : null;

// Fotos auf eine gute Lesegröße bringen und jede Stelle mit ihrer Umgebung vergleichen,
// damit Schatten und schummriges Licht verschwinden.
const SIZE = 3000;
async function prepare(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await img.decode().catch(() => { throw Error('Das Foto lässt sich nicht öffnen. Bitte ein anderes nehmen.'); });
    const scale = Math.min(1.5, SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * scale), height: Math.round(img.naturalHeight * scale) });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height), px = data.data;
    const W = canvas.width, H = canvas.height, grey = new Float32Array(W * H), sum = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) for (let x = 0, line = 0; x < W; x++) {
      const i = y * W + x, p = i * 4;
      grey[i] = px[p] * .3 + px[p + 1] * .59 + px[p + 2] * .11;
      line += grey[i];
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + line;
    }
    const R = Math.round(W / 40);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R) * (W + 1), y1 = Math.min(H, y + R + 1) * (W + 1);
      const mean = (sum[y1 + x1] - sum[y0 + x1] - sum[y1 + x0] + sum[y0 + x0]) / ((x1 - x0) * (y1 - y0) / (W + 1));
      const i = y * W + x, p = i * 4;
      px[p] = px[p + 1] = px[p + 2] = Math.max(0, Math.min(255, (grey[i] / Math.max(mean, 1) - .5) * 510));
    }
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

let worker;
const asset = path => new URL('./vendor/tesseract/' + path, import.meta.url).href;
function getWorker() {
  worker ??= import('./vendor/tesseract/tesseract.esm.min.js').then(({ default: T }) => T.createWorker('deu', 1, {
    workerPath: asset('worker.min.js'), corePath: asset('core'), langPath: asset('lang'), workerBlobURL: false,
  })).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' }); return w; })
    .catch(() => { worker = null; throw Error('Die Texterkennung konnte nicht laden. Bitte noch einmal versuchen.'); });
  return worker;
}
// Läuft komplett auf dem Gerät: Das Foto wird nirgendwohin geschickt und nicht gespeichert.
export async function readReceipt(file) {
  const canvas = await prepare(file);
  let timer;
  const limit = new Promise((_, no) => { timer = setTimeout(() => no(Error('Das Lesen dauert zu lange. Bitte noch einmal versuchen oder von Hand eintragen.')), 90000); });
  const work = getWorker().then(w => w.recognize(canvas));
  const { data } = await Promise.race([work, limit]).catch(e => {
    worker?.then(w => w.terminate()).catch(() => {}); // beim nächsten Mal frisch starten
    worker = null;
    throw e;
  }).finally(() => clearTimeout(timer));
  return { ...parseReceipt(data.text), text: data.text.trim() };
}
