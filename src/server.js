// server.js — Express server: feed URL, pravidelné přecenění (cron), API pro frontend.
import express from 'express';
import fs from 'fs';
import path from 'path';
import cron from 'node-cron';
import { fileURLToPath } from 'url';
import { getStonexCatalog } from './stonex.js';
import { reprice, parseMarginsCsv } from './reprice.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const MANUAL = path.join(DATA, 'manual');
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const FEED_FILE = path.join(DATA, 'output_feed.xml');
const REPORT_FILE = path.join(DATA, 'report.json');

fs.mkdirSync(MANUAL, { recursive: true });

// --- Nastavení (editovatelné z frontendu) ---
const DEFAULTS = {
  marginCoef: 2 / 3,          // snížit CSV marži o třetinu
  cronSchedule: '0 * * * *',  // každou hodinu
  weightCheck: true,
  marginOverrides: {},        // { CODE: percent } ruční přepis marže
  enabled: true,
};
function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) }; }
  catch { return { ...DEFAULTS }; }
}
function saveSettings(s) { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2)); }

// Zdrojové XML (Shoptet export) a CSV marže – nahrané přes frontend nebo v data/
function loadSourceXml() {
  const f = path.join(DATA, 'source.xml');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf-8') : null;
}
function loadMargins() {
  const f = path.join(DATA, 'margins.csv');
  if (!fs.existsSync(f)) return {};
  return parseMarginsCsv(fs.readFileSync(f, 'utf-8'));
}

let lastRun = null;

// --- Hlavní přeceňovací běh ---
async function runReprice() {
  const settings = loadSettings();
  if (!settings.enabled) { console.log('Přecenění vypnuto v nastavení.'); return; }

  const xml = loadSourceXml();
  if (!xml) { console.warn('Chybí zdrojové XML (data/source.xml).'); return; }

  const { source, products } = await getStonexCatalog(MANUAL);
  const margins = { ...loadMargins(), ...settings.marginOverrides };

  const { xml: out, report, updated } = reprice(
    xml, products, margins, settings.marginCoef, settings.weightCheck
  );

  fs.writeFileSync(FEED_FILE, out);
  fs.writeFileSync(REPORT_FILE, JSON.stringify({
    at: new Date().toISOString(), source, totalStonex: products.length,
    updated, report,
  }, null, 2));
  lastRun = { at: new Date().toISOString(), source, updated, total: products.length };
  console.log(`[${lastRun.at}] Přeceněno ${updated} (zdroj: ${source}, StoneX ${products.length})`);
}

// --- Cron ---
let cronTask = null;
function scheduleCron() {
  const { cronSchedule } = loadSettings();
  if (cronTask) cronTask.stop();
  if (cron.validate(cronSchedule)) {
    cronTask = cron.schedule(cronSchedule, () => runReprice().catch(console.error));
    console.log(`Cron naplánován: ${cronSchedule}`);
  }
}

// --- Server ---
const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(express.text({ type: ['text/xml', 'application/xml', 'text/csv'], limit: '50mb' }));
app.use(express.static(path.join(ROOT, 'public')));

// >>> FEED URL — tohle dáš do Shoptetu <<<
app.get('/output_feed.xml', (req, res) => {
  if (!fs.existsSync(FEED_FILE)) return res.status(503).send('Feed zatím nevygenerován.');
  res.type('application/xml').send(fs.readFileSync(FEED_FILE, 'utf-8'));
});

// stav + report pro frontend
app.get('/api/status', (req, res) => {
  let report = null;
  try { report = JSON.parse(fs.readFileSync(REPORT_FILE, 'utf-8')); } catch {}
  res.json({ lastRun, settings: loadSettings(),
    hasSource: !!loadSourceXml(), report });
});

// uložit nastavení (marže, cron, přepisy)
app.post('/api/settings', (req, res) => {
  const s = { ...loadSettings(), ...req.body };
  saveSettings(s); scheduleCron();
  res.json({ ok: true, settings: s });
});

// ruční spuštění přecenění teď
app.post('/api/run', async (req, res) => {
  try { await runReprice(); res.json({ ok: true, lastRun }); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// nahrání zdrojového XML (Shoptet export)
app.post('/api/source-xml', (req, res) => {
  fs.writeFileSync(path.join(DATA, 'source.xml'), req.body);
  res.json({ ok: true });
});
// nahrání CSV marží
app.post('/api/margins-csv', (req, res) => {
  fs.writeFileSync(path.join(DATA, 'margins.csv'), req.body);
  res.json({ ok: true });
});
// nahrání ručního StoneX JSON (fallback)
app.post('/api/manual-json/:name', (req, res) => {
  const safe = req.params.name.replace(/[^\w.-]/g, '_');
  fs.writeFileSync(path.join(MANUAL, safe.endsWith('.json') ? safe : safe + '.json'),
    JSON.stringify(req.body));
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Reprice service běží na portu ${PORT}`);
  console.log(`Feed: /output_feed.xml`);
  scheduleCron();
});
