// stonex.js — stahování StoneX katalogu (JSON endpoint), všechny stránky a kovy.
// Scénář A: endpoint jede bez loginu -> stáhne sám.
// Scénář B: vyžaduje session -> použij cookie z env STONEX_COOKIE (volitelné),
//           nebo se použijí ručně nahrané JSON soubory v data/manual/.

import fs from 'fs';
import path from 'path';

const BASE = 'https://stonexbullion.com/api/client/catalog';

// metal_ids: 1=zlato, 2=stříbro, 3=platina, 4=palladium
// type_ids: 2=mince, 3=slitky (necháme bez type filtru = vše)
const METALS = [
  { id: 1, name: 'gold' },
  { id: 2, name: 'silver' },
  { id: 3, name: 'platinum' },
  { id: 4, name: 'palladium' },
];

function buildUrl(metalId, page) {
  const p = new URLSearchParams();
  p.append('metal_ids[]', String(metalId));
  p.append('misc[]', 'in_stock');
  p.append('page', String(page));
  return `${BASE}?${p.toString()}`;
}

async function fetchPage(metalId, page) {
  const headers = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (process.env.STONEX_COOKIE) headers['Cookie'] = process.env.STONEX_COOKIE;
  // Endpoint vyžaduje POST (GET vrací 405). Filtry jsou v query stringu.
  const res = await fetch(buildUrl(metalId, page), {
    method: 'POST',
    headers,
    body: '{}',
  });
  if (!res.ok) throw new Error(`StoneX ${metalId} p${page}: HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 'Success' || !json.data?.catalog) {
    throw new Error(`StoneX ${metalId} p${page}: neočekávaná odpověď`);
  }
  return json.data.catalog;
}

// Normalizace produktu na to, co potřebujeme k přecenění
function normalize(p, metalName) {
  return {
    part_number: String(p.part_number || '').trim(),
    gross_price: p.gross_price,
    vat_percent: p.vat_percent ?? 0,
    fine_weight: p.fine_weight,
    name: p.name || '',
    is_coin: !!p.is_coin,
    metal: metalName,
  };
}

// Stáhne všechny kovy a stránky. Vrací pole produktů.
export async function fetchAllFromApi() {
  const all = [];
  for (const metal of METALS) {
    let page = 1, lastPage = 1;
    do {
      const cat = await fetchPage(metal.id, page);
      for (const pr of cat.products || []) all.push(normalize(pr, metal.name));
      lastPage = cat.paginator?.last_page || 1;
      page++;
    } while (page <= lastPage);
  }
  return all;
}

// Fallback: načti ručně nahrané JSON soubory z data/manual/*.json
export function loadManualJson(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const json = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
      const products = json.data?.catalog?.products || [];
      const metalGuess = /silver|stribr/i.test(f) ? 'silver'
        : /platin/i.test(f) ? 'platinum'
        : /pallad/i.test(f) ? 'palladium' : 'gold';
      for (const pr of products) out.push(normalize(pr, metalGuess));
    } catch (e) {
      console.error(`Chyba čtení ${f}:`, e.message);
    }
  }
  return out;
}

// Hlavní vstup: zkus API, při selhání fallback na ruční JSON.
export async function getStonexCatalog(manualDir) {
  try {
    const products = await fetchAllFromApi();
    if (products.length > 0) {
      console.log(`StoneX API: staženo ${products.length} produktů`);
      return { source: 'api', products };
    }
    throw new Error('API vrátilo 0 produktů');
  } catch (e) {
    console.warn(`StoneX API selhalo (${e.message}), zkouším ruční JSON...`);
    const products = loadManualJson(manualDir);
    console.log(`Ruční JSON: načteno ${products.length} produktů`);
    return { source: 'manual', products };
  }
}

export { METALS };
