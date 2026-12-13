# Stránka klimatických scénářů `/test-scenario`: návrh

Stav: schváleno 2026-12-13. Autor rozhovoru: Vlastimil Kricnar, sepsal Claude.

## 1. Záměr a proč

Na `https://weather-forecast.fzp.czu.cz/test-scenario/` vznikne stránka, která ukáže výstupy
projektu **wrf-scenario** (downscaling CMIP6 modelem WRF) nad Českem: teplotu a srážky
od prvního do posledního roku každého scénáře. Vzhled vychází z předpovědi
weather-forecast (hlavička, mapa, spodní panel s posuvníkem, graf v bodě).

Hlavní uživatelé jsou partneři a vedení: Karlovarský kraj (pravidelná setkání od ledna
2027), Povodí Ohře a vedení projektu Chytrá krajina 2030+. Mají si odnést, **jak se
v Česku mění teplota a srážky do konce století podle jednotlivých scénářů**, a to
i „u nás“ (klik na místo, průměr za ČR a za povodí Ohře). Pro nás a kolegy je to zároveň
rychlý náhled do výsledků.

## 2. Cíle, ne-cíle, anti-cíle

**Cíle**
- Mapa ČR s krokem po letech 2015–2099 pro každý scénář; volba období (rok, čtyři roční
  doby, dvanáct měsíců); veličiny: průměrná, maximální a minimální teplota, srážky
  a sedm klimatických indexů.
- Přepínač hodnoty / změna vůči 2015–2034, dvacetiletý klouzavý průměr, přehrávání.
- Graf celé řady: průměr za ČR, za povodí Ohře nebo vybraná buňka; všechny scénáře
  přes sebe.
- Snadné přidání scénářů ssp126 a ssp370, až budou spočítané (jen nový běh převodu).

**Ne-cíle (teď ne)**
- Denní režim (procházení po dnech), oprava systematické chyby modelu (bias korekce),
  historický běh, další globální modely, česká verze, polygony krajů, stahování dat.

**Anti-cíle (selhání, i kdyby to technicky fungovalo)**
- Stránka působí jako předpověď konkrétního dne nebo roku.
- Stránka zamlčí, že jde o jeden model v jedné realizaci bez opravy systematické chyby.
- Barevná škála se mění mezi roky nebo scénáři, takže přehrávání a srovnání klamou.
- Jakákoli změna nebo výpadek živé předpovědi.
- `/test-scenario/` je veřejně dostupná dřív, než ji uživatel uvolní (chybí brána).

## 3. Omezení a zjištěná fakta

- **Vstupní data** (ověřeno 2026-12-13 na skiritu):
  `$STRG/SCENARIO/SAMPLES/MPI-ESM1-2-HR_<ssp>_CR/SAMPLE_CR_<rok>_daily.nc`,
  `$STRG = /storage/projects-du-praha/czu-fzp-hcv/home/kricnar`. Hotové `ssp245` a
  `ssp585`, 85 souborů 2015–2099, 613 MB na scénář. Vyrábí je
  `wrf-scenario/scripts/05_postprocess/make_year_sample.py`.
  - Síť WRF d02 9 km (Lambert), výřez 36 × 59 = 2 124 buněk, `XLAT`/`XLONG` 2D,
    řádek 0 je jih (SW 48,40° N 11,86° E). Z toho 973 buněk má střed v ČR.
  - Proměnné (float32, `time` × `south_north` × `west_east`, 365/366 dní):
    `T2_MEAN`, `T2_MIN`, `T2_MAX` [°C] (průměr, minimum a maximum **hodinových** hodnot
    T2 za den) a `PRECIP` [mm/den] (`RAINC + RAINNC`). `n_hours` = počet hodin dne.
  - Rok 2015 začíná 1. 1. 06 UTC **bez spin-upu** (`docs/METHODOLOGY.md` wrf-scenario).
- **Historický běh neexistuje** (`wrf-scenario/TODO.md` §6), změna se proto počítá vůči
  začátku běhu 2015–2034, ne vůči 1991–2020.
