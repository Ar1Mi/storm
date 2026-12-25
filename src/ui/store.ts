/** localStorage может быть закрыт (приватный режим, встраивание): тогда живём в памяти. */
const mem = new Map<string, string>();
const KEY = 'shtorm.';
export function load<V>(k: string, d: V): V {
  let s: string | null = null;
  try { s = localStorage.getItem(KEY + k); } catch { s = mem.get(k) ?? null; }
  if (s === null) return d;
  try { return JSON.parse(s) as V; } catch { return d; }
}
export function save(k: string, v: unknown): void {
  const s = JSON.stringify(v);
  mem.set(k, s);
  try { localStorage.setItem(KEY + k, s); } catch { /* хранилище недоступно */ }
}
