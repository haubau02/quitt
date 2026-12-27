import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const online = !!(SUPABASE_URL && SUPABASE_KEY);
const LOCAL = 'quitt-daten', CODE = 'quitt-code';

// Der Code bleibt absichtlich in der Adresse: So funktioniert auch das
// iPhone-Symbol auf dem Home-Bildschirm, das einen eigenen Speicher hat.
let code = new URLSearchParams(location.hash.slice(1)).get('team') || localStorage.getItem(CODE) || '';
if (code) useCode(code);

function useCode(c) {
  code = c;
  localStorage.setItem(CODE, c);
  history.replaceState(null, '', '#team=' + encodeURIComponent(c));
}
export const hasCode = () => !online || !!code;
export const inviteLink = () => location.origin + location.pathname + '#team=' + encodeURIComponent(code);
export function joinWith(text) {
  const c = text.includes('#team=') ? decodeURIComponent(text.split('#team=')[1].trim()) : text.trim();
  if (c) useCode(c);
}

async function rpc(name, args) {
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + SUPABASE_KEY;
  let res;
  try {
    res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
  } catch { throw Error('Keine Verbindung. Bitte noch einmal versuchen.'); }
  const text = await res.text();
  if (!res.ok) {
    let message = '';
    try { message = JSON.parse(text).message; } catch {}
    throw Error(message || 'Fehler beim Server (' + res.status + ')');
  }
  return text ? JSON.parse(text) : null;
}

const readLocal = () => JSON.parse(localStorage.getItem(LOCAL) || '[]');
const writeLocal = items => localStorage.setItem(LOCAL, JSON.stringify(items));

export async function createTeam(members) {
  if (!online) return writeLocal(members);
  const fresh = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  await rpc('create_team', { p_code: fresh, p_members: members });
  useCode(fresh);
}
export const pull = async () => online ? rpc('pull', { p_code: code }) : readLocal();
export async function put(id, kind, data) {
  if (online) return rpc('put_item', { p_code: code, p_id: id, p_kind: kind, p_data: data });
  writeLocal([...readLocal().filter(i => i.id !== id), { id, kind, data }]);
}
export async function remove(id) {
  if (online) return rpc('remove_item', { p_code: code, p_id: id });
  writeLocal(readLocal().filter(i => i.id !== id));
}
