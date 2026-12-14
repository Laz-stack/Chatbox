// Model prices, looked up by model name in OpenRouter's public model list (no key needed).
// Used by Fares when a connection has no typed prices: any provider's model is priced at what
// OpenRouter lists for the same model. Kept for a day in localStorage.
const KEY = 'chatbox-or-prices';
const DAY = 864e5;
let table = null; // Map of normalised name -> { in, out } in dollars per 1M tokens
let loading = null;

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/^.*\//, '') // drop the "anthropic/" style prefix
    .replace(/:.*$/, '') // ":free", ":beta"
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2}|latest)$/, '') // dated snapshots
    .replace(/[._]/g, '-');

function build(list) {
  const m = new Map();
  for (const x of list || []) {
    const pin = +x?.pricing?.prompt;
    const pout = +x?.pricing?.completion;
    if (!isFinite(pin) || !isFinite(pout) || pin < 0 || pout < 0) continue;
    const v = { in: pin * 1e6, out: pout * 1e6 };
    m.set(String(x.id).toLowerCase(), v);
    const n = norm(x.id);
    // A free variant shouldn't hide the paid price of the same model.
    if (!m.has(n) || /:free$/.test(x.id) === false) m.set(n, v);
  }
  return m;
}

function fromCache() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c?.list) {
      table = build(c.list);
      return Date.now() - c.at < DAY;
    }
  } catch {}
  return false;
}

// Loads the list (once a day). Resolves true when prices are ready.
export function loadPrices() {
  if (table && loading === 'done') return Promise.resolve(true);
  const fresh = fromCache();
  if (fresh) {
    loading = 'done';
    return Promise.resolve(true);
  }
  if (loading && loading !== 'done') return loading;
  loading = fetch('https://openrouter.ai/api/v1/models')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
    .then((j) => {
      const list = (j.data || []).map((x) => ({ id: x.id, pricing: { prompt: x.pricing?.prompt, completion: x.pricing?.completion } }));
      table = build(list);
      try {
        localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list }));
      } catch {}
      loading = 'done';
      return true;
    })
    .catch(() => {
      loading = null;
      return !!table;
    });
  return loading;
}

// { in, out } dollars per 1M tokens for a model name, or null when OpenRouter doesn't list it.
export function priceOf(model) {
  if (!table) fromCache();
  if (!table || !model) return null;
  const raw = String(model).toLowerCase().trim();
  return table.get(raw) || table.get(norm(raw)) || null;
}
