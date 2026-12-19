# Prestup BK

[Spustiť plánovač](https://ivan-beneda.vezen.chatgpt.site/play/prestup-bk/?lang=sk) · [English planner](https://ivan-beneda.vezen.chatgpt.site/play/prestup-bk/?lang=en) · [Portfólio](https://ivan-beneda.vezen.chatgpt.site/?p=prestup-bk)

**Ktorým autobusom zo Stupavy stihnem prestup na Patrónke?** Prestup BK porovná spoje regionálnych autobusov a bratislavskej MHD. Pri každej možnosti ukáže odchod, príchod, linky, nástupištia, čas na prestup a odhad presunu. Na preskúmanie trasy slúži schéma zastávok, na cestu si možno vytlačiť vybrané spojenie.

![Stupava, Centrum – Bratislava, Most SNP s prestupom na Patrónke. Ukážka výpočtu pre 21. december 2026.](docs/preview.webp)

[Mobilný pohľad](docs/phone.webp) · [Detail zastávok](docs/diagram.webp) · [Zdroje a metodika](docs/metodika.md) · [Reprodukcia testov](docs/tests.md)

## Prvá cesta

1. **Vyskúšajte prestup bez sťahovania.** Úvodná sieť má vymyslené názvy, linky aj časy. Na trase Javorové – Brehov pri odchode od 07:00 zmeňte rezervu z troch na osem minút a vyhľadajte spojenie. Výhodnejší bude priamy autobus.
2. **Na cestu v kraji zvoľte Načítať poriadky IDS BK.** Prehliadač stiahne dva verejné súbory GTFS priamo z ArcGIS. Pri poslednej kontrole mali spolu približne 8 MB. Ak dostupné dáta nepokrývajú dnešok, aplikácia ukáže obdobie platnosti a zvolený náhradný dátum.
3. **Zadajte obec alebo zastávku.** Vyhľadávanie rozumie aj textu bez diakritiky, skratke BA a názvu Nivy. Návrh potvrďte kliknutím alebo šípkami a Enterom. Zvoľte dátum, čas, najviac dva prestupy a rezervu navyše k odhadu presunu.
4. **Porovnajte možnosti.** Každé hľadanie pokrýva šesť hodín odchodov. Pri nočnej ceste znamená `+1` nasledujúci deň. Aj po poslednom dni premávky môžete vyhľadať zostávajúce nočné odchody. Pri jesennom posune hodín rozlíšite prvý výskyt času podľa A (UTC+2) a druhý podľa B (UTC+1). Po otvorení mapy vyberte zastávku zo zoznamu a skontrolujte jej polohu.

5. **Ak spoj zmeškáte, otvorte Ďalší spoj.** Na farebnej osi pri prestupe sú samostatne uvedené odhad chôdze, vami zvolená rezerva a zostávajúci čas. Pri ukážkovej ceste o 07:06 je na prestup sedem minút. Po minúte chôdze a trojminútovej rezerve ostávajú tri minúty. Po zmeškaní spoja o 07:28 sa dá pokračovať o 07:43. Ak budete na nástupišti až o 20 minút neskôr, ďalšia možnosť je o 07:58. Po návrate ostáva zachovaný výber aj otvorené medzizastávky.

## Čo výsledok znamená

Plánovač spracúva cestovné poriadky. Nezahŕňa vlaky, cestovné, aktuálne meškania ani výluky. Schéma spája súradnice zastávok úsečkami. Čas na prestup je odhad. Prekážky na trase a bezbariérovosť nie sú overené. Pred odchodom si spojenie potvrďte u dopravcu.

Údaje poskytuje [IDS BK](https://www.idsbk.sk/system/open-data/). Spracované údaje MHD pochádzajú od [Dopravného podniku Bratislava, a. s.](https://www.arcgis.com/home/item.html?id=aba12fd2cbac4843bc7406151bc66106) pod licenciou [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Snímky obrazovky vznikli **18. 12. 2026** z poriadkov stiahnutých priamo v Edge pre pondelok 21. decembra. Časy ukazujú plánovaný priebeh z konkrétnej verzie dát. [Garancie nadväzností zverejňuje IDS BK](https://www.idsbk.sk/cestovne-poriadky/garancia-nadvaznosti/). Výpočet nepredpokladá, že vodič počká.

Nezávislý portfóliový projekt vytvorený s pomocou AI. IDS BK ani dopravcovia aplikáciu neprevádzkujú.

## Lokálne spustenie

Stačí Node.js 24 alebo novší. Aplikácia nemá prevádzkové závislosti ani zostavovací krok.

```sh
node server.mjs
```

Otvorte [slovenskú](http://127.0.0.1:4204/?lang=sk) alebo [anglickú verziu](http://127.0.0.1:4204/?lang=en). Port sa dá zmeniť premennou `PORT`. Na testy v prehliadači slúži Playwright.

```sh
npm ci --ignore-scripts
npm test
npm run test:browser
```

Priečinok `web/` obsahuje statickú aplikáciu. Výpočty aj rozbalenie GTFS prebiehajú vo Web Workeri. Server číta len verejné súbory. Nepoužíva databázu, kľúče ani vzdialenú službu na vyhľadávanie. Pravidlá hostovania sú v [metodike](docs/metodika.md#nasadenie).

## English

Choose **Load IDS BK timetables** to download the regional and city schedules directly from ArcGIS. The initial practice network is fictional. Select the stops, departure date and time, transfer limit and an extra interchange buffer. Open the stop diagram or print a journey. Overnight departures remain searchable after the final service day. When clocks go back, A (UTC+2) and B (UTC+1) distinguish the first and second occurrences of the same time. Buses, trams and trolleybuses are included. Trains, fares, live delays and disruption alerts are outside the planner’s scope.

Search terms stay in the browser. Closing the tab releases the in-memory timetable. This independent, AI-assisted portfolio project is unaffiliated with IDS BK and operators. Adapted Bratislava transit data by [Dopravný podnik Bratislava, a. s.](https://www.arcgis.com/home/item.html?id=aba12fd2cbac4843bc7406151bc66106) is credited under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
