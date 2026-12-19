# Overenie Prestup BK

[Späť na projekt](../README.md) · [Metodika](metodika.md)

Kontrola prebehla **12. 12. 2026** na Windows s Node.js 24.22.3, npm 11.6.2, Playwright 1.62.1 a Microsoft Edge 159.0.4402.55.

## Doplnená kontrola 18. 12. 2026

- Prešlo 20 testov v Node.js a 11 scenárov Edge 159.0.4402.55 s lokálnymi dátami. Pridané prípady overili presný bod nástupu, prestupnú rezervu po sekundách, zostávajúci počet prestupov, polnoc a opakovanú hodinu, návrat ku konkrétnemu tlačidlu aj rozpracovaný formulár. Príkazy na spustenie sú uvedené nižšie.
- Pri šírkach 288, 375, 740, 956, 1110 a 1366 px v slovenčine alebo angličtine prebehlo aj porovnanie troch stavov. Pôvodná cesta, náhradné spojenie a posun o 20 minút boli bez nálezov axe-core v kontrolovaných pravidlách A, AA a odporúčaniach. Obe tlačové zostavy ukážkovej trasy sa zmestili na jednu stranu A4. Ide o vybrané scenáre.
- Samostatná kontrola v Edge stiahla iba dva súbory GTFS priamo z ArcGIS. V poriadku na 21. 12. 2026 pri trase Stupava, Centrum – Bratislava, Most SNP vyšla linka 219 o 07:06. Pri príchode na Patrónku o 07:30 a odchode linky 37 o 07:33:45 ostalo po trojminútovej rezerve a nulovom odhade chôdze 45 sekúnd. Ďalší odchod z rovnakého bodu bol o 07:40:45. Návrat obnovil pôvodnú cestu. Vyhľadanie ani návrat neodoslali ďalšiu požiadavku mimo zariadenia. Časy sa s novým poriadkom môžu zmeniť.

## Opakovateľné testy bez externých poriadkov k 12. 12. 2026

Z koreňa repozitára pri nainštalovanom Edge spustite nasledujúce príkazy.

```sh
npm ci --ignore-scripts
npm test
npm run test:browser
```

- **17 testov v Node.js.** Overujú CSV, ZIP s kompresiou aj bez nej, poškodený obsah, časové pásmo a zmeny času, sviatky, nástupištia, vyhľadanie zastávok bez diakritiky, telefonicky objednávané zastavenie, prestupy s chôdzou aj vo vozidle, nočné spoje, obmedzenia vyhľadávania a statický server.
- **10 scenárov v Edge.** Kontrolujú ukážkovú sieť, klávesnicu, dotyk, zmenu jazyka, tlač, príklady, mapu, výpadok siete, neplatný súbor, zrušenie prenosu, starý poriadok, obnovu a vloženie v portfóliu. Prehliadač zachytí požiadavky na zdroje a odpovie vymyslenými GTFS súbormi zostavenými v pamäti. Nevyžaduje sa spojenie s ArcGIS.
- Pri konci platnosti sa kontroluje posledný možný nástup po polnoci, zrušený deň, zakázaný nástup aj jarný posun hodín. V jesennom scenári odchádzajú dve linky o 02:10:15 v rôznych hodinách. Posun o šesť hodín v oboch smeroch, ručný výber, zobrazenie pri šírke 288 px a jednostranová tlač rozlišujú prvý a druhý výskyt.
- Všetkých 27 kontrol prešlo. Test statickej stránky overuje aj to, že žiadne zadávané názvy neodchádzajú ako vyhľadávacie požiadavky.

Premenná `CHANNEL` vyberá kanál Playwrightu. Predvolený je `msedge`. Pri inom prostredí je možné použiť napríklad nainštalovaný Chrome s `CHANNEL=chrome`. Premenná `QA_BASE` má obsahovať adresu priečinka aplikácie s koncovým lomítkom. Bez nej sa použije dočasný lokálny server na voľnom porte.

## Živé načítanie