- **Systematická chyba modelu** (změřeno 2026-12-13, průměr buněk se středem v ČR):

  | | 2015–2034 | 2080–2099 | ČHMÚ normál 1991–2020 (územní průměr ČR) |
  |---|---|---|---|
  | ssp245, roční srážky | 1 012 mm | 1 077 mm | 684 mm |
  | ssp245, průměrná teplota | 7,89 °C | 8,87 °C | 8,3 °C |
  | ssp585, roční srážky | 1 037 mm | 1 087 mm | 684 mm |
  | ssp585, průměrná teplota | 7,90 °C | 11,11 °C | 8,3 °C |

  Zdroj normálu: ČHMÚ, „Územní teplota a srážky“,
  https://www.chmi.cz/namerena-data/historicka-data/uzemni-teplota-a-srazky (2026-12-13).
  Model je v ČR asi o polovinu vlhčí než pozorování a v letech 2015–2034 chladnější než
  normál 1991–2020, přestože skutečnost je dnes nad normálem (2025: 8,8 °C). Absolutní
  hodnoty proto nelze číst jako „takhle bude“; srozumitelnější je změna.
- **Hosting**: cPanel `weather-forecast.fzp.czu.cz`, kvóta 10 000 MB, obsazeno
  2 551 MB (2026-12-13). Přístup jen přes skirit (klíč `$STRG/.ssh/id_cpanel_czu`).
  Publikace předpovědi píše jen `public_html/data/` a `public_html/manifest.json`,
  `deploy_frontend.sh` jen kořenové `index.html`, `css/`, `js/`; ani jedno nesahá do
  `public_html/test-scenario/`.
- **Brána hb**: skripty v `~/CC_Projects/hb.fzp.czu.cz/tools/` (`wf-common.sh`
  `load_app`) pustí jen složky `test…` jako pojistku proti zamčení hlavního webu;
  `test-scenario` mezi ně patří, takže skripty se měnit nemusí.
  `deploy-wf-folder.sh` nikdy nepřepíše existující složku.
- Frontend bez build systému: klasické globální skripty, Leaflet 1.9.4 z CDN,
  `?v=` cache-bustery. Stránka je **anglicky**.
- Pravidla uživatele: na MetaCentru nic nespouštět ani nemazat bez souhlasu; POh
  pravidlo (nic o tom, jak si POh data stahuje); žádné dlouhé pomlčky v textech.

## 4. Přístupy

**Kód stránky**
- **A) Sdílet jen jednoduché části, předpověď beze změny (zvoleno).** Nová složka
  `scenario/` s vlastním `index.html` a moduly; z kořene načte `css/style.css`,
  `js/colors.js`, `js/geo.js`, `js/boundaries.js`. `CanvasOverlay` a `initSmoothZoom`
  z `js/map.js` se zkopírují, protože `map.js` je provázaný se stavem předpovědi.
  Výhoda: jednotný vzhled a georeferencing, živá předpověď se nemění. Cena: po změně
  sdíleného souboru zkontrolovat obě stránky.
- B) Samostatná kopie všeho: nezávislé, ale asi 1 000 řádků zdvojeného kódu a postupné
  rozjetí vzhledu.
- C) Napřed rozdělit `map.js` na sdílené jádro: nejčistší, ale hned mění živý web.

**Data**
- **JSON po souborech scénář × veličina × období (zvoleno)**, převod v repu wrf-scenario
  na skiritu, výpočty změn a průměrů v prohlížeči. Odhad asi 1 MB na soubor (0,25 MB po
  síti), asi 190 MB na scénář. Binární int16 by zabral asi polovinu, ale JSON odpovídá
  předpovědi a dá se číst očima; při této velikosti rozdíl nehraje roli.
- Zamítnuto: denní data na webu (0,5 až 1,2 GB na scénář, uživatel zvolil roky).

**Brána**
- **Složka `/test-scenario/` (rozhodl uživatel 2026-12-13)**: sedí na stávající skripty
  brány bez úprav. Původně zvažované `/scenario` by vyžadovalo povolit novou složku
  v `wf-common.sh`; konečná adresa se vyřeší při zveřejnění.

Rozhodnutí o přístupech udělal Claude, uživatel „jak“ nechal na něm.

