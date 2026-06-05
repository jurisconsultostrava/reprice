# StoneX → Shoptet přeceňovací služba

Náhrada za původní `moje-zlato.shop/shoptet`. Pravidelně stahuje StoneX katalog,
přeceňuje produkty a vystavuje feed na stálé URL pro Shoptet.

## Co to dělá

1. Stáhne StoneX katalog (JSON endpoint) — všechny kovy a stránky.
2. Spáruje přes `part_number` ↔ Shoptet `<CODE>`.
3. Spočítá cenu: **gross_price × (1 + CSV_marže × koeficient)**
   - `gross_price` z StoneX už obsahuje DPH (`vat_percent`), takže se nic nepřidává.
   - koeficient default `2/3` = sníží tvou CSV přirážku o třetinu.
4. Vygeneruje feed na **`/output_feed.xml`** — tuhle URL dáš do Shoptetu.
5. Běží na cronu (default každou hodinu).

Pojistka: cenu přepíše jen když hmotnost produktu v XML odpovídá StoneX `fine_weight`
(ochrana proti chybně přiřazeným kódům). Nesedící jdou do reportu, neprzepíšou se.

## Nasazení na Railway

1. Nahraj tuhle složku do gitu (nebo přidej jako nový service vedle goldspot).
2. Railway → New Service → z repa. Build: `npm install`, Start: `npm start`.
3. Env proměnné (volitelné):
   - `STONEX_COOKIE` — pokud StoneX endpoint vyžaduje přihlášení (viz níže).
4. Railway přidělí URL, např. `https://reprice-production.up.railway.app`.
   Feed je pak `https://…/output_feed.xml`.
5. Otevři kořenovou URL → frontend pro úpravu marží, kontrolu, ruční spuštění.

## První spuštění

Ve frontendu (kořenová URL):
1. Nahraj **Shoptet XML export** (source.xml) — kompletní export produktů.
2. Nahraj **CSV marží** (cenotvorba — sloupce Název, Part number, …, Přirážka%).
3. Klikni **Přecenit teď**. Zkontroluj report.
4. V Shoptetu nastav import z `/output_feed.xml`.

## Získávání StoneX dat — dva režimy

Služba zkusí nejdřív stáhnout sama z API. Když to nejde (vyžaduje login),
spadne na ruční nahrané JSON soubory.

### Režim A — automaticky (ideální)
Endpoint `https://stonexbullion.com/api/client/catalog?metal_ids[]=1&misc[]=in_stock&page=1`
**Ověř v anonymním okně prohlížeče**, jestli vrací JSON i bez přihlášení.
- Pokud ano → nic neřešíš, cron stahuje sám.
- Pokud vyžaduje session → zkopíruj svoje `Cookie` z přihlášeného prohlížeče
  (DevTools → Network → ten request → Request Headers → Cookie) a vlož do
  env `STONEX_COOKIE`. Pozor: session může vypršet, pak je nutné cookie obnovit.

### Režim B — ruční JSON (fallback)
Když API nejede vůbec: v přihlášeném prohlížeči otevři endpoint pro každý kov
a stránku, ulož JSON odpověď jako soubor a nahraj přes frontend
(sekce „StoneX JSON“). Služba je zpracuje při dalším běhu.
- Kovy: `metal_ids[]=1` zlato, `=2` stříbro, `=3` platina, `=4` palladium
- Stránky: `page=1,2,3,…` dokud `paginator.last_page`

## Lokální běh / jednorázové přecenění (bez serveru)

```
npm install
node src/cli.js data/source.xml data/margins.csv stonex1.json stonex2.json
```
Vytvoří `output_feed.xml` + `report.csv` vedle vstupního XML.

## Nastavení (frontend nebo data/settings.json)

- `marginCoef` — koeficient marže (2/3 ≈ 0.667)
- `cronSchedule` — např. `0 * * * *` (hodinově), `*/30 * * * *` (30 min)
- `weightCheck` — pojistka hmotnosti (doporučeno true)
- `marginOverrides` — ruční přepis marže pro konkrétní kódy `{ "3002064": 1.5 }`

## Soubory

- `src/server.js` — server, feed URL, cron, API
- `src/stonex.js` — stahování StoneX katalogu (API + fallback)
- `src/reprice.js` — přeceňovací logika
- `src/cli.js` — jednorázový běh z příkazové řádky
- `public/index.html` — frontend
- `data/` — zdrojové soubory + výstup (na Railway přidej persistent volume!)

## Pozor: perzistence na Railway

Railway má efemerní filesystém — `data/` se po redeployi smaže. Pro produkci
přidej **Volume** namountovaný na `data/`, ať zdrojové XML/CSV a feed přežijí
restart. Bez volume bys musela XML/CSV nahrát po každém deployi znovu.
