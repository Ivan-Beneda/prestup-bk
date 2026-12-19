# Údaje a rozhodovanie o spojoch

[Späť na projekt](../README.md) · [Testovanie](tests.md)

## Zdroje

Dátum kontroly je **12. 12. 2026**. [Otvorené dáta IDS BK](https://www.idsbk.sk/system/open-data/) uvádzajú priame odkazy na dva cestovné poriadky GTFS. Prestup BK si po pokyne cestujúceho stiahne celé súbory. Nasledujúce počty a rozsahy platia iba pre kontrolované verzie.

| Súbor | Kalendár premávky | Linky | Spoje | Riadky stop_times | Nástupištia |
| --- | --- | ---: | ---: | ---: | ---: |
| [Regionálne autobusy](https://bidsk.maps.arcgis.com/sharing/rest/content/items/5d604594faec4147b37a37adf9a94da5/data) | 1. 12. 2026 – 31. 3. 2027 | 68 | 8 235 | 146 814 | 1 156 |
| [MHD Bratislava](https://www.arcgis.com/sharing/rest/content/items/aba12fd2cbac4843bc7406151bc66106/data) | 7. 12. 2026 – 31. 12. 2027 | 91 | 36 286 | 713 649 | 1 374 |

- **Regionálne autobusy.** V archíve sú uvedení dopravcovia ARRIVA Mobility Solutions a DOMINIQ. [Regionálny záznam ArcGIS](https://bidsk.maps.arcgis.com/sharing/rest/content/items/5d604594faec4147b37a37adf9a94da5?f=json) mal pole `licenseInfo` pri kontrole nevyplnené. Služba uvádzala poslednú úpravu záznamu 1. 12. 2026 o 10:14 UTC.
- **Mestská doprava.** Vydavateľom je Dopravný podnik Bratislava, a. s. [Mestský záznam ArcGIS](https://www.arcgis.com/sharing/rest/content/items/aba12fd2cbac4843bc7406151bc66106?f=json) uvádzal [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) a poslednú úpravu 4. 12. 2026 o 05:00 UTC. Verzia v `feed_info.txt` bola `20261202100435`. Aplikácia spracúva kalendár, spája nástupištia, počíta kombinácie spojov a kreslí vlastnú schému. Aj snímky v dokumentácii sú výstupom tohto spracovania.
- **Zastávky na znamenie.** Poznámka pre cestujúcich vychádza z [pokynov IDS BK](https://www.idsbk.sk/informacie/zastavky-na-znamenie/).
- **Technický význam polí.** Implementácia používa [referenciu GTFS Schedule](https://gtfs.org/documentation/schedule/reference/) vrátane pravidiel pre prevádzkový deň, výnimky, možnosti nástupu a pokračovanie vo vozidle.

Dátum úpravy záznamu v katalógu, čas stiahnutia a platnosť poriadku sú tri rôzne údaje. V rozhraní sa zobrazuje čas stiahnutia a rozsah skutočne dostupných dní premávky. Novší archív môže zmeniť názvy, zastávky, formát aj výsledky. Verejné archívy nie sú súčasťou repozitára ani servera.

## Postup výpočtu

### Načítanie

`web/worker.js` postupne vyžiada oba zdroje z pevného zoznamu v `web/sources.js`. Pri zlyhaní jedného uvedie chýbajúcu časť siete. Ak neuspeje ani jeden, zostane dostupná ukážka alebo predtým stiahnutý poriadok. Obnova znovu načíta dáta, predchádzajúci výber zachová iba pri zhodných zastávkach a dostupnom dátume.

`web/archive.js` číta centrálny adresár ZIP a podporované textové súbory v koreňovom priečinku. Overuje dĺžky a CRC-32. Používa vstavanú dekompresiu Deflate. Stiahnutý archív má limit 18 MiB, spracované texty spolu 100 MiB. `web/timetable.js` číta UTF-8 a CSV vrátane úvodzoviek. Časy a odkazy na nástupištia ukladá do číselných polí.

Ide o implementáciu pre overené dva zdroje. Očakáva zoradené volania zastávok pri každom spoji, samostatné zastávky bez hierarchie, explicitné časy a pásmo `Europe/Bratislava`. Frekvenčné služby, vnorené stanice, ďalšie druhy dopravy a nepodporované obmedzenia v `transfers.txt` spôsobia odmietnutie príslušného súboru.

### Čas a kalendár

1. Výber dátumu a času sa vyhodnocuje v pásme Bratislavy aj pri inom nastavení zariadenia. Voľba **Teraz** zaokrúhli čas nahor na celú minútu. Po prvom načítaní skutočných dát sa použije aktuálny čas, ak spoločné pokrytie zahŕňa daný deň. Príklady majú vlastné pevné časy.
2. V `calendar.txt` sa kontroluje deň týždňa a interval platnosti. Výnimka v `calendar_dates.txt` má prednosť. Pridaný spoj sa môže objaviť aj mimo bežného týždňa. Prehľad platnosti vychádza z prevádzkových dní, v ktorých má konkrétny súbor aspoň jednu aktívnu službu so spojmi.
3. Časy do `47:59:59` sa počítajú v sekundách od miestneho poludnia prevádzkového dňa mínus dvanásť hodín. Výpočet zahŕňa aj susedné prevádzkové dni. Napríklad `24:20` je nočný odchod predchádzajúceho poriadku. Pri jarnej zmene sa neexistujúci čas odmietne. Pri opakovaní hodiny na jeseň používa ručne zadaný čas prvý výskyt. Voľba **Teraz** aj posuny medzi výsledkami pracujú s presným okamihom, takže šesťhodinové intervaly na seba nadväzujú. Písmená A (UTC+2) a B (UTC+1) rozlišujú obidva výskyty v zozname, detaile a na výtlačku.
4. Ak sa platnosti neprekrývajú s dneškom, odporúčanie vezme najbližší budúci spoločný deň alebo posledný spoločný deň. Ak spoločný deň chýba, pracuje s dátumami dostupnými aspoň v jednom zdroji. V rozhraní zostáva uvedené, ktorá časť siete chýba. Na hranici poriadku môže chýbať nadväzujúci prevádzkový deň.
5. Posledný dátum vyhľadávania zohľadňuje aj nočné odchody po skončení kalendára premávky. Pri každom zdroji sa preveria posledné dva aktívne dni vrátane výnimiek. Čas posledného možného nástupu sa prevedie do miestneho času. Konečná, zákaz nástupu a nástup len po telefonickom objednaní túto hranicu neposúvajú. V zobrazení platnosti zostávajú pôvodné dni premávky.

### Zastávky a prestupy

- Názvy mestskej dopravy dostanú pri porovnaní predponu Bratislava. Mená sa porovnávajú bez diakritiky a s jednotnými oddeľovačmi. Bratislava, AS je pri vyhľadávaní spojená so zastávkou Bratislava, Autobusová stanica. Detail zachová názov a označenie nástupišťa z príslušného súboru.
- Jednu skupinu môžu vytvoriť rovnako pomenované nástupištia, ak medzi žiadnou dvojicou nie je viac než 500 m. V kontrolovaných dátach vzniklo 1 118 skupín, z toho 73 spoločných pre oba zdroje. Spojenia medzi odlišne pomenovanými miestami sa skúšajú pri konkrétnych odporúčaných dvojiciach spojov typu 0 vo vzdialenosti do 350 m.
- Odhad presunu v minútach je `ceil(1,35 × priama vzdialenosť v metroch / 70)`. Vzdialenosť je zaokrúhlená na celý meter v lokálnej projekcii. Medzi Bratislava, AS a povrchovými zastávkami sa pridajú tri minúty. Ide o zvolené predpoklady aplikácie. Priechodnosť, schody, podchody a prístupnosť nie sú z údajov známe.
- K odhadu sa pripočíta cestujúcim zvolená rezerva. Napríklad pri 51 m je odhad jedna minúta. S rezervou tri minúty sa skúšajú odchody najskôr po štyroch minútach od príchodu.
- Nástup alebo výstup zakázaný hodnotou 1 a telefonicky objednávaný hodnotou 2 sa vynechá. Hodnota 3 pripúšťa dohodu s vodičom. Pri jednoznačnom prepojení typu 4 na rovnakom nástupišti a v rovnakej službe pokračuje cestujúci vo vozidle. Číslo linky sa môže zmeniť. Kontrolovaný regionálny súbor obsahoval 599 takýchto prepojení.

### Porovnanie ciest

`web/planner.js` hľadá odchody v intervale šiestich hodín od zadaného času vrátane začiatku. Jedna cesta môže od prvého nástupu po cieľ trvať najviac štyri hodiny. Používateľ povoľuje nula až dva prestupy.

Prvý priechod spracuje každý spoj odzadu a skúša priame cesty do cieľa. Pre každé nástupište sa vytvorí zoznam možných odchodov. Pri každej položke si algoritmus pamätá najlepší dojazd spomedzi tejto a všetkých neskorších možností. Pri ďalšom priechode sa preto po pripočítaní prestupného času dá binárnym vyhľadaním nájsť aj neskorší rýchlejší spoj. Každý ďalší priechod pridá možnosť jedného prestupu.

Výsledok uprednostňuje skorší príchod, neskorší odchod a menej prestupov. Ak iná cesta vo všetkých troch kritériách dosahuje aspoň rovnaké hodnoty, stačí jedna z nich. Pri zhodách má prednosť aj kratší odhad presunu. Zoradenie začína najskorším príchodom. Rozhranie sprístupní najviac 60 možností po štyroch na stranu.

### Ďalší spoj po zmeškanom prestupe

Overenie 18. 12. 2026 vychádza z [otvorených dát IDS BK](https://www.idsbk.sk/system/open-data/), [garancií nadväzností](https://www.idsbk.sk/cestovne-poriadky/garancia-nadvaznosti/) a z rozlíšenia bodu nástupu a názvu stanice v [referencii GTFS](https://gtfs.org/documentation/schedule/reference/#stopstxt). Pri návrhu ovládania sme porovnali aj [plánovač TfL](https://tfl.gov.uk/plan-a-journey/), ktorý rozlišuje rýchlosť cesty, počet prestupov a chôdzu.

- Rozklad času odpočíta od rozdielu plánovaného príchodu a odchodu odhad presunu a zvolenú rezervu. Pri zhode súradníc môže byť odhad nula minút. Ani v takom prípade nemožno vyvodiť, že fyzicky netreba prejsť na iné miesto. Čas navyše je výsledkom výpočtu bez údajov o meškaniach.
- Po kliknutí na **Ďalší spoj** sa vyhľadá nová cesta do pôvodného cieľa z rovnakého bodu nástupu daného súboru GTFS. Rovnomenné stanice a nástupištia v inom súbore sa nezahrnú. Iný možný spoj z vedľajšieho nástupišťa preto môže chýbať. Výber je obmedzený počtom prestupov, ktorý ostal po pôvodne plánovanom prestupe. Pri priebežnom vozidle sa prestup nespotrebuje.
- **Hneď** vyberie odchody striktne po zmeškanom spoji. Pri pridaní 5, 10, 20 alebo 30 minút je hraničný odchod zahrnutý. Tento údaj udáva, kedy už cestujúci stojí na nástupišti, preto sa na prvý nástup nepripočítava ďalší presun. Výpočet ide po sekundách aj pri zmene času a po polnoci. Hľadanie pokračuje najviac šesť hodín.
- Pôvodná cesta a rozbalené detaily zostávajú iba v pamäti karty. Po zmene poriadkov sa výber zruší. Číselný identifikátor bodu sa neprenáša medzi rôznymi verziami dát.

### Schéma a tlač

Schéma zachováva sever hore. Spája iba polohy navštívených zastávok. Nepoužíva mapové dlaždice ani geometriu ulíc. Farby rozlišujú úseky vybranej cesty. A a B označujú začiatok a koniec, čísla sú prestupy. Nástupište má vlastnú skratku pri názve. Na tlač ide iba vybraná cesta s dátumom, zdrojom a potrebnými prestupmi.

## Vizuálne východiská

Ako kontext slúžili [Východiská pre dizajn manuál IDS BK, strany 3 – 5](https://www.idsbk.sk/download/az1f001rx41d.pdf#page=3) a [opis označenia zastávky](https://www.idsbk.sk/download/7pe0001kj41d.pdf#page=9). Projekt používa vlastnú značku, piktogramy a ilustráciu panorámy Bratislavy. Nepoužíva oficiálne logo.

Písma [Roboto](https://fontsource.org/fonts/roboto) a [Roboto Condensed](https://fontsource.org/fonts/roboto-condensed) sú lokálne súbory WOFF2 s latinkou a rozšírenou latinkou z balíkov Fontsource Variable 5.3.1. Licencie sú priložené v [Roboto OFL](../web/roboto-OFL.txt) a [Roboto Condensed OFL](../web/roboto-condensed-OFL.txt).

## Nasadenie

Stačí sprístupniť súbory `web/` na rovnakom pôvode cez HTTPS alebo lokálne HTTP. Modulové skripty potrebujú MIME typ JavaScriptu a worker musí byť dostupný vedľa `app.js`. Plánovač nemá serverovú vyhľadávaciu službu. Pri vkladaní do portfólia sú dôležité tieto pravidlá CSP.

```text
worker-src 'self'
connect-src 'self' https://bidsk.maps.arcgis.com https://www.arcgis.com
```

Načítanie údajov potrebuje CORS a podporu `DecompressionStream('deflate-raw')`. Aplikácia neposiela cookies ani referer na ArcGIS. Externá služba pri stiahnutí dostáva bežné sieťové údaje požiadavky vrátane adresy IP a pôvodu. Zvolené zastávky, čas, prestupy a výsledky zostávajú v pamäti karty. Nie je tu geolokácia, analytika ani trvalé ukladanie histórie.

Rozhranie používa `?lang=sk` alebo `?lang=en`. Po vykreslení nastaví `body.dataset.ready` na `true`. Rodičovi na rovnakom pôvode oznamuje výšku prvku `main#app` správou `{kind: "lab-height", value: výška}`. Natívne dialógy ostávajú pri rolovaní v zobrazenej časti rámca.