Desiaty scenár v Edge vyžaduje vedomé zapnutie prenosu z verejných zdrojov. V PowerShelli ho možno spustiť nasledujúcim príkazom.

```powershell
$env:CHANNEL = 'msedge'
$env:LIVE_GTFS = '1'
node tests/browser.mjs
```

Pri kontrole prešlo aj toto načítanie. Obe priame odpovede CORS obsahovali očakávané ZIP dáta. Test overuje adresy, metódu GET, neprítomnosť cookies a referera, dostupnosť oboch poriadkov, trasu z aktuálneho príkladu a výstup na A4. Externá služba, platnosť a názvy zastávok sa môžu neskôr zmeniť.

## Porovnanie nezávislým výpočtom

Na porovnanie treba nainštalovaný Python 3.11 alebo novší s údajmi časového pásma `Europe/Bratislava` a dva aktuálne archívy z [IDS BK](https://www.idsbk.sk/system/open-data/). Uložte ich mimo repozitára a odovzdajte cestu k regionálnemu súboru ako prvú.

```sh
python tests/reference.py /path/to/region.zip /path/to/city.zip --monday 2026-12-14
```

Pri novších súboroch zvoľte pondelok v spoločnom období oboch poriadkov. Scenáre siahajú od soboty pred týmto dátumom do 25. dňa po ňom. V prípade chýbajúcej databázy časových pásiem možno do testovacieho prostredia Pythonu doinštalovať balík `tzdata`.

[Referenčný program](../tests/reference.py) používa štandardné moduly Pythonu na rozbalenie, čítanie CSV a časové pásmo. Postupuje od východiska dopredu. Aplikácia začína na strane cieľa. Pri každom prestupe prenesie na dosiahnuteľné nástupištia čas pripravenosti a najneskorší možný odchod z východiska. Na rovnakých vstupoch spustí aj [produkčný výpočet v Node.js](../tests/compare.mjs). Oba varianty majú rovnaké verejné predpoklady o prestupoch.

| Kontrolovaný súbor | SHA-256 |
| --- | --- |
| RAD | `3413e2dd66cd4143583af3e546be7a7a553861804fe4cb01f93a68d964b434ff` |
| MHD | `c82e5a7ea8d63f7e1d9bfc206bca24c5d8dd7b3cb797eb9ea9641f03a80e0847` |

**Výsledok bol zhodný v 22 z 22 prípadov.** Porovnanie zahŕňalo 1 118 skupín zastávok a celkový počet 460 možností naprieč otázkami. Pri 452 výsledkoch sa porovnával odchod, príchod aj počet prestupov. Jedna otázka vrátila 68 možností a aplikácia z nej sprístupnila prvých 60. Dva prípady boli bez spojenia. Štyri scenáre vrátili aj pokračovanie vo vozidle pod iným číslom linky. Dátumy zahŕňali víkend, pracovný deň, Štedrý deň, Vianoce a Nový rok.

Zhodný výpočet nepotvrdzuje aktuálnu premávku ani schodnosť konkrétnej prestupnej cesty. Nezávislý prepočet kontroluje trojice časov a prestupov, pričom výber medzi časovo rovnocennými vozidlami sa môže líšiť.

## Doplnková vizuálna kontrola

- Pri dvoch jazykoch, ukážke a piatich reálnych trasách sa otestovalo 264 kombinácií šírky a obsahu od 320 do 1 440 CSS pixelov. Kontrola nezistila vodorovné pretečenie ani prekrytie času so symbolom zastávky.
- Axe-core 4.14.1 nezistil porušenie v jedenástich kontrolovaných stavoch vrátane našepkávania, mapy, mobilnej verzie a údajov o platnosti. Automatická kontrola nepokrýva všetky potreby používateľov čítačiek.
- Tlač trasy Pezinok – Bratislava s dvoma prestupmi sa vizuálne skontrolovala na jednom liste A4. Ukážkové spojenia nesú aj na papieri varovanie, že sú vymyslené.
