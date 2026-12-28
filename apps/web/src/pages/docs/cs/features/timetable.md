---
title: Rozvrh
section: Funkce
order: 2
---

# Rozvrh

Hlavní stránka nabízí pohledy **Seznam předmětů**, **Můj rozvrh** a **Optimalizátor**. Mřížka rozvrhu zobrazuje pondělí až pátek od 07:30 do 20:00. Výběr se ukládá v tomto prohlížeči.

## Sestav rozvrh

1. V **Seznamu předmětů** rozbal předmět a prohlédni si detail, předpoklady a dostupné termíny.
2. Vyber čas přednášky, cvičení nebo semináře. Pokud předmět vyžaduje více typů výuky, vyber od každého jeden.
3. Chceš-li změnit čas, vyber jiný termín stejného typu. Aplikace původní výběr nahradí.
4. V **Mém rozvrhu** zkontroluj celý týden. Nad seznamem vidíš počet předmětů, kreditů a případné kolize.

Kliknutím na blok v rozvrhu zobrazíš čas, místnost, vyučujícího a detail předmětu a můžeš vybrat jiný termín. Křížkem předmět odebereš. Odebrání, vymazání i nahrazení rozvrhu můžeš hned potom **vrátit zpět**.

## Kolize a neúplné předměty

| Stav                 | Význam                                                         |
| -------------------- | -------------------------------------------------------------- |
| **Kolize**           | Vybrané termíny se časově překrývají.                          |
| **Kampusová kolize** | Mezi výukou ve dvou známých areálech VŠE je méně než 40 minut. |
| **Neúplný**          | Chybí požadovaný typ výuky, například cvičení.                 |
| **Vybrán**           | Aplikace nezjistila problém.                                   |

Aplikace rozpoznává žižkovské místnosti začínající `RB`, `NB`, `IB` nebo `SB` (a také Vencovského a Likešovu aulu) a místnosti na Jižním Městě začínající `JM`. Když areál místnosti nepozná, na přejezd neupozorní. Před zápisem zkontroluj konečný rozvrh v InSISu.

## Tažení k filtrování

V **Mém rozvrhu** táhni přes prázdnou část mřížky a potvrď **Hledat předměty**. Aplikace přepne do **Seznamu předmětů** a vyhledá termíny ve zvoleném dni a čase. Okno zrušíš nad seznamem nebo v sekci **Časové omezení**.

## Uložené rozvrhy

Z **Mého rozvrhu** můžeš uložit až pět pojmenovaných rozvrhů. Mezi nimi lze přepínat, duplikovat je pro zkoušení variant a mazat je. Ukládají se v tomto prohlížeči.

## Začít znovu

Tlačítkem **Vymazat rozvrh** v záhlaví (na telefonu v menu) odstraníš všechny vybrané předměty. Pokud máš otevřený uložený rozvrh, vyprázdní se i ten. Vymazání můžeš hned potom vrátit zpět. Tlačítko **Změnit plán** tě po potvrzení vrátí do průvodce a smaže aktuální rozvrh, volbu studijního plánu a označení dokončených předmětů. Uložené rozvrhy ti zůstanou.

## Sdílení a export

- **Sdílet rozvrh** vytvoří krátký odkaz na rozvrh jen pro čtení. Kdo má odkaz, může rozvrh zobrazit a uložit si kopii mezi své rozvrhy. Odkaz proto sdílej vědomě.
- **Exportovat do kalendáře** nabídne data plánovaného semestru, která si podle harmonogramu fakulty uprav. Pak stáhneš soubor `.ics`, nebo zkopíruješ odkaz, přes který se kalendář načte sám.
- **Uložit jako obrázek** uloží obrázek rozvrhu.

## Obnovení údajů o předmětu

Rozbal předmět a ikonou obnovení si vyžádej aktuální údaje z InSISu. Po dokončení se detail aktualizuje. Opakované obnovení omezuje časový odstup; aplikace ukazuje zbývající dobu.

## Předpoklady

Pokud InSIS uvádí předpoklady, detail předmětu je rozděluje na povinné, vylučující po absolvování, vylučující souběžné studium a doporučené. Když z povinných stačí jeden, nadpis to říká. Kliknutím na propojený kód předmět vyhledáš. Filtrování podle splněných předmětů používá i odpovídající údaje o předpokladech.

## Hodnocení studentů

Sloupec **Studolog** a rozbalený řádek ukazují hodnocení a obtížnost předmětu ze [Studologu](https://studolog.cz), pokud je předmět na Studologu hodnocený. Hodnocení přidávají studenti na Studologu, Kreditožrouti je jen zobrazují. Hodnocení obnovujeme zhruba jednou týdně. Kliknutím na záhlaví sloupce seřadíš předměty podle hodnocení; předměty bez hodnocení jsou vždy na konci. Podle hodnocení a obtížnosti můžeš také [filtrovat](/docs/cs/features/filters#vybírej-podle-hodnocení).

## Označit jako dokončený

Použij **Označit jako dokončené** v rozbaleném řádku nebo označ více předmětů ve čtvrtém kroku průvodce. Dokončené předměty se v seznamu nezobrazují. Volbou **I dokončené** je najdeš a můžeš označení zrušit.
