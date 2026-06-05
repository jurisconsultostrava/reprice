// reprice.js — přeceňovací engine.
// Vstup: Shoptet XML (string), StoneX produkty (pole), marže per CODE.
// Logika: part_number == XML <CODE>; cena = gross_price * (1 + marže/100 * coef).
// Pojistka: hmotnost XML produktu musí ~odpovídat StoneX fine_weight.

const OUNCE_G = 31.1035;

export function weightFromText(t) {
  if (!t) return null;
  const low = t.toLowerCase();
  let m;
  if ((m = low.match(/(\d+(?:[.,]\d+)?)\s*kg/))) return parseFloat(m[1].replace(',', '.')) * 1000;
  if (/\bkilo\b/.test(low)) return 1000;
  if ((m = low.match(/(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*g/))) return parseInt(m[1]) * parseFloat(m[2].replace(',', '.'));
  if ((m = low.match(/(\d+(?:[.,]\d+)?)\/(\d+)\s*oz/))) return (parseFloat(m[1].replace(',', '.')) / parseInt(m[2])) * OUNCE_G;
  if ((m = low.match(/(\d+(?:[.,]\d+)?)\s*oz/))) return parseFloat(m[1].replace(',', '.')) * OUNCE_G;
  if ((m = low.match(/(\d+(?:[.,]\d+)?)\s*g/))) return parseFloat(m[1].replace(',', '.'));
  return null;
}

// vytáhne TEXT_PROPERTY hodnotu
function prop(block, name) {
  const re = new RegExp(`<TEXT_PROPERTY><NAME>${name}</NAME><VALUE>(.*?)</VALUE>`, 's');
  const m = block.match(re);
  return m ? m[1] : '';
}

function decodeEntities(s) {
  return s.replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

// Přečte SPRÁVNÝ <CODE> produktu (ne related/alternative/flag kódy).
function readCode(block) {
  let nf = block.replace(/<RELATED_PRODUCTS>.*?<\/RELATED_PRODUCTS>/s, '');
  nf = nf.replace(/<ALTERNATIVE_PRODUCTS>.*?<\/ALTERNATIVE_PRODUCTS>/s, '');
  nf = nf.replace(/<FLAGS>.*?<\/FLAGS>/s, '');
  const m = nf.match(/<CODE>(.*?)<\/CODE>/);
  return m ? m[1].trim() : null;
}

/**
 * @param {string} xml  Shoptet XML
 * @param {Array}  stonex  produkty z StoneX (part_number, gross_price, vat_percent, fine_weight)
 * @param {Object} marginByCode  { CODE: percent }  CSV přirážka per produkt
 * @param {number} coef  koeficient marže (např. 2/3 = snížit o třetinu)
 * @param {boolean} weightCheck  zapnout pojistku přes hmotnost
 */
export function reprice(xml, stonex, marginByCode = {}, coef = 2 / 3, weightCheck = true) {
  const byPart = new Map();
  for (const p of stonex) if (p.part_number) byPart.set(p.part_number, p);

  const report = [];
  let updated = 0;

  const out = xml.replace(/<SHOPITEM .*?<\/SHOPITEM>/gs, (block) => {
    const code = readCode(block);
    if (!code || !byPart.has(code)) return block;

    const s = byPart.get(code);
    const nameM = block.match(/<NAME>(.*?)<\/NAME>/);
    const name = nameM ? decodeEntities(nameM[1]) : '';

    // pojistka přes hmotnost
    if (weightCheck) {
      const xmlW = weightFromText(prop(block, 'Hmotnost')) || weightFromText(name);
      if (xmlW && s.fine_weight && Math.abs(xmlW - s.fine_weight) / s.fine_weight > 0.02) {
        report.push({ name, code, stonex: s.gross_price, newPrice: null,
          status: `skip_weight xml=${xmlW.toFixed(1)} sx=${s.fine_weight}` });
        return block;
      }
    }

    const margin = marginByCode[code];
    const eff = (margin != null) ? (margin * coef / 100) : 0;
    const price = Math.round(s.gross_price * (1 + eff));

    const nb = block.replace(/(<PRICE>)(.*?)(<\/PRICE>)/, `$1${price}$3`);
    if (nb !== block) updated++;
    report.push({ name, code, stonex: s.gross_price, newPrice: price,
      margin: margin ?? '', vat: s.vat_percent, metal: s.metal, status: 'priced' });
    return nb;
  });

  return { xml: out, report, updated };
}

// Načtení marží z CSV (Název,Part number,Nákupní,+/-,Přirážka%,Prodejní,...)
export function parseMarginsCsv(csvText) {
  const m = {};
  const lines = csvText.split(/\r?\n/).slice(1);
  for (const ln of lines) {
    const p = ln.split(',');
    if (p.length < 6 || !p[1] || !p[1].trim() || p[1].trim() === ' ') continue;
    const code = p[1].trim();
    const val = parseFloat(p[4]);
    if (!isNaN(val)) m[code] = val;
  }
  return m;
}