## 5. Rozhodnuto s uživatelem (2026-12-13)

1. Adresa **`/test-scenario/`** (uživatel změnil z `/scenario` během psaní návrhu),
   vzhled jako předpověď, **anglicky**.
2. Během vývoje **za branou hb** (nová dlaždice na rozcestníku), veřejně až po odladění.
3. Nástřel: `ssp245` a `ssp585`; `ssp126` a `ssp370` přibudou, přepínač s nimi počítá.
   Každý scénář od prvního do posledního roku, který má (teď 2015–2099).
4. Hlavní pohled **po letech**: posuvník přes roky, volba období (rok, DJF, MAM, JJA,
   SON, leden až prosinec), dvacetiletý klouzavý průměr jako volba, přehrávání.
5. Veličiny: průměrná, maximální a minimální teplota, srážky.
6. Klik na bod otevře graf celé řady, scénáře přes sebe, roční hodnoty a dvacetiletý
   klouzavý průměr pro zvolenou veličinu a období.
7. Přepínač **Values / Change**, reference **2015–2034** (2015 bez spin-upu, jen
   poznámka v popisu metody).
8. **Indexy** podle prahů ČHMÚ PERUN: tropické dny (Tmax ≥ 30 °C), letní dny
   (Tmax ≥ 25 °C), mrazové dny (Tmin < 0 °C), ledové dny (Tmax < 0 °C), tropické noci
   (Tmin ≥ 20 °C), dny se srážkami ≥ 10 mm a ≥ 30 mm. Ve výběru pod „Indices ▾“.
9. Barevná vrstva **oříznutá hranicí ČR** (`boundaries/czechia.geojson`).
10. Graf bez vybraného bodu: **průměr za ČR**, volitelně **povodí Ohře**
    (`boundaries/ohre.geojson`); kraje později.

## 6. Návrh

### 6.1 Převod dat (repo wrf-scenario)

Nový skript `scripts/06_web/build_web.py` (+ krátký obal pro spuštění), čte
`SAMPLES/<GCM>_<ssp>_CR/` a zapisuje stage `$STRG/SCENARIO/WEB/stage/`:

```
stage/
  manifest.json
  grid.json                      # nx, ny, dx_m, lat[], lon[] (+ hgt[], pokud je po ruce)
  <ssp>/<var>_<period>.json      # např. ssp245/tas_jja.json
```

- **Období** (`period`): `year`, `djf`, `mam`, `jja`, `son`, `01` … `12`. Zima DJF nese
  rok ledna a února, prosinec je z předchozího roku; zima 2015 chybí (`null`).
- **Veličiny** (`var`): `tas` průměr denních průměrů, `tasmax` průměr denních maxim,
  `tasmin` průměr denních minim [°C, 1 desetinné místo]; `pr` úhrn [mm, 1 desetinné
  místo]; indexy jako počet dní v období [celé číslo]: `tx30`, `su25`, `fd`, `id`, `tr`,
  `r10`, `r30` (prahy v §5 bod 8). Celkem 11 × 17 = 187 souborů na scénář.
- **Soubor**: `{"scenario","var","period","y0","y1","nx","ny","v":[…]}`, `v` ploché pole
  rok × řádek × sloupec (`v[(y-y0)*nx*ny + row*nx + col]`), `null` = chybí. Ukládá se
  celý obdélník (okrajové buňky jsou potřeba pro interpolaci u hranice).
- **Manifest**: zdroj (GCM, člen `r1i1p1f1`, WRF 4.7.1, 9 km), seznam scénářů
  s `id`, `label` (`SSP2-4.5` …), roky a stavem (`ssp126`, `ssp370` jako „planned“,
  v přepínači zašedlé), seznam veličin (`id`, popisek, jednotka, druh), období,
  reference `[2015, 2034]`, **barevné škály** a čas vytvoření.
- **Škály** spočítá převod: pro každou dvojici veličina × období rozsah hodnot přes
  všechny roky, scénáře a buňky v ČR (2. až 98. percentil zaokrouhlený na „hezká“
  čísla) a pro režim Change symetrický rozsah změny dvacetiletých průměrů. Škála je tak
  pevná napříč roky i scénáři (anti-cíl).
