---
title: Rozvrh
section: Funkce
order: 2
---

# Rozvrh

Hlavní stránka nabízí pohledy **Seznam předmětů**, **Můj rozvrh** a **Optimalizátor**. Mřížka rozvrhu zobrazuje pondělí až pátek od 07:30 do 20:00. Výběr se ukládá v tomto prohlížeči.

## Sestav rozvrh

1. V **Seznamu předmětů** rozbal předmět a prohlédni si detail, předpoklady a dostupné rozvrhové akce.
2. Vyber čas přednášky, cvičení nebo semináře. Pokud předmět vyžaduje více typů výuky, vyber od každého jeden.
3. Chceš-li změnit čas, vyber jinou akci stejného typu. Aplikace původní výběr nahradí.
4. V **Mém rozvrhu** zkontroluj celý týden. Panel vybraných předmětů ukazuje akce a celkový počet ECTS.

Kliknutím na blok v rozvrhu zobrazíš čas, místnost, vyučujícího a detail předmětu. V panelu můžeš hledat předměty ve stejném časovém okně nebo předmět odebrat.

## Kolize a neúplné předměty

| Stav                  | Význam                                                         |
| --------------------- | -------------------------------------------------------------- |
| **Konflikt**          | Vybrané akce se časově překrývají.                             |
| **Areálový konflikt** | Mezi výukou ve dvou známých areálech VŠE je méně než 40 minut. |
| **Neúplný**           | Chybí požadovaný typ výuky, například cvičení.                 |
| **Vybrán**            | Aplikace nezjistila problém.                                   |

Aplikace rozpoznává žižkovské místnosti začínající `RB`, `NB`, `IB` nebo `SB` (a také Vencovského a Likešovu aulu) a místnosti na Jižním Městě začínající `JM`. Když areál místnosti nepozná, na přejezd neupozorní. Před zápisem zkontroluj konečný rozvrh v InSISu.

## Tažení k filtrování

V **Mém rozvrhu** táhni přes prázdnou část mřížky a potvrď **Hledat předměty**. Aplikace přepne do **Seznamu předmětů** a vyhledá akce ve zvoleném dni a čase. Okno smažeš v sekci **Časové omezení** nebo pomocí **Vymazat vše**.

## Uložené rozvrhy

Z **Mého rozvrhu** můžeš uložit až pět pojmenovaných rozvrhů. Mezi nimi lze přepínat, duplikovat je pro zkoušení variant a mazat je. Ukládají se v tomto prohlížeči.

## Začít znovu

Tlačítkem **Vymazat rozvrh** v záhlaví odstraníš všechny vybrané předměty. Tlačítko **Změnit plán** tě vrátí do průvodce a zároveň smaže aktuální rozvrh, volbu studijního plánu a označení splněných předmětů. Obě akce vyžadují potvrzení. Pokud je aktivní uložený rozvrh, vymazání odstraní předměty i z něj. Chceš-li si ho ponechat, nejprve ulož samostatnou kopii.

## Sdílení a export

- **Sdílet** vytvoří krátký odkaz na rozvrh jen pro čtení. Kdo má odkaz, může rozvrh zobrazit a uložit si kopii do svého prohlížeče. Odkaz proto sdílej vědomě.
- **Export do kalendáře** otevře dialog pro kontrolu událostí a dat semestru. Pak stáhne soubor `.ics` nebo vytvoří odkaz pro odběr kalendáře.
- **Export obrázku** uloží obrázek rozvrhu.

## Obnovení údajů o předmětu

Rozbal předmět a ikonou obnovení si vyžádej aktuální údaje z InSISu. Po dokončení se detail aktualizuje. Opakované obnovení omezuje časový odstup; aplikace ukazuje zbývající dobu.

## Předpoklady

Pokud InSIS uvádí předpoklady, detail předmětu je rozděluje na povinné, vylučující po absolvování, vylučující souběžné studium a doporučené. Kliknutím na propojený kód předmět vyhledáš. Filtrování podle splněných předmětů používá i odpovídající údaje o předpokladech.

## Hodnocení studentů

Sloupec **Studolog** a rozbalený řádek ukazují hodnocení a obtížnost předmětu ze [Studologu](https://studolog.cz), pokud je předmět na Studologu hodnocený. Hodnocení přidávají studenti na Studologu, Kreditožrouti je jen zobrazují. Hodnocení se načítá pro předměty, které máš na obrazovce, takže se může objevit chvíli po seznamu. Řadit ani filtrovat podle něj Studolog nedovoluje.

## Označit jako splněný

Použij **Označit jako splněný** v rozbaleném řádku nebo označ více předmětů ve čtvrtém kroku průvodce. Splněné předměty lze v seznamu skrýt. Přepínačem **Zobrazit splněné předměty** je najdeš a můžeš označení zrušit.
