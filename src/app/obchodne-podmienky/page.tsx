"use client";

import React from "react";
import Link from "next/link";

export default function ObchodnePodmienkyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* HEADER */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3">
            <img
              src="/festivo-logo-light.svg"
              alt="Festivo.sk Logo"
              className="h-12 w-auto object-contain"
            />
          </Link>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
            >
              🖨️ Vytlačiť VOP
            </button>
            <Link
              href="/"
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-teal-700 text-white font-bold text-xs transition"
            >
              &larr; Späť na hlavnú stránku
            </Link>
          </div>
        </div>
      </header>

      {/* MAIN VOP DOCUMENT */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 shadow-sm space-y-8 text-sm leading-relaxed text-slate-700">
          <div className="border-b border-slate-200 pb-6">
            <span className="inline-block px-3 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-extrabold uppercase tracking-wider mb-3">
              Platné a účinné znenie
            </span>
            <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
              Všeobecné obchodné podmienky portálu FESTIVO.SK
            </h1>
            <p className="text-xs text-slate-500 mt-2">
              Pre poskytovanie odborných administratívnych, procesných, normatívnych a IT služieb
              pre územnú samosprávu (obce a mestá) v Slovenskej republike.
            </p>
          </div>

          {/* ČLÁNOK I */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok I. Úvodné ustanovenia, identifikácia Poskytovateľa a vymedzenie subjektov
            </h2>
            <p>
              1. Tieto Všeobecné obchodné podmienky (ďalej len „<strong>VOP</strong>“) upravujú
              práva a povinnosti zmluvných strán pri poskytovaní služieb prostredníctvom webového
              portálu <strong>festivo.sk</strong> prevádzkovaného Poskytovateľom:
            </p>
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 grid sm:grid-cols-2 gap-x-6 gap-y-2 text-xs sm:text-sm">
              <div>
                <span className="text-slate-500">Obchodné meno:</span>{" "}
                <strong className="text-slate-900">Basha s.r.o.</strong>
              </div>
              <div>
                <span className="text-slate-500">Sídlo:</span>{" "}
                <strong className="text-slate-900">SNP 90, 919 04 Smolenice</strong>
              </div>
              <div>
                <span className="text-slate-500">IČO:</span>{" "}
                <strong className="text-slate-900">47 056 444</strong>
              </div>
              <div>
                <span className="text-slate-500">DIČ:</span>{" "}
                <strong className="text-slate-900">
                  2023739773 (Poskytovateľ nie je platcom DPH)
                </strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500">Zápis v registri:</span>{" "}
                <strong className="text-slate-900">
                  Obchodný register Okresného súdu Trnava, Oddiel: Sro, Vložka číslo: 31178/T
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Bankové spojenie (IBAN):</span>{" "}
                <strong className="text-slate-900 font-mono">SK87 8330 0000 0023 0201 4167</strong>
              </div>
              <div>
                <span className="text-slate-500">Kontaktný e-mail:</span>{" "}
                <strong className="text-slate-900">info@festivo.sk</strong>
              </div>
            </div>
            <p>
              2. <strong>Objednávateľom</strong> sa rozumie subjekt verejnej správy – najmä obec,
              mesto, mestská časť, rozpočtová alebo príspevková organizácia zriadená obcou v zmysle
              zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov, prípadne
              iný právnický subjekt, ktorý odošle elektronickú objednávku alebo dopyt cez portál
              festivo.sk.
            </p>
            <p>
              3. Právne vzťahy medzi Poskytovateľom a Objednávateľom sa riadia zákonom č. 513/1991
              Zb. Obchodný zákonník v platnom znení, s prihliadnutím na špecifické povinnosti
              samospráv podľa zákona č. 357/2015 Z. z. o finančnej kontrole a audite, zákona č.
              343/2015 Z. z. o verejnom obstarávaní a zákona č. 211/2000 Z. z. o slobodnom prístupe
              k informáciám.
            </p>
          </section>

          {/* ČLÁNOK II */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok II. Predmet a charakter poskytovaných služieb
            </h2>
            <p>
              1. Poskytovateľ dodáva Objednávateľovi odborné služby rozdelené do týchto oblastí:
            </p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>
                <strong>AI Diagnostika plnenia povinností obce:</strong> technicko-administratívny
                a procesný prehľad verejne zverejnených všeobecne záväzných nariadení (VZN),
                strategických rozvojových dokumentov (PHSR, KPSS) a interných smerníc obce.
              </li>
              <li>
                <strong>GDPR AI Diagnostika webového sídla a zverejnených dokumentov:</strong>{" "}
                automatizované a odborné prehľadanie podstránok a PDF dokumentov zverejnených na
                webovom sídle Objednávateľa (s rešpektovaním časovej pôsobnosti GDPR od 25. 5. 2018)
                za účelom identifikácie rizikovo zverejnených osobných údajov fyzických osôb (napr.
                rodné čísla, čísla OP, dátumy narodenia, neanonymizované skeny) s vypracovaním PDF
                protokolu s URL odkazmi na nápravu.
              </li>
              <li>
                <strong>Príprava návrhov VZN, PHSR, účtovných a interných smerníc:</strong>{" "}
                spracovanie odborných podkladov a dokumentov šitých na mieru konkrétnej obci alebo
                mestu, dôvodových správ, návrhov uznesení zastupiteľstva, Programu hospodárskeho
                rozvoja a sociálneho rozvoja obce (PHSR / PRO), agendy nájomných bytov (ŠFRB) a
                automatizácie administratívnych procesov pomocou AI.
              </li>
              <li>
                <strong>
                  GDPR Anonymizátor zmlúv a zápisníc (festivo.sk/anonymizator):
                </strong>{" "}
                klientsky webový nástroj určený na automatizovanú detekciu a nenávratné začiernenie
                osobných údajov fyzických osôb v dokumentoch vo formáte PDF a DOCX pred ich
                zverejnením (vrátane funkcie ručného „Čierneho štetca“ na zakrytie vlastnoručných
                podpisov alebo textu na obrázkových skenoch a odstránenia skrytých metadát súboru).
              </li>
              <li>
                <strong>
                  Audit webovej prístupnosti a PDF dokumentov (Vyhláška MIRRI SR č. 78/2020 Z. z.
                  &amp; WCAG 2.1 AA) a Vyhlásenie o prístupnosti na kľúč:
                </strong>{" "}
                technicko-metodická kontrola webového sídla obce a vzorky zverejnených PDF príloh,
                vypracovanie zoznamu technických úloh pre správcu webu a príprava štandardizovaného
                Vyhlásenia o prístupnosti vrátane interného metodického pokynu pre zamestnancov
                úradu.
              </li>
              <li>
                <strong>
                  Plán povinných revízií a kontrol majetku obce, Strážca termínov revízií a AI
                  automatizácia procesov:
                </strong>{" "}
                zmapovanie obecných budov a zariadení s vypracovaním plánu povinných revízií a
                kontrol, priebežné digitálne stráženie lehôt revízií a kontrol podľa plánu a
                zefektívnenie administratívnych procesov pomocou AI.
              </li>
            </ul>
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2">
              <p>
                <strong>Výslovné legislatívne vymedzenie charakteru služieb:</strong> Služby a
                výstupy Poskytovateľa majú charakter odborného ekonomického, účtovno-metodického,
                administratívno-procesného a IT poradenstva. Výstupy z AI Diagnostiky a návrhy
                dokumentov <strong>nenahrádzajú štatutárny audit účtovnej závierky</strong> podľa
                zákona č. 423/2015 Z. z. o štatutárnom audite ani{" "}
                <strong>poskytovanie právnych služieb (advokáciu)</strong> podľa zákona č. 586/2003
                Z. z. o advokácii. Finálne pripomienkovanie, schválenie a vydanie VZN alebo interného
                predpisu patrí do výlučnej zákonnej právomoci príslušných orgánov obce (starosta
                obce a obecné zastupiteľstvo). Rovnako Audit webovej prístupnosti predstavuje
                technicko-metodické posúdenie a nenahrádza úradný dohľad ani vynucovacie konanie
                MIRRI SR podľa zákona č. 95/2019 Z. z. o informačných technológiách verejnej správy.
              </p>
              <p>
                <strong>Zodpovednosť za finálnu vizuálnu kontrolu pred zverejnením:</strong>{" "}
                Nástroj <strong>GDPR Anonymizátor</strong> slúži ako automatizovaná technická
                pomôcka. Za <strong>konečnú vizuálnu kontrolu dokumentu pred jeho zverejnením</strong>{" "}
                na webovom sídle alebo úradnej tabuli (najmä za overenie označených údajov a za
                prípadné ručné zakrytie vlastnoručných podpisov alebo textu na naskenovaných
                obrázkových PDF dokumentoch bez textovej vrstvy prostredníctvom nástroja „Čierny
                štetec“) zodpovedá výlučne oprávnený zamestnanec Objednávateľa ako zákonného
                prevádzkovateľa zverejňovaných dokumentov. Poskytovateľ nezodpovedá za únik
                osobných údajov spôsobený manuálnym odznačením detegovaného údaja alebo opomenutím
                vizuálnej kontroly zo strany Objednávateľa.
              </p>
            </div>
          </section>

          {/* ČLÁNOK III */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok III. Objednávka služieb a režim verejného obstarávania
            </h2>
            <p>
              1. Objednávateľ si objednáva služby vyplnením a odoslaním objednávkového formulára na
              portáli <strong>festivo.sk</strong> alebo zaslaním oficiálnej objednávky obce
              (e-mailom) opatrenej číslom objednávky a záznamom o vykonaní základnej finančnej
              kontroly podľa § 7 zákona č. 357/2015 Z. z.
            </p>
            <p>
              2. Vzhľadom na cenníkový rozsah služieb spadajú dodávané služby do kategórie{" "}
              <strong>zákaziek malého rozsahu do 50 000 EUR bez DPH</strong> podľa § 1 ods. 14
              zákona č. 343/2015 Z. z. o verejnom obstarávaní, na ktoré sa nevzťahujú formálne
              postupy zákona o verejnom obstarávaní a obce ich obstarávajú priamou objednávkou alebo
              prieskumom trhu podľa vlastnej internej smernice.
            </p>
          </section>

          {/* ČLÁNOK IV */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok IV. Ceny, garancie a platobné podmienky
            </h2>
            <p>
              1. <strong>Konečné ceny (Nie sme platcom DPH):</strong> Poskytovateľ nie je platcom
              dane z pridanej hodnoty (DPH). Všetky ceny uvedené na portáli festivo.sk, v
              konfigurátore služieb a v cenových ponukách sú <strong>konečné</strong> a nepripočítava
              sa k nim žiadna ďalšia daň.
            </p>
            <p>
              2. <strong>Garancia „Bez nálezu = 0 €“ pri GDPR AI Diagnostike (50 €):</strong> Cena
              za hĺbkovú GDPR AI Diagnostiku webového sídla a zverejnených PDF dokumentov obce je{" "}
              <strong>50 €</strong>. Poskytovateľ garantuje, že ak počas výkonu GDPR AI Diagnostiky
              nebude na webovom sídle Objednávateľa identifikovaný žiadny GDPR incident ani
              nedostatok, Poskytovateľ túto službu Objednávateľovi{" "}
              <strong>nebude fakturovať (0 €)</strong>.
            </p>
            <div className="space-y-2 pt-1">
              <p>
                3. <strong>Prehľad aktuálneho cenníka jednorazových, ročných a mesačných služieb (konečné ceny):</strong>
              </p>
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-4 py-2.5 font-bold">Služba / Kategória dokumentov</th>
                      <th className="px-4 py-2.5 font-bold text-right whitespace-nowrap">
                        Konečná cena
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>GDPR AI Diagnostika webu a zverejnených dokumentov</strong>{" "}
                        <span className="text-slate-500">(garancia: 0 €, ak sa nič nenájde)</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        50 €
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>AI Diagnostika webu, zverejnených povinných dokumentov</strong>
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        50 €
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>
                          Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti webu obce
                          (Vyhláška MIRRI č. 78/2020 Z. z. &amp; WCAG 2.1 AA) + metodika
                        </strong>
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        79 €
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>
                          GDPR Anonymizátor zmlúv a zápisníc – Ročný balík (100 dok. / technický rok)
                        </strong>{" "}
                        <span className="text-slate-500">
                          (každých ďalších 20 dokumentov: +12 €)
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-teal-800 whitespace-nowrap">
                        60 € / rok
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 99 €:</strong> VZN o trhovom poriadku; VZN o udržiavaní
                        čistoty, zeleni a čase predaja; Prevádzkový poriadok multifunkčného ihriska
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        99 € / dok.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 129 €:</strong> VZN o miestnych daniach a poplatku za KO
                        a DSO; VZN o nakladaní s KO a DSO; VZN o poskytovaní sociálnych služieb a
                        úhradách; VZN – Prevádzkový poriadok pohrebiska + cenník; Smernica o
                        základnej finančnej kontrole – ZFK; Organizačný poriadok; Pracovný poriadok;
                        Zásady odmeňovania; Štatút obce; Rokovací poriadok OZ
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        129 € / dok.
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 179 €:</strong> VZN o prideľovaní nájomných bytov (ŠFRB /
                        obecné); Smernica o vedení účtovníctva a účtovnom rozvrhu; Bezpečnostná
                        smernica GDPR; Zásady hospodárenia s majetkom obce; Smernica o obehu účt.
                        dokladov, majetku a FK; Smernica o inventarizácii + Odpisový plán; Smernica o
                        sťažnostiach a Whistleblowingu
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        179 € / dok.
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 249 €:</strong> Registratúrny poriadok a registratúrny
                        plán obce; Smernica o verejnom obstarávaní (limit 50 000 €)
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        249 € / dok.
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 399 €:</strong> Povodňový plán záchranných prác obce
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        399 €
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 499 €:</strong> Komunitný plán sociálnych služieb obce
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        499 €
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>Kategória po 799 €:</strong> Program hospodárskeho rozvoja a
                        sociálneho rozvoja obce (PHSR / PRO)
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        799 €
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>Vypracovanie plánu povinných revízií a kontrol majetku obce</strong>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-slate-800 whitespace-nowrap">
                        Na mieru
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <strong>Strážca termínov povinných revízií a kontrol podľa plánu</strong>
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-teal-800 whitespace-nowrap">
                        50 € / mesiac
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5">
                        <strong>Zefektívnenie procesov &amp; Nasadenie AI automatizácií do praxe</strong>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-slate-800 whitespace-nowrap">
                        Na mieru
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p>
              4. <strong>Pravidlá ročného balíka GDPR Anonymizátora (60 € / technický rok):</strong>{" "}
              Ročný poplatok <strong>60 €</strong> oprávňuje Objednávateľa spracovať až{" "}
              <strong>100 dokumentov</strong> počas jedného <strong>technického roka</strong>{" "}
              (365 po sebe idúcich dní, v prestupnom roku 366 dní – napríklad od 11. 3. do 10. 3.
              nasledujúceho roka). Technický rok sa automaticky začína v deň{" "}
              <strong>prvého prihlásenia Objednávateľa</strong> do portálu{" "}
              <strong>festivo.sk/anonymizator</strong>. V prípade potreby si môže Objednávateľ
              kedykoľvek doobjednať rozširujúci balík{" "}
              <strong>+20 dokumentov za 12 €</strong>. Export PDF aj DOCX v rámci jednej otvorenej
              relácie toho istého dokumentu odpočíta iba <strong>1 kredit</strong>. Nevyčerpané
              základné kredity zo 100-dokumentového ročného limitu zanikajú uplynutím príslušného
              technického roka; po úhrade obnovovacej faktúry na ďalší technický rok sa obci
              aktivuje nový limit 100 dokumentov (prípadné nevyčerpané dokúpené kredity z balíkov
              +20 dokumentov sa prenášajú ďalej).
            </p>
            <p>
              5. <strong>Mesačná služba – Strážca termínov povinných revízií a kontrol podľa plánu (50 € / mesiac):</strong>{" "}
              Zahŕňa priebežné digitálne sledovanie termínov povinných revízií a kontrol majetku
              obce a zasielanie včasných upozornení podľa vypracovaného plánu revízií. Úvodné
              vypracovanie samotného plánu povinných revízií a kontrol sa oceňuje individuálne na
              mieru podľa rozsahu majetku obce.
            </p>
            <p>
              6. <strong>Fakturácia a splatnosť:</strong> Úhrada prebieha bezhotovostným prevodom na
              základe faktúry vystavenej Poskytovateľom po dodaní výstupu, pri ročnom balíku služby{" "}
              <strong>GDPR Anonymizátor</strong> a dokúpených balíkoch kreditov pri aktivácii /
              obnove predplatného na ďalší technický rok, alebo mesačne pri mesačnej službe Strážca
              termínov revízií. Štandardná splatnosť faktúr pre samosprávy je{" "}
              <strong>14 dní</strong> odo dňa doručenia (po dohode s obcou je možné splatnosť
              predĺžiť na 30 dní). Objednávateľ je oprávnený zverejniť objednávku, zmluvu a faktúru
              v súlade s § 5a a § 5b zákona č. 211/2000 Z. z.
            </p>
          </section>

          {/* ČLÁNOK V */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok V. Dodanie služieb a súčinnosť
            </h2>
            <p>
              1. Poskytovateľ dodáva objednané služby elektronicky (vo formátoch PDF, DOCX alebo
              elektronickým odovzdaním výstupu) v lehote primeranej rozsahu objednávky a po dodaní
              nevyhnutných vstupných údajov zo strany Objednávateľa, pričom presný termín dodania
              je vždy predmetom individuálnej dohody pri potvrdení objednávky:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li>
                <strong>Diagnostiky a audity:</strong> GDPR AI Diagnostika webu a zverejnených
                dokumentov (50 €, bez nálezu 0 €), AI Diagnostika webu, zverejnených povinných
                dokumentov (50 €) a Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti s
                metodikou podľa vyhlášky MIRRI SR č. 78/2020 Z. z. &amp; WCAG 2.1 AA (79 €).
              </li>
              <li>
                <strong>GDPR Anonymizátor zmlúv a zápisníc (60 € / rok):</strong> dodanie
                elektronického prístupového odkazu <strong>festivo.sk/anonymizator</strong> a
                unikátneho prístupového kódu obce (vo formáte <code>FST-XXXX-XXXX</code>) e-mailom
                na oficiálnu adresu obce.
              </li>
              <li>
                <strong>VZN, smernice, poriadky a strategické plány na mieru:</strong> dodanie
                dokumentov v cenových kategóriách 99 €, 129 €, 179 €, 249 €, 399 € (Povodňový plán),
                499 € (Komunitný plán sociálnych služieb) a 799 € (PHSR / PRO).
              </li>
              <li>
                <strong>Revízie a AI automatizácie:</strong> Vypracovanie plánu povinných revízií a
                kontrol (na mieru), Strážca termínov povinných revízií a kontrol podľa plánu
                (50 € / mesiac), Zefektívnenie procesov &amp; Nasadenie AI automatizácií do praxe
                (na mieru).
              </li>
            </ul>
          </section>

          {/* ČLÁNOK VI */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok VI. Mlčanlivosť a ochrana osobných údajov (GDPR)
            </h2>
            <p>
              1. Poskytovateľ sa zaväzuje zachovávať prísnu mlčanlivosť o všetkých interných
              dokumentoch, účtovných podkladoch a zistených GDPR incidentoch Objednávateľa. Výstupný
              protokol z GDPR AI Diagnostiky je odovzdaný výhradne oprávnenému zástupcovi obce
              (starosta, prednosta, hlavný kontrolór alebo zodpovedná osoba DPO).
            </p>
            <p>
              2. Poskytovateľ spracúva kontaktné údaje zástupcov Objednávateľa (meno, funkcia,
              služobný e-mail, telefón) výlučne na účely plnenia zmluvy, komunikácie a fakturácie v
              súlade s Nariadením (EÚ) 2016/679 (GDPR) a zákonom č. 18/2018 Z. z. o ochrane osobných
              údajov.
            </p>
            <p>
              3. <strong>Režim Zero-PII / Zero Retention pri službe GDPR Anonymizátor:</strong>{" "}
              Celé načítanie, analýza a anonymizácia dokumentov (PDF a DOCX) v službe{" "}
              <strong>festivo.sk/anonymizator</strong> prebieha{" "}
              <strong>100 % lokálne vo webovom prehliadači na zariadení Objednávateľa</strong>. Na
              servery ani do databázy Poskytovateľa (Basha s.r.o.) sa nikdy neodosielajú ani
              neukladajú samotné dokumenty, ich obsah, osobné údaje občanov ani názvy súborov –
              eviduje sa výlučne anonymný technický záznam o odpočítaní kreditu obce (dátum, formát,
              počet strán, počet začiernených polí a zdroj kreditu). Poskytovateľ teda pri
              prevádzke GDPR Anonymizátora{" "}
              <strong>nespracúva žiadne osobné údaje občanov</strong> a nevystupuje v postavení
              sprostredkovateľa podľa článku 28 GDPR (pre používanie GDPR Anonymizátora nie je
              potrebné uzatvárať sprostredkovateľskú zmluvu / DPA).
            </p>
          </section>

          {/* ČLÁNOK VII */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-slate-900">
              Článok VII. Reklamácie a záverečné ustanovenia
            </h2>
            <p>
              1. V prípade, že Objednávateľ (alebo hlavný kontrolór obce) zistí v dodanom návrhu
              smernice, VZN alebo iného výstupu formálny či vecný nedostatok, Poskytovateľ sa
              zaväzuje bezplatne zapracovať pripomienky a upraviť výstup bez zbytočného odkladu od
              uplatnenia požiadavky.
            </p>
            <p>
              2. Tieto Všeobecné obchodné podmienky nadobúdajú platnosť a účinnosť dňom ich
              zverejnenia na portáli <strong>festivo.sk</strong>. Odoslaním elektronickej objednávky
              Objednávateľ potvrdzuje, že sa s týmito VOP oboznámil a v plnom rozsahu s nimi
              súhlasí.
            </p>
          </section>
        </div>
      </main>

      {/* FOOTER */}
      <footer className="bg-slate-950 text-slate-400 py-10 border-t border-slate-800 text-xs no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/festivo-logo-dark.svg" alt="Festivo.sk" className="h-8 w-auto" />
            <span>© {new Date().getFullYear()} FESTIVO.SK – Všetky práva vyhradené.</span>
          </div>
          <Link href="/" className="text-teal-400 hover:underline font-bold">
            &larr; Návrat na hlavnú stránku festivo.sk
          </Link>
        </div>
      </footer>
    </div>
  );
}