- Zápis atomicky (dočasná složka, pak přejmenování), běh deterministický a opakovatelný;
  na konci kontrolní výpis (průměr ČR za 2015–2034 pro `tas` a `pr` musí sedět s §3).
- Poběží na skiritu (Python s `netCDF4` tam je), `nice`, pár minut. **Spuštění na
  MetaCentru až se souhlasem uživatele.**

### 6.2 Nahrání a brána

- **hb** (`~/CC_Projects/hb.fzp.czu.cz`): nová aplikace `wf-scenario` (název
  „Klimatické scénáře WRF pro Česko (2015–2099)“, adresa `.../test-scenario/`, vlastní
  klíč, `ttl` 86400) v `server-secrets/config.php`, `config.example.php`, testech
  (`tests/make-wf.sh`, `tests/config.test.php`) a tabulce v README; dlaždice v
  `app/views/hub.php`; `./deploy.sh`. Skripty brány se nemění.
- **První nahrání**: `deploy-wf-folder.sh wf-scenario <dočasná složka s aplikací>`
  (složka vznikne rovnou s branou a ověří se naživo).
- **Aktualizace**: nový `tools/deploy_scenario.sh [--app] [--data] [--dry-run]` v tomto
  repu, cestou přes skirit jako `deploy_frontend.sh`:
  - `--app` nahraje soubory `scenario/` z gitu (bez `scenario/data/`), `index.html`
    poslední; `--data` pošle stage ze skiritu do `public_html/test-scenario/data/`,
    `manifest.json` poslední, staré soubory, které stage nemá, smaže až po úspěchu;
  - **před nahráním ověří, že brána žije** (bez cookie 302 na rozcestník); jinak
    odmítne. `.htaccess` nikdy nenahraje ani nepřepíše;
  - po nahrání ověří soubory (s platným tokenem stejně jako `verify_gate`).
- Cílová složka je ve skriptu jedna proměnná (`test-scenario`), aby se při zveřejnění
  dala změnit. Místní zdrojová složka v repu je `scenario/`; cesty ke sdíleným souborům
  (`../css`, `../js`) fungují z obou.
- `tools/make_snapshot.sh` přepíše existující složku jen tehdy, když je to snímek
  (`"snapshot"` v manifestu), takže `test-scenario` neohrozí; beze změny.

### 6.3 Stránka (`scenario/` v tomto repu)

```
scenario/
  index.html            # načte ../css/style.css, ../js/colors.js, ../js/geo.js,
                        #   ../js/boundaries.js + vlastní soubory níže
  css/scenario.css
  js/…                  # data (manifest, grid, soubory, cache), mapa (kopie
                        #   CanvasOverlay + initSmoothZoom, render s ořezem na ČR),
                        #   ovládání (roky, období, režim, přehrávání), hodnota pod
                        #   kurzorem a připnutí, graf, About
```

- **Hlavička** jako u předpovědi: loga ČZU a Chytrá krajina 2030+ (odkazy), název
  „Climate scenarios for Czechia“, výběr scénáře, přepínač veličiny
  `Mean | Max | Min | Precip | Indices ▾`, výběr období, přepínač `Values / Change`,
  čip About.
- **Spodní panel**: přehrát/zastavit, ±1 rok, velký popisek („Summer 2063“, s průměrem
  „Summer 2054–2073, 20-year mean“), podřádek (scénář, režim, reference), posuvník
  2015–2099 s desetiletými značkami a značkou současného roku, volba „20-year mean“,
  úzká legenda a řádek s kreditem. Kompaktní režim a telefonní rozvržení jako
  u předpovědi.
- **Mapa**: rastr převzorkovaný přes `geo.js` (`makeLocator`, `buildWarp`), bilineární
  interpolace jako u předpovědi, **barevná vrstva oříznutá hranicí ČR**, čára hranice.
  Obrys povodí Ohře se ukáže, když je v grafu vybrané povodí.
- **Klouzavý průměr**: centrované okno 20 let `[Y-9, Y+10]`; v tomto režimu jede
  posuvník po oknech 2015–2034 až 2080–2099 a popisek ukazuje rozsah okna.
