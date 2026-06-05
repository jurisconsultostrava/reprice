// cli.js — jednorázové přecenění bez serveru.
// Použití: node src/cli.js <source.xml> <margins.csv> <stonex1.json> [stonex2.json ...]
// Výstup: output_feed.xml + report.csv ve stejné složce.
import fs from 'fs';
import path from 'path';
import { reprice, parseMarginsCsv } from './reprice.js';

const [xmlPath, csvPath, ...jsonPaths] = process.argv.slice(2);
if (!xmlPath || jsonPaths.length === 0) {
  console.error('Použití: node src/cli.js <source.xml> <margins.csv> <stonex1.json> [...]');
  process.exit(1);
}

const xml = fs.readFileSync(xmlPath, 'utf-8');
const margins = csvPath && fs.existsSync(csvPath)
  ? parseMarginsCsv(fs.readFileSync(csvPath, 'utf-8')) : {};

const products = [];
for (const jp of jsonPaths) {
  const json = JSON.parse(fs.readFileSync(jp, 'utf-8'));
  for (const p of json.data?.catalog?.products || []) {
    products.push({
      part_number: String(p.part_number || '').trim(),
      gross_price: p.gross_price, vat_percent: p.vat_percent ?? 0,
      fine_weight: p.fine_weight, name: p.name || '',
      metal: /silver/i.test(p.name) ? 'silver' : 'gold',
    });
  }
}

const { xml: out, report, updated } = reprice(xml, products, margins, 2 / 3, true);
const outDir = path.dirname(xmlPath);
fs.writeFileSync(path.join(outDir, 'output_feed.xml'), out);
const header = 'name,code,stonex_gross,new_price,margin%,vat%,status\n';
const lines = report.map(r =>
  `"${(r.name || '').replace(/"/g, '""')}",${r.code},${r.stonex || ''},${r.newPrice || ''},${r.margin || ''},${r.vat || ''},${r.status}`
).join('\n');
fs.writeFileSync(path.join(outDir, 'report.csv'), header + lines);

const priced = report.filter(r => r.status === 'priced').length;
console.log(`StoneX produktů: ${products.length}`);
console.log(`Přeceněno: ${priced} | zapsáno: ${updated}`);
console.log(`Výstup: ${path.join(outDir, 'output_feed.xml')}`);