- **Change**: teplota a indexy jako rozdíl (°C, dny), srážky jako změna v % vůči
  průměru 2015–2034 téže buňky, veličiny a období (u zimy 2016–2034).
- **Hodnota pod kurzorem a připnutí** jako u předpovědi: LAT, LON (ELEV, pokud je
  `hgt`), hodnota vrstvy; klik buňku připne a otevře graf.
- **Graf** (karta vlevo na počítači, celá obrazovka na telefonu, jako „Compare
  models“), otevírá ho tlačítko „Chart“ ve spodním panelu (bez bodu: průměr ČR) nebo
  klik na mapu; řídí se zvolenou veličinou, obdobím i režimem Values / Change;
  oblast `Czech Republic | Ohře basin | vybraná buňka`; pro každý scénář tenká
  čára ročních hodnot a silná čára dvacetiletého průměru; vyšrafovaná reference
  2015–2034; svislá čára roku z posuvníku; klik do grafu nastaví rok. Barvy scénářů podle
  vizuálního stylu IPCC AR6 pro SSP (ověřit v primárním zdroji). Průměr oblasti = prostý
  průměr buněk se středem uvnitř polygonu (buňky 9 km jsou nad ČR prakticky stejně velké;
  aproximace uvedená v About).
- **About**: metoda (WRF 4.7.1, 9 km, spektrální nudging, MPI-ESM1-2-HR r1i1p1f1,
  scénáře SSP), omezení (jeden model, bez opravy systematické chyby, srovnání s ČHMÚ
  normálem z §3, reference je začátek běhu, rok 2015 bez spin-upu, Tmax a Tmin
  z hodinových hodnot), citace a licence dat CMIP6 MPI-ESM1-2-HR **podle primárního
  zdroje** (WDC Climate / ESGF), kredit podkladové mapy Esri jako u předpovědi.
- **Výchozí stav**: viz §8.

### 6.4 Úpravy mimo `scenario/`

- `CLAUDE.md` (nová sekce o stránce scénářů,
  sdílené soubory), `.gitignore` (`scenario/data/` pro místní náhled),
  `tools/dev/test_server.py` (obsluha místní stage scénářů), kontrolní skript pro
  prohlížeč (rozšířit `check_page.py`, nebo nový `check_scenario.py`).
- Kořenové `index.html`, `css/`, `js/` předpovědi se **nemění**.

## 7. Ověření

- Převod: kontrolní průměry ČR (§3) a namátková kontrola tří buněk × tří kombinací
  veličina/období/rok proti přímému výpočtu z NetCDF.
- Prohlížeč (bezhlavý Chrome, 1440 × 900 a 390 × 700, snímky přes `image-reader`):
  žádné chyby JS; poloha rastru (jako `LOADED.reg`, do 0,5 buňky); posuvník, přehrávání,
  přepnutí scénáře drží rok, veličinu a období; průměr ČR v grafu = kontrolní průměr
  převodu; Change u 2015–2034 dává v průměru ČR nulu.
- Brána: `verify_gate` pro `/test-scenario/` projde; hlavní web vrací 200; `git diff` nemá
  změny v kořenových souborech předpovědi.

## 8. Rozhodnuto po návrhu (2026-12-13)

1. **Výchozí režim je Values** (uživatel odmítl otevírat v Change). Systematickou chybu
   modelu vysvětlí About. Výchozí stav: `ssp245`, průměrná teplota, rok, Values,
   posuvník na současném roce.
2. Převod smí běžet na skiritu (čte `SAMPLES/`, zapisuje jen do `SCENARIO/WEB/`).
3. Návrh schválen, stavět celé podle plánu.

## 9. Necháno na staviteli

Názvy souborů a funkcí v `scenario/js/`, přesné barevné rampy (podle skillu dataviz),
rozvržení detailů, formát grafu (SVG jako `ensemble.js`), zda `hgt` vzít z `wrfout`
nebo `geo_em` (jen pokud je to levné), podrobnosti `deploy_scenario.sh` a kontrolního
skriptu.
