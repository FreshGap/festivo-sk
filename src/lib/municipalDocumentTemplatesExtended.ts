import type {
  DocumentGeneratorParams,
  GeneratedMunicipalDocument,
  DocumentAppendix,
} from "./municipalDocumentGenerator";

function slugifySk(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function getTerms(p: DocumentGeneratorParams) {
  const isMesto = p.municipalityKind === "mesto";
  return {
    orgNoun: isMesto ? "mesto" : "obec",
    orgNounCap: isMesto ? "Mesto" : "Obec",
    orgGen: isMesto ? "mesta" : "obce",
    officeName: isMesto ? "Mestský úrad" : "Obecný úrad",
    officeGen: isMesto ? "Mestského úradu" : "Obecného úradu",
    councilName: isMesto ? "Mestské zastupiteľstvo" : "Obecné zastupiteľstvo",
    councilGen: isMesto ? "Mestského zastupiteľstva" : "Obecného zastupiteľstva",
    councilShort: isMesto ? "MsZ" : "OZ",
    mayorTitle: p.mayorRole || (isMesto ? "primátor mesta" : "starosta obce"),
  };
}

function buildVznAppendices(
  p: DocumentGeneratorParams,
  subject: string,
  impact: string
): DocumentAppendix[] {
  const t = getTerms(p);
  return [
    {
      label: "PRÍLOHA A (PRE ROKOVANIE ZASTUPITEĽSTVA)",
      title: `DÔVODOVÁ SPRÁVA K NÁVRHU VZN Č. ${p.docNumber}`,
      sections: [
        {
          heading: "I. Všeobecná časť",
          paragraphs: [
            `Návrh Všeobecne záväzného nariadenia č. ${p.docNumber} (${subject}) sa predkladá na rokovanie ${t.councilGen} v ${p.municipalityName} v súlade s § 6 ods. 1 a § 11 ods. 4 písm. g) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov.`,
            `Cieľom návrhu je zabezpečiť plný súlad miestnej legislatívy ${p.municipalityGenitive} s aktuálne platnými zákonmi Slovenskej republiky.`,
          ],
        },
        {
          heading: "II. Doložka finančných a rozpočtových vplyvov",
          paragraphs: [impact],
        },
        {
          heading: "III. Pripomienkové konanie (§ 6 ods. 3 a 4 zákona č. 369/1990 Zb.)",
          paragraphs: [
            `Návrh VZN bol vyvesený na úradnej tabuli a webovom sídle ${p.websiteUrl} dňa ${p.draftPostedDate} (najmenej 15 dní pred rokovaním ${t.councilShort}). Pripomienky bolo možné uplatniť do 10 dní pred rokovaním písomne alebo na ${p.officialEmail}.`,
          ],
        },
      ],
    },
    {
      label: "PRÍLOHA B (NÁVRH UZNESENIA A HARMONOGRAM)",
      title: `NÁVRH NA UZNESENIE ${t.councilGen.toUpperCase()} Č. ${p.resolutionNumber}`,
      sections: [
        {
          heading: `Návrh uznesenia (${t.councilShort})`,
          paragraphs: [
            `${t.councilName} ${p.municipalityGenitive} po prerokovaní návrhu trojpätinovou väčšinou prítomných poslancov (§ 12 ods. 7 zákona č. 369/1990 Zb.):`,
            `A. SCHVAĽUJE Všeobecne záväzné nariadenie ${p.municipalityGenitive} č. ${p.docNumber} (${subject}) s účinnosťou od ${p.effectiveDate}.`,
            `B. UKLADÁ ${t.officeName} vyvesiť schválené VZN na úradnej tabuli a webovom sídle ${p.websiteUrl} po dobu 15 dní (§ 6 ods. 8 zákona č. 369/1990 Zb.).`,
          ],
        },
      ],
    },
  ];
}

export function generateExtendedMunicipalDocument(
  p: DocumentGeneratorParams
): GeneratedMunicipalDocument | null {
  const t = getTerms(p);
  const headerOrgTitle = p.municipalityName.toUpperCase();
  const headerSubTitle = `${t.officeName}, ${p.seatAddress} • IČO: ${p.ico}${
    p.dic ? ` • DIČ: ${p.dic}` : ""
  } • Web: ${p.websiteUrl}`;

  // =========================================================================
  // 9. PROGRAM HOSPODÁRSKEHO ROZVOJA A SOCIÁLNEHO ROZVOJA OBCE (PHSR / PRO)
  // =========================================================================
  if (p.docType === "plan-phsr") {
    return {
      docType: "plan-phsr",
      category: "plan",
      fileNameBase: slugifySk(`${p.municipalityName}-PHSR-PRO-${p.phsrPeriod}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: § 8 zákona č. 539/2008 Z. z. o podpore regionálneho rozvoja, Metodika MIRRI SR & zákon č. 24/2006 Z. z. (SEA)",
      regulationKindLabel: `STRATEGICKÝ ROZVOJOVÝ DOKUMENT • OBDOBIE ${p.phsrPeriod}`,
      mainTitle: `PROGRAM HOSPODÁRSKEHO ROZVOJA A SOCIÁLNEHO ROZVOJA (PROGRAM ROZVOJA) ${p.municipalityGenitive.toUpperCase()} NA OBDOBIE ${p.phsrPeriod}`,
      preamble: `Tento Program hospodárskeho rozvoja a sociálneho rozvoja (ďalej len „PHSR“ alebo „Program rozvoja obce – PRO“) je vypracovaný v súlade s § 8 zákona č. 539/2008 Z. z. o podpore regionálneho rozvoja v znení neskorších predpisov a § 4 ods. 3 písm. i) a § 11 ods. 4 písm. c) zákona SNR č. 369/1990 Zb. o obecnom zriadení ako základný strednodobý strategický dokument riadenia rozvoja ${p.municipalityGenitive} a nevyhnutný podklad pre čerpanie nenávratných finančných príspevkov z fondov EÚ (Program Slovensko), Plánu obnovy a odolnosti SR a štátnych dotačných schém.`,
      sections: [
        {
          heading: "1. ANALYTICKÁ ČASŤ – Profil územia, demografia a východiskový stav",
          paragraphs: [
            `1.1 Základná charakteristika územia: ${p.municipalityName} (IČO: ${p.ico}, sídlo ${p.seatAddress}) sa nachádza v ${p.phsrDistrictAndRegion}. Počet obyvateľov k dátumu spracovania dokumentu je približne ${p.phsrPopulation} obyvateľov a celková výmera katastrálneho územia predstavuje ${p.phsrAreaKm2} km².`,
            `1.2 Sociálno-ekonomická analýza a infraštruktúra: Obec zabezpečuje výkon samosprávnych a prenesených kompetencií v oblasti technickej infraštruktúry (miestne komunikácie, verejné osvetlenie, odpadové hospodárstvo), občianskej vybavenosti (školstvo, kultúra, šport, verejná zeleň) a sociálnych služieb. Kľúčovými rozvojovými výzvami pre obdobie ${p.phsrPeriod} sú energetická efektívnosť obecných budov, adaptácia na zmenu klímy, modernizácia inžinierskych sietí a digitalizácia služieb úradu.`,
          ],
          table: {
            headers: ["Silné stránky (Strengths)", "Slabé stránky (Weaknesses)"],
            rows: [
              [
                "• Stabilná demografická základňa a komunitný život v obci\n• Dobrá dopravná dostupnosť v rámci regiónu a okresu\n• Vlastné nehnuteľnosti a pozemky vo vlastníctve obce vhodné pre investičné zámery\n• Aktívny obecný úrad a záujem o čerpanie externých grantov",
                "• Vysoká investičná náročnosť rekonštrukcie miestnych komunikácií a chodníkov\n• Energetická náročnosť starších obecných budov (KD, MŠ/ZŠ, úrad)\n• Obmedzené vlastné kapitálové zdroje rozpočtu obce\n• Potreba dobudovania technickej a zelenej infraštruktúry",
              ],
            ],
          },
        },
        {
          heading: "1.3 SWOT analýza – Príležitosti a ohrozenia rozvoja",
          paragraphs: [
            "Vyhodnotenie vonkajších vplyvov (príležitostí a rizík) na rozvoj územia v programovom období:",
          ],
          table: {
            headers: ["Príležitosti (Opportunities)", "Ohrozenia (Threats)"],
            rows: [
              [
                "• Čerpanie NFP z Programu Slovensko (IÚI / Rady partnerstva VÚC)\n• Dotácie z Environmentálneho fondu, ŠFRB, MIRRI SR a Plánu obnovy\n• Rozvoj cyklistickej dopravy, zelenej infraštruktúry a komunitnej energetiky\n• Digitalizácia samosprávy a zefektívnenie procesov pomocou moderných nástrojov",
                "• Výkyvy v príjmoch z podielových daní a rast cien stavebných prác a energií\n• Zmeny legislatívy prenášajúce nové povinnosti na obce bez finančného krytia\n• Klimatické extrémy (prívalové dažde, sucho, lokálne povodne)\n• Starnutie populácie a rastúci dopyt po sociálnych službách",
              ],
            ],
          },
        },
        {
          heading: "2. STRATEGICKÁ ČASŤ – Vízia a strategické ciele rozvoja (§ 8 ods. 3 písm. b))",
          paragraphs: [
            `2.1 Vízia ${p.municipalityGenitive} na obdobie ${p.phsrPeriod}: „${p.phsrVision}“`,
            `2.2 Globálny strategický cieľ: Zvýšiť kvalitu života všetkých generácií obyvateľov ${p.municipalityGenitive} prostredníctvom udržateľného rozvoja technickej, sociálnej a environmentálnej infraštruktúry pri zodpovednom hospodárení s verejnými financiami.`,
          ],
          bullets: [
            "Prioritná os 1: Technická infraštruktúra, bezpečná doprava a verejné priestranstvá (cesty, chodníky, verejné osvetlenie, kanalizácia/vodovod, parkovanie).",
            "Prioritná os 2: Životné prostredie, energetická efektívnosť a adaptácia na zmenu klímy (zatepľovanie obecných budov, OZE/fotovoltika, vodozádržné opatrenia, triedený zber a kompostovanie).",
            "Prioritná os 3: Sociálne služby, školstvo, bývanie, kultúra a šport (MŠ/ZŠ, nájomné byty ŠFRB, podpora seniorov, detské ihriská, športoviská a obnova kultúrneho domu).",
            "Prioritná os 4: Moderná, transparentná a digitálna samospráva (prístupný obecný web WCAG 2.1/2.2, elektronické služby, kybernetická bezpečnosť, otvorené dáta a efektívne procesy úradu).",
          ],
        },
        {
          heading: "3. PROGRAMOVÁ ČASŤ – Prioritné opatrenia a merateľné ukazovatele",
          paragraphs: [
            `Prehľad kľúčových rozvojových zámerov a projektových priorít ${p.municipalityGenitive} zaradených do PHSR na obdobie ${p.phsrPeriod} (vrátane podkladu pre integrované územné stratégie a výzvy MIRRI SR / Envirofondu / ŠFRB):`,
            `Kľúčové lokálne priority definované obcou: ${p.phsrKeyProjects}`,
          ],
          table: {
            headers: [
              "Prioritná os / Opatrenie",
              "Príklad projektových aktivít v obci",
              "Merateľný indikátor výstupu",
              "Predpokladaný zdroj financovania",
            ],
            rows: [
              [
                "PO 1: Doprava a technická infraštruktúra",
                "Rekonštrukcia miestnych komunikácií, bezbariérové chodníky, modernizácia LED verejného osvetlenia",
                "Dĺžka zrekonštruovaných ciest/chodníkov (m), počet modernizovaných svietidiel (ks)",
                "Program Slovensko, IÚI, rozpočet obce, úver",
              ],
              [
                "PO 2: Energetika a životné prostredie",
                "Zníženie energetickej náročnosti obecných budov, fotovoltika, vodozádržné opatrenia, zberný dvor a zber textilu",
                "Úspora primárnej energie (MWh/rok), miera vytriedenia KO (%)",
                "Environmentálny fond, Plán obnovy, Program Slovensko",
              ],
              [
                "PO 3: Občianska vybavenosť, byty a sociálna oblasť",
                "Modernizácia MŠ/ZŠ, obecné nájomné byty (ŠFRB), obnova kultúrneho domu, ihrísk a podpora sociálnych služieb",
                "Počet zmodernizovaných objektov (ks), počet vytvorených bytov/miest",
                "ŠFRB, MIRRI SR, MŠVVaM SR, MPSVR SR, VÚC",
              ],
              [
                "PO 4: Digitálna obec a efektívna správa",
                "Moderný prístupný web ISVS/WCAG, elektronická úradná tabuľa, digitalizácia registratúry a interných procesov",
                "100 % súlad webu s WCAG, počet elektronizovaných služieb",
                "Rozpočet obce, MIRRI SR (výzvy Smart / digitalizácia)",
              ],
            ],
          },
        },
        {
          heading: "4. REALIZAČNÁ A FINANČNÁ ČASŤ – Akčný plán, monitoring a hodnotenie",
          paragraphs: [
            `4.1 Zodpovednosť za realizáciu: Za celkovú koordináciu plnenia PHSR zodpovedá ${t.mayorTitle} (${p.mayorName}) v spolupráci s ${t.officeName}, komisiami ${t.councilGen} a projektovými manažérmi. Finančné krytie projektov sa každoročne premieta do programového rozpočtu ${p.municipalityGenitive} (zákon č. 583/2004 Z. z.).`,
            `4.2 Systém monitorovania a aktualizácie (§ 12 zákona č. 539/2008 Z. z.): ${t.officeName} vypracúva minimálne raz ročne (spravidla spolu so záverečným účtom obce) správu o plnení PHSR a predkladá ju na prerokovanie ${t.councilGen}. Na základe vyhodnotenia a nových dotačných výziev môže ${t.councilName} schváliť aktualizáciu akčného plánu alebo doplnenie nových projektových zámerov dodatkom k PHSR.`,
          ],
          table: {
            headers: ["Rozvojová oblasť (Akčný plán)", "Harmonogram", "Odhadovaný finančný rámec", "Zodpovednosť"],
            rows: [
              ["PO 1 – Miestne komunikácie, chodníky, osvetlenie", p.phsrPeriod, "Podľa schválených rozpočtov a výziev", `${t.mayorTitle} / stavebná komisia`],
              ["PO 2 – Energetická obnova budov, odpady, klíma", p.phsrPeriod, "Spolufinancovanie obce 5 – 8 % + granty", `${t.mayorTitle} / ${t.officeName}`],
              ["PO 3 – Školstvo, byty ŠFRB, kultúra, sociálne služby", p.phsrPeriod, "Dotácie ŠFRB/ministerstiev + rozpočet obce", `${t.mayorTitle} / ${t.councilShort}`],
              ["PO 4 – Digitalizácia, web, bezpečnosť a legislatíva", p.phsrPeriod, "Bežný rozpočet obce + granty MIRRI SR", `${t.officeName}`],
            ],
          },
        },
      ],
      closingClauseLines: [
        `Schválené ${t.councilName} ${p.municipalityGenitive} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Zverejnené na webovom sídle ${p.websiteUrl} dňa: ${p.finalPostedDate}`,
        `Platnosť a programové obdobie dokumentu: ${p.phsrPeriod}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA A K PHSR / PRO",
          title: `NÁVRH UZNESENIA ${t.councilGen.toUpperCase()} A POSTUP PRE ZISŤOVACIE KONANIE SEA`,
          sections: [
            {
              heading: `1. Návrh na uznesenie č. ${p.resolutionNumber}`,
              paragraphs: [
                `${t.councilName} ${p.municipalityGenitive} v súlade s § 11 ods. 4 písm. c) zákona SNR č. 369/1990 Zb. o obecnom zriadení a § 8 zákona č. 539/2008 Z. z. o podpore regionálneho rozvoja:`,
                `A. SCHVAĽUJE Program hospodárskeho rozvoja a sociálneho rozvoja (PHSR / PRO) ${p.municipalityGenitive} na obdobie ${p.phsrPeriod}.`,
                `B. UKLADÁ ${t.officeName} zverejniť schválený PHSR na webovom sídle ${p.websiteUrl} a zaslať ho príslušnému samosprávnemu kraju (VÚC) pre potreby zosúladenia s PHSR kraja.`,
              ],
            },
            {
              heading: "2. Kontrolný zoznam pred schválením: Posudzovanie vplyvov na životné prostredie (SEA)",
              paragraphs: [
                "Upozornenie podľa § 4 ods. 1 a § 5 zákona č. 24/2006 Z. z. o posudzovaní vplyvov na životné prostredie (SEA): Pred schválením PHSR obecným zastupiteľstvom je obec povinná predložiť príslušnému okresnému úradu (odbor starostlivosti o životné prostredie) Oznámenie o strategickom dokumente (zisťovacie konanie SEA), aby úrad rozhodol, či sa PHSR bude ďalej posudzovať. Bez ukončeného zisťovacieho konania SEA môžu riadiace orgány eurofondov napadnúť platnosť PHSR!",
              ],
            },
          ],
        },
      ],
    };
  }

  // =========================================================================
  // 10. KOMUNITNÝ PLÁN SOCIÁLNYCH SLUŽIEB (KPSS – ZÁKON Č. 448/2008 Z. Z.)
  // =========================================================================
  if (p.docType === "plan-komunitny-socialny") {
    return {
      docType: "plan-komunitny-socialny",
      category: "plan",
      fileNameBase: slugifySk(`${p.municipalityName}-Komunitny-Plan-Socialnych-Sluzieb-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 80 písm. a) a § 83 zákona č. 448/2008 Z. z. o sociálnych službách",
      regulationKindLabel: `POVINNÝ STRATEGICKÝ DOKUMENT OBCE • Č. ${p.docNumber}`,
      mainTitle: `KOMUNITNÝ PLÁN SOCIÁLNYCH SLUŽIEB ${p.municipalityGenitive.toUpperCase()} NA OBDOBIE ${p.phsrPeriod}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} v súlade s § 80 písm. a) a § 83 zákona č. 448/2008 Z. z. o sociálnych službách v znení neskorších predpisov a § 11 ods. 4 písm. c) zákona č. 369/1990 Zb. o obecnom zriadení schvaľuje tento Komunitný plán sociálnych služieb (ďalej len „KPSS“):`,
      sections: [
        {
          heading: "1. Účel komunitného plánovania a východisková demografická analýza",
          paragraphs: [
            `Komunitný plán sociálnych služieb je základným nástrojom sociálnej politiky ${p.municipalityGenitive} (počet obyvateľov: cca ${p.phsrPopulation}). Cieľom KPSS je zabezpečiť dostupnosť, kvalitu a udržateľnosť sociálnych služieb pre cieľové skupiny obyvateľov – najmä seniorov, občanov s ťažkým zdravotným postihnutím (ŤZP), rodiny s deťmi v nepriaznivej sociálnej situácii a ohrozené osoby.`,
          ],
        },
        {
          heading: "2. Analýza súčasného stavu poskytovaných sociálnych služieb v obci",
          paragraphs: [
            `Na území ${p.municipalityGenitive} sú poskytované alebo zabezpečované sociálne služby v súlade s pôsobnosťou obce podľa § 80 zákona č. 448/2008 Z. z., predovšetkým terénna opatrovateľská služba, odľahčovacia služba, pomoc pri zabezpečení stravovania (jedáleň / dovoz stravy), základné sociálne poradenstvo a sprostredkovanie pobytových sociálnych služieb v spolupráci s VÚC.`,
          ],
        },
        {
          heading: "3. Priority, ciele a akčný plán rozvoja sociálnych služieb",
          paragraphs: ["Kľúčové priority a ciele KPSS pre obdobie " + p.phsrPeriod + ":"],
          bullets: [
            "Priorita 1 – Zotrvanie seniorov v domácom prostredí: udržanie a rozvoj kapacity terénnej opatrovateľskej služby a monitorovania potrieb osamelých seniorov.",
            "Priorita 2 – Podpora rodín a neformálnych opatrovateľov: informovanosť o odľahčovacej službe, príspevkoch a krízovej pomoci.",
            "Priorita 3 – Debarierizácia a komunitný život: odstraňovanie architektonických bariér vo verejných budovách a podpora klubov dôchodcov a dobrovoľníctva.",
          ],
        },
        {
          heading: "4. Financovanie, vyhodnocovanie a aktualizácia KPSS",
          paragraphs: [
            `Realizácia opatrení KPSS je financovaná z rozpočtu ${p.municipalityGenitive}, úhrad prijímateľov sociálnych služieb podľa platného VZN, finančných príspevkov MPSVR SR a projektov EÚ (Program Slovensko). ${t.officeName} vyhodnocuje plnenie KPSS raz ročne a predkladá správu ${t.councilGen}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Zverejnené na webovom sídle ${p.websiteUrl} • Platnosť: ${p.phsrPeriod}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 11. POVODŇOVÝ PLÁN ZÁCHRANNÝCH PRÁC OBCE (ZÁKON Č. 7/2010 Z. Z.)
  // =========================================================================
  if (p.docType === "plan-povodnovy") {
    return {
      docType: "plan-povodnovy",
      category: "plan",
      fileNameBase: slugifySk(`${p.municipalityName}-Povodnovy-Plan-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 10 a § 24 zákona č. 7/2010 Z. z. o ochrane pred povodňami & vyhláška MŽP SR č. 261/2010 Z. z.",
      regulationKindLabel: `POVINNÝ KRÍZOVÝ DOKUMENT OBCE • Č. ${p.docNumber}`,
      mainTitle: `POVODŇOVÝ PLÁN ZÁCHRANNÝCH PRÁC ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.municipalityName} v súlade s § 10 ods. 3 písm. a) a § 26 ods. 3 písm. a) zákona č. 7/2010 Z. z. o ochrane pred povodňami v znení neskorších predpisov a vyhláškou MŽP SR č. 261/2010 Z. z. vypracúva a aktualizuje tento Povodňový plán záchranných prác obce:`,
      sections: [
        {
          heading: "1. Základné údaje o obci a ohrozených lokalitách",
          paragraphs: [
            `Obec: ${p.municipalityName}, ${p.seatAddress}, IČO: ${p.ico}. Počet obyvateľov: cca ${p.phsrPopulation}.`,
            `Vodné toky a rizikové úseky na území obce: miestne vodné toky, odvodňovacie kanály a lokality ohrozené prívalovými dažďami a vnútornými vodami. Každoročná jarná a jesenná prehliadka prietočnosti rigolov a priepustov je v gescii ${t.officeGen}.`,
          ],
        },
        {
          heading: "2. Riadenie ochrany pred povodňami a stupne povodňovej aktivity (SPA)",
          paragraphs: [
            `Povodňové záchranné práce na území obce riadi ${t.mayorTitle} (${p.mayorName}), ktorý v prípade ohrozenia vyhlasuje a odvoláva II. a III. stupeň povodňovej aktivity (SPA) na území obce a bezodkladne informuje Okresný úrad (odbor starostlivosti o ŽP a odbor krízového riadenia) a správcu vodného toku.`,
          ],
          table: {
            headers: ["Stupeň povodňovej aktivity", "Spúšťacia situácia", "Povinné opatrenia obce"],
            rows: [
              ["I. stupeň SPA (bdelosť)", "Výstraha SHMÚ / stúpajúca hladina vodného toku", "Sledovanie vodných tokov a priepustov, preverenie pripravenosti DHZO a techniky."],
              ["II. stupeň SPA (pohotovosť)", "Vylievanie vody z koryta / ohrozenie nižších častí", "Vyhlásenie II. SPA starostom, aktivácia povodňovej komisie, vrecovanie piesku, varovanie obyvateľov rozhlasom."],
              ["III. stupeň SPA (ohrozenie)", "Priame ohrozenie životov, zdravia a majetku", "Vyhlásenie III. SPA, nasadenie DHZO a HaZZ, evakuácia ohrozených osôb do zberného priestoru (Kultúrny dom / ZŠ)."],
            ],
          },
        },
        {
          heading: "3. Zoznam dôležitých kontaktov a hlásna služba",
          paragraphs: [
            `Predseda povodňovej komisie: ${p.mayorName} (${t.mayorTitle}) • E-mail: ${p.officialEmail}`,
            "Tiesňové linky: Integrovaný záchranný systém (IZS): 112 • Hasičský a záchranný zbor (HaZZ): 150 • Záchranná zdravotná služba: 155 • Polícia SR: 158 • Správca vodného toku (SVP, š. p.): podľa príslušného povodia.",
          ],
        },
        {
          heading: "4. Aktualizácia a preskúmavanie plánu",
          paragraphs: [
            `Povodňový plán záchranných prác obce sa preskúmava každoročne a aktualizuje vždy po každej povodni alebo zmene personálneho a technického zabezpečenia. Zverejňuje sa na webovom sídle ${p.websiteUrl}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Schválil a vydal dňa: ${p.approvalDate} • Platnosť od: ${p.effectiveDate}`,
        `Zaslané na vedomie: Okresný úrad – odbor starostlivosti o životné prostredie`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 12. POŽIARNY PORIADOK OBCE (ZÁKON Č. 314/2001 Z. Z.)
  // =========================================================================
  if (p.docType === "smernica-poziarny-poriadok") {
    return {
      docType: "smernica-poziarny-poriadok",
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-Poziarny-Poriadok-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 15 ods. 1 písm. d) zákona č. 314/2001 Z. z. o ochrane pred požiarmi & § 36 vyhlášky MV SR č. 121/2002 Z. z.",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber} – POŽIARNY PORIADOK`,
      mainTitle: `POŽIARNY PORIADOK ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 zákona SNR č. 369/1990 Zb. o obecnom zriadení a § 15 ods. 1 písm. d) zákona č. 314/2001 Z. z. o ochrane pred požiarmi v znení neskorších predpisov a § 36 vyhlášky MV SR č. 121/2002 Z. z. o požiarnej prevencii uznieslo na tomto VZN – Požiarnom poriadku obce:`,
      sections: [
        {
          heading: "§ 1 – Úvodné ustanovenia a povinnosti obce",
          paragraphs: [
            `Tento Požiarny poriadok upravuje organizáciu ochrany pred požiarmi na území ${p.municipalityGenitive}, povinnosti fyzických a právnických osôb, zriadenie ohlasovní požiarov, spôsob vyhlásenia požiarneho poplachu a zdroje vody na hasenie požiarov.`,
          ],
        },
        {
          heading: "§ 2 – Zoznam ohlasovní požiarov a spôsob vyhlásenia poplachu",
          paragraphs: [
            `1. Ohlasovňa požiarov v obci je zriadená v budove ${t.officeGen}, ${p.seatAddress} a v požiarnej zbrojnici Dobrovoľného hasičského zboru obce (DHZO).`,
            "2. Požiar sa bezodkladne ohlasuje na telefónne čísla 150 (HaZZ) alebo 112 (IZS). Požiarny poplach v obci sa vyhlasuje obecným rozhlasom, elektrickou sirénou alebo SMS hlásnikom pre členov DHZO.",
          ],
        },
        {
          heading: "§ 3 – Povinnosti obyvateľov a zdroje vody na hasenie požiarov",
          paragraphs: [
            "1. Fyzická osoba je povinná zabezpečiť pravidelné čistenie a kontrolu komínov a spotrebičov palív, dodržiavať zákaz vypaľovania porastov bylín, kríkov a stromov a udržiavať voľný prístup k požiarnym hydrantom.",
            "2. Zdrojmi vody na hasenie požiarov v obci sú podzemné a nadzemné hydranty verejného vodovodu a prírodné vodné toky v katastri obce. Kontrolu akcieschopnosti hydrantov zabezpečuje obec v spolupráci s prevádzkovateľom vodovodu a DHZO.",
          ],
        },
        {
          heading: "§ 4 – Záverečné ustanovenia",
          paragraphs: [
            `Týmto Požiarnym poriadkom sa ruší ${p.repealedRegulation}. Požiarny poriadok nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený dňa: ${p.draftPostedDate} • Schválené dňa: ${p.approvalDate} (uzn. č. ${p.resolutionNumber})`,
        `Vyvesené schválené VZN dňa: ${p.finalPostedDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznAppendices(
        p,
        "Požiarny poriadok obce",
        `Prijatie Požiarneho poriadku plní zákonnú povinnosť obce podľa § 15 zákona č. 314/2001 Z. z. bez negatívneho dopadu na rozpočet obce.`
      ),
    };
  }

  // =========================================================================
  // 13. VZN O POSKYTOVANÍ SOCIÁLNYCH SLUŽIEB A ÚHRADÁCH (ZÁKON Č. 448/2008 Z. Z.)
  // =========================================================================
  if (p.docType === "vzn-socialne-sluzby") {
    return {
      docType: "vzn-socialne-sluzby",
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Socialne-Sluzby-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 72, § 73 a § 74 zákona č. 448/2008 Z. z. o sociálnych službách & § 6 ods. 1 zákona č. 369/1990 Zb.",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `O POSKYTOVANÍ SOCIÁLNYCH SLUŽIEB A SPÔSOBE URČENIA A VÝŠKE ÚHRADY ZA SOCIÁLNE SLUŽBY V ${p.municipalityName.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 zákona SNR č. 369/1990 Zb. o obecnom zriadení a § 72 ods. 2 a § 74 zákona č. 448/2008 Z. z. o sociálnych službách v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Predmet úpravy a druhy sociálnych služieb",
          paragraphs: [
            `Toto VZN upravuje podmienky poskytovania sociálnych služieb, spôsob určenia a výšku úhrady za sociálne služby poskytované ${p.municipalityName}, najmä za domácu opatrovateľskú službu (§ 41), odľahčovaciu službu (§ 54) a pomoc pri zabezpečení stravovania (jedáleň / dovoz stravy podľa § 58 zákona č. 448/2008 Z. z.).`,
          ],
        },
        {
          heading: "§ 2 – Výška úhrady za opatrovateľskú službu a stravovanie",
          paragraphs: [
            `1. Výška úhrady za jednu hodinu poskytovania domácej opatrovateľskej služby sa určuje sumou ${p.socialCareHourlyRate} EUR / hodina. Úhrada sa platí za skutočne poskytnutý čas opatrovateľskej služby na základe zmluvy o poskytovaní sociálnej služby.`,
            "2. Úhrada za zabezpečenie stravovania (obed) sa určuje na základe skutočných obstarávacích nákladov zmluvného dodávateľa stravy po odpočítaní príspevku obce pre poberateľov starobného a invalidného dôchodku.",
          ],
        },
        {
          heading: "§ 3 – Ochrana príjmu prijímateľa sociálnej služby (§ 73 ods. 1 zákona č. 448/2008 Z. z.)",
          paragraphs: [
            "Po zaplatení úhrady za opatrovateľskú službu musí prijímateľovi sociálnej služby zostať mesačne z jeho príjmu najmenej 1,65-násobok sumy životného minima pre jednu plnoletú fyzickú osobu ustanoveného osobitným predpisom. Ak je príjem nižší, prijímateľ platí len časť úhrady alebo úhradu neplatí.",
          ],
        },
        {
          heading: "§ 4 – Záverečné ustanovenia",
          paragraphs: [
            `Týmto VZN sa ruší ${p.repealedRegulation}. Toto VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený dňa: ${p.draftPostedDate} • Schválené dňa: ${p.approvalDate} (uzn. č. ${p.resolutionNumber})`,
        `Vyvesené schválené VZN dňa: ${p.finalPostedDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznAppendices(
        p,
        "o poskytovaní sociálnych služieb a spôsobe určenia úhrad",
        `Stanovenie transparentnej hodinovej úhrady (${p.socialCareHourlyRate} €/hod.) zabezpečuje zákonnú spoluúčasť prijímateľov pri plnom rešpektovaní sociálnej ochrany príjmu podľa § 73 zákona č. 448/2008 Z. z.`
      ),
    };
  }

  // =========================================================================
  // 14. VZN O TRHOVOM PORIADKU (ZÁKON Č. 178/1998 Z. Z.)
  // =========================================================================
  if (p.docType === "vzn-trhovy-poriadok") {
    return {
      docType: "vzn-trhovy-poriadok",
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Trhovy-Poriadok-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 5 a § 7 zákona č. 178/1998 Z. z. o podmienkach predaja výrobkov a poskytovania služieb na trhových miestach",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `TRHOVÝ PORIADOK – O PODMIENKACH PREDAJA VÝROBKOV A POSKYTOVANIA SLUŽIEB NA TRHOVÝCH MIESTACH NA ÚZEMÍ ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 zákona SNR č. 369/1990 Zb. o obecnom zriadení a § 5 a § 7 zákona č. 178/1998 Z. z. o podmienkach predaja výrobkov a poskytovania služieb na trhových miestach v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Určenie trhových miest a trhových dní",
          paragraphs: [
            `1. Správcom trhových miest na území ${p.municipalityGenitive} je ${p.municipalityName}, ${p.seatAddress}.`,
            "2. Príležitostným trhom a trhovým miestom na území obce je verejné priestranstvo pred kultúrnym domom a obecným úradom, prípadne iný priestor určený pri obecných hodoch, jarmokoch a vianočných trhoch. Ambulantný predaj mimo vyhradených trhových miest je na území obce povolený len na základe predchádzajúceho písomného povolenia obce.",
          ],
        },
        {
          heading: "§ 2 – Podmienky predaja, oprávnené osoby a zákazy (§ 6 a § 10)",
          paragraphs: [
            "1. Na trhovom mieste môžu predávať len osoby oprávnené podľa § 10 zákona č. 178/1998 Z. z. (podnikatelia s eKasou, fyzické osoby predávajúce vlastné prebytky z pestovateľskej/chovateľskej činnosti a autori ľudovo-umeleckých výrobkov) po udelení povolenia obce a uhradení dane za užívanie verejného priestranstva.",
            "2. Zakazuje sa predaj tovarov vylúčených podľa § 6 zákona č. 178/1998 Z. z. (zbrane, strelivo, pyrotechnika bez povolenia, lieky, tabakové výrobky, alkoholické nápoje mimo povoleného príležitostného predaja pri podujatiach).",
            "3. Predávajúci je povinný udržiavať čistotu na predajnom mieste a po skončení predaja odovzdať priestor v pôvodnom čistom stave.",
          ],
        },
        {
          heading: "§ 3 – Dozor, sankcie a záverečné ustanovenia",
          paragraphs: [
            `Dozor nad dodržiavaním trhového poriadku vykonáva Slovenská obchodná inšpekcia a poverení zamestnanci ${p.municipalityGenitive} (§ 12 zákona č. 178/1998 Z. z.). Týmto VZN sa ruší ${p.repealedRegulation}. VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený dňa: ${p.draftPostedDate} • Schválené dňa: ${p.approvalDate} (uzn. č. ${p.resolutionNumber})`,
        `Vyvesené schválené VZN dňa: ${p.finalPostedDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznAppendices(
        p,
        "Trhový poriadok obce",
        "Trhový poriadok zabezpečuje zákonnú reguláciu príležitostných trhov a jarmokov a korektný výber dane za užívanie verejného priestranstva."
      ),
    };
  }

  // =========================================================================
  // 15. VZN O UDRŽIAVANÍ ČISTOTY, OCHRANE ZELENE A ČASE PREDAJA (369/1990 Zb.)
  // =========================================================================
  if (p.docType === "vzn-cistota-prevadzka") {
    return {
      docType: "vzn-cistota-prevadzka",
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Cistota-Zelen-Cas-Predaja-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 4 ods. 3 písm. h) a ods. 5 písm. a) a § 6 ods. 1 zákona SNR č. 369/1990 Zb. o obecnom zriadení",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `O UDRŽIAVANÍ ČISTOTY, OCHRANE VEREJNEJ ZELENE, VEREJNOM PORIADKU A PRAVIDLÁCH ČASU PREDAJA V OBCHODE A PREVÁDZKY SLUŽIEB NA ÚZEMÍ ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa podľa § 6 ods. 1 a § 4 ods. 3 písm. h) a n) a ods. 5 písm. a) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Udržiavanie čistoty a ochrana verejnej zelene",
          paragraphs: [
            `1. Na území ${p.municipalityGenitive} je zakázané znečisťovať verejné priestranstvá, miestne komunikácie, detské ihriská, parky a korytá vodných tokov odhadzovaním odpadkov, vypúšťaním splaškových vôd a nepovoleným ukladaním stavebného materiálu.`,
            "2. Vlastníci a užívatelia nehnuteľností sú povinní udržiavať svoje pozemky tak, aby zabránili šíreniu burín, inváznych rastlín a drevín zasahujúcich do prejazdného profilu ciest a chodníkov.",
          ],
        },
        {
          heading: "§ 2 – Ochrana nočného kľudu a verejný poriadok",
          paragraphs: [
            "V záujme ochrany pokoja obyvateľov platí na území obce nočný kľud v čase od 22:00 hod. do 06:00 hod. Počas nedieľ a štátnych sviatkov sa odporúča zdržať sa hlučných prác (kosenie, pílenie dreva) v záujme dobrých susedských vzťahov.",
          ],
        },
        {
          heading: "§ 3 – Pravidlá času predaja v obchode a času prevádzky služieb (§ 4 ods. 5 písm. a))",
          paragraphs: [
            "1. Prevádzkový čas maloobchodných predajní a prevádzok služieb je v zásade od 06:00 hod. do 22:00 hod. Prevádzky pohostinských a reštauračných služieb môžu mať prevádzkový čas v piatok, sobotu a pred dňami pracovného pokoja predĺžený do 24:00 hod., pri dodržaní hlukových limitov a nočného kľudu na vonkajších terasách po 22:00 hod.",
            `2. Podnikateľ je povinný oznámiť prevádzkový čas ${t.officeName} najmenej 5 dní pred otvorením alebo zmenou prevádzky.`,
          ],
        },
        {
          heading: "§ 4 – Záverečné ustanovenia",
          paragraphs: [
            `Týmto VZN sa ruší ${p.repealedRegulation}. Toto VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený dňa: ${p.draftPostedDate} • Schválené dňa: ${p.approvalDate} (uzn. č. ${p.resolutionNumber})`,
        `Vyvesené schválené VZN dňa: ${p.finalPostedDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznAppendices(
        p,
        "o udržiavaní čistoty, ochrane verejnej zelene a pravidlách času predaja",
        "VZN posilňuje ochranu verejného poriadku, čistoty a nočného kľudu v obci bez negatívneho finančného dopadu na rozpočet."
      ),
    };
  }

  // =========================================================================
  // 16. ZÁSADY HOSPODÁRENIA A NAKLADANIA S MAJETKOM OBCE (ZÁKON Č. 138/1991 Zb.)
  // =========================================================================
  if (p.docType === "predpis-zasady-majetok") {
    return {
      docType: "predpis-zasady-majetok",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Zasady-Hospodarenia-Majetok-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 9 ods. 1, § 9a a § 9aa zákona SNR č. 138/1991 Zb. o majetku obcí (vrátane novely č. 204/2023 Z. z.)",
      regulationKindLabel: `POVINNÝ PREDPIS SCHVAĽOVANÝ ZASTUPITEĽSTVOM • Č. ${p.docNumber}`,
      mainTitle: `ZÁSADY HOSPODÁRENIA A NAKLADANIA S MAJETKOM ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} v súlade s § 9 ods. 1 zákona SNR č. 138/1991 Zb. o majetku obcí v znení neskorších predpisov (vrátane novely č. 204/2023 Z. z.) a § 11 ods. 4 písm. a) zákona SNR č. 369/1990 Zb. o obecnom zriadení schvaľuje tieto Zásady hospodárenia a nakladania s majetkom obce:`,
      sections: [
        {
          heading: "Článok 1 – Rozsah majetku a vymedzenie právomocí orgánov obce",
          paragraphs: [
            `1. Majetkom ${p.municipalityGenitive} sú nehnuteľné a hnuteľné veci vrátane finančných prostriedkov, pohľadávok a iných majetkových práv vo vlastníctve obce.`,
            `2. ${t.councilName} vždy schvaľuje: zmluvné prevody vlastníctva nehnuteľného majetku, prevody hnuteľného majetku nad hodnotu ${p.propertyMayorLimit} EUR, nakladanie s majetkovými právami nad ${p.propertyMayorLimit} EUR, vklady majetku do obchodných spoločností a zriaďovanie vecných bremien.`,
            `3. ${t.mayorTitle} je oprávnený samostatne rozhodovať o nadobúdaní a prevode hnuteľného majetku do hodnoty ${p.propertyMayorLimit} EUR (v rámci schváleného rozpočtu) a o krátkodobom prenájme priestorov obce na dobu nepresahujúcu 10 dní.`,
          ],
        },
        {
          heading: "Článok 2 – Prevody vlastníctva majetku obce (§ 9a zákona č. 138/1991 Zb.)",
          paragraphs: [
            "1. Prevody vlastníctva majetku obce sa musia vykonať prednostne na základe: a) obchodnej verejnej súťaže, b) dobrovoľnej dražby alebo c) priamym predajom najmenej za cenu vo výške všeobecnej hodnoty majetku stanovenej znaleckým posudkom.",
            `2. Zámer predať majetok obce a spôsob prevodu je obec povinná zverejniť najmenej na 15 dní pred schvaľovaním prevodu v ${t.councilShort} na úradnej tabuli a na webovom sídle ${p.websiteUrl}.`,
            "3. Prevod z dôvodu hodného osobitného zreteľa (§ 9a ods. 15 písm. f) zákona č. 138/1991 Zb. v znení novely č. 204/2023 Z. z.) musí byť riadne odôvodnený, podložený všeobecnou hodnotou majetku a schválený trojpätinovou väčšinou všetkých poslancov obecného zastupiteľstva.",
          ],
        },
        {
          heading: "Článok 3 – Prenechávanie majetku obce do nájmu (§ 9aa zákona č. 138/1991 Zb.)",
          paragraphs: [
            `Pri prenechávaní majetku obce do nájmu sa primerane uplatňujú ustanovenia o transparentnom zverejnení zámeru (min. 15 dní na úradnej tabuli a ${p.websiteUrl}) a zmluvnom nájomnom najmenej vo výške trhového nájomného v danom mieste a čase, okrem zákonných výnimiek (krátkodobý nájom do 10 dní, nájom bytov podľa osobitného VZN, majetok s nízkou hodnotou).`,
          ],
        },
        {
          heading: "Článok 4 – Evidencia, ochrana, vyraďovanie majetku a záverečné ustanovenia",
          paragraphs: [
            `Obec je povinná majetok zveľaďovať, chrániť pred poškodením a zničením, uplatňovať práva z pohľadávok a viesť riadnu účtovnú a operatívnu evidenciu. Týmito Zásadami sa ruší ${p.repealedRegulation}. Zásady nadobúdajú účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Zverejnené na webovom sídle: ${p.websiteUrl} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 17. ŠTATÚT OBCE A ROKOVACÍ PORIADOK OZ (ZÁKON Č. 369/1990 Zb.)
  // =========================================================================
  if (p.docType === "predpis-statut-rokovaci") {
    return {
      docType: "predpis-statut-rokovaci",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Statut-a-Rokovaci-Poriadok-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 11 ods. 4 písm. k) a § 12 ods. 12 zákona SNR č. 369/1990 Zb. o obecnom zriadení",
      regulationKindLabel: `ZÁKLADNÁ ORGANIZAČNÁ NORMA OBCE • Č. ${p.docNumber}`,
      mainTitle: `ŠTATÚT ${p.municipalityGenitive.toUpperCase()} A ROKOVACÍ PORIADOK ${t.councilGen.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} v súlade s § 11 ods. 4 písm. k) a § 12 ods. 12 zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov vydáva tento Štatút a Rokovací poriadok zastupiteľstva:`,
      sections: [
        {
          heading: "ČASŤ I. – ŠTATÚT OBCE / MESTA",
          paragraphs: [
            `Čl. 1 Postavenie a symboly: ${p.municipalityName} je samostatný územný samosprávny a správny celok Slovenskej republiky (právnická osoba). Symbolmi obce sú erb, vlajka a pečať obce zapísané v Heraldickom registri SR.`,
            `Čl. 2 Orgány obce: Orgánmi obce sú ${t.councilName} a ${t.mayorTitle}. ${t.councilName} zriaďuje svoje stále a dočasné komisie (finančná, stavebná, kultúrno-športová, komisia na ochranu verejného záujmu) a volí hlavného kontrolóra obce (${p.controllerName}).`,
            `Čl. 3 Hospodárenie a práva obyvateľov: Základom finančného hospodárenia je rozpočet obce schvaľovaný na kalendárny rok. Obyvatelia majú právo zúčastňovať sa na zasadnutiach ${t.councilShort}, predkladať petície, pripomienky k návrhom VZN a interpelácie.`,
          ],
        },
        {
          heading: "ČASŤ II. – ROKOVACÍ PORIADOK ZASTUPITEĽSTVA (§ 12 zákona č. 369/1990 Zb.)",
          paragraphs: [
            `Čl. 4 Zvolávanie zasadnutí: ${t.councilName} zasadá podľa potreby, najmenej však raz za tri mesiace. Zasadnutie zvoláva a vedie ${t.mayorTitle}. Návrh programu zasadnutia sa zverejňuje na úradnej tabuli a webovom sídle ${p.websiteUrl} aspoň 3 dni pred zasadnutím.`,
            `Čl. 5 Uznášaniaschopnosť a hlasovanie: ${t.councilName} je spôsobilé rokovať a uznášať sa, ak je prítomná nadpolovičná väčšina všetkých poslancov. Na prijatie uznesenia je potrebný súhlas nadpolovičnej väčšiny prítomných poslancov; na prijatie VZN je potrebný súhlas trojpätinovej väčšiny prítomných poslancov (§ 12 ods. 7).`,
            `Čl. 6 Verejnosť rokovania, zápisnica a GDPR: Rokovania ${t.councilShort} sú zásadne verejné. Z každého rokovania sa vyhotovuje zápisnica a uznesenia, ktoré sa po overení overovateľmi a dôslednej anonymizácii osobných údajov občanov (v súlade s GDPR od 25. 5. 2018) zverejňujú na ${p.websiteUrl}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Zrušuje sa: ${p.repealedRegulation} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 18. SMERNICA O VEDENÍ ÚČTOVNÍCTVA A ÚČTOVNOM ROZVRHU (431/2002 Z. z.)
  // =========================================================================
  if (p.docType === "smernica-uctovnictvo") {
    return {
      docType: "smernica-uctovnictvo",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-Vedenie-Uctovnictva-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: zákon č. 431/2002 Z. z. o účtovníctve, Opatrenie MF SR č. MF/16786/2007-31 & zákon č. 583/2004 Z. z.",
      regulationKindLabel: `INTERNÝ ÚČTOVNÝ PREDPIS Č. ${p.docNumber}`,
      mainTitle: `SMERNICA O VEDENÍ ÚČTOVNÍCTVA, ÚČTOVNOM ROZVRHU A ZOSTAVOVANÍ ÚČTOVNEJ ZÁVIERKY ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade so zákonom č. 431/2002 Z. z. o účtovníctve v znení neskorších predpisov a Opatrením MF SR č. MF/16786/2007-31 pre rozpočtové a príspevkové organizácie, obce a VÚC vydáva túto internú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Všeobecné zásady vedenia účtovníctva a účtovný rozvrh",
          paragraphs: [
            `1. Účtovná jednotka ${p.municipalityName} (IČO: ${p.ico}) účtuje v sústave podvojného účtovníctva za účtovné obdobie kalendárneho roka. Za vedenie účtovníctva v súlade s touto smernicou zodpovedá ${p.accountantName}.`,
            "2. Účtovný rozvrh zostavuje účtovná jednotka pre každé účtovné obdobie v súlade s rámcovou účtovou osnovou MF SR, s povinným analytickým členením podľa zdrojov financovania (vlastné príjmy, štátny rozpočet – prenesený výkon, fondy EÚ, účelové fondy) a rozpočtovej klasifikácie.",
          ],
        },
        {
          heading: "Článok 2 – Zásady časového rozlíšenia, oprávok, rezerv a fondov obce",
          paragraphs: [
            "1. Náklady a výnosy sa účtujú do obdobia, s ktorým časovo a vecne súvisia (účty 381, 383, 384, 385). Hranica nevýznamnosti pre časové rozlíšenie pravidelne sa opakujúcich drobných nákladov (predplatné, poistné) sa stanovuje do 100 EUR.",
            "2. Rezervný fond obce (účet 427 / osobitná analytika bankového účtu) sa tvorí z prebytku rozpočtu obce vo výške najmenej 10 % v súlade s § 15 zákona č. 583/2004 Z. z. a čerpá sa výlučne na základe uznesenia obecného zastupiteľstva. Sociálny fond sa tvorí a čerpá podľa zákona č. 152/1994 Z. z.",
          ],
        },
        {
          heading: "Článok 3 – Účtovná závierka, konsolidácia a zverejňovanie v RÚZ",
          paragraphs: [
            "Riadna individuálna účtovná závierka (Súvaha, Výkaz ziskov a strát, Poznámky) sa zostavuje k 31. decembru a ukladá sa do Registra účtovných závierok (RÚZ) prostredníctvom systému RISSAM / Finančnej správy v zákonných termínoch. Ročnú účtovnú závierku obce overuje audítor v súlade s § 9 ods. 4 zákona č. 369/1990 Zb.",
          ],
        },
        {
          heading: "Článok 4 – Záverečné ustanovenia",
          paragraphs: [
            `Touto smernicou sa ruší ${p.repealedRegulation}. Smernica nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Vypracoval: ${p.accountantName} • Schválil: ${p.mayorName}, ${t.mayorTitle}`,
        `Dátum vydania: ${p.approvalDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 19. SMERNICA O INVENTARIZÁCII MAJETKU A ZÁVÄZKOV + ODPISOVÝ PLÁN
  // =========================================================================
  if (p.docType === "smernica-inventarizacia") {
    return {
      docType: "smernica-inventarizacia",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-Inventarizacia-Odpisovy-Plan-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 28, § 29 a § 30 zákona č. 431/2002 Z. z. o účtovníctve & § 22 zákona č. 595/2003 Z. z.",
      regulationKindLabel: `INTERNÝ ÚČTOVNÝ PREDPIS Č. ${p.docNumber}`,
      mainTitle: `SMERNICA O INVENTARIZÁCII MAJETKU, ZÁVÄZKOV A ODPISOVÝ PLÁN DLHODOBÉHO MAJETKU ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 28, § 29 a § 30 zákona č. 431/2002 Z. z. o účtovníctve v znení neskorších predpisov vydáva túto smernicu o inventarizácii a odpisový plán obce:`,
      sections: [
        {
          heading: "Článok 1 – Druhy, termíny a organizácia inventarizácie (§ 29–30)",
          paragraphs: [
            "1. Riadna inventarizácia majetku, záväzkov a rozdielu majetku a záväzkov sa vykonáva každoročne ku dňu riadnej účtovnej závierky (31. 12.). Mimoriadna inventarizácia sa vykonáva pri zmene hmotne zodpovedného zamestnanca, po živelnej pohrome alebo krádeži.",
            `2. Fyzickú inventúru hmotného majetku možno vykonať v priebehu posledných troch mesiacov účtovného obdobia s preukázaním stavu k 31. 12. prírastkami a úbytkami. Peňažné prostriedky v hotovosti sa inventarizujú fyzicky k 31. 12.; pohľadávky, záväzky a bankové účty dokladovou inventúrou. Ústrednú inventarizačnú komisiu (ÚIK) menuje písomným príkazom ${t.mayorTitle}.`,
          ],
        },
        {
          heading: "Článok 2 – Inventúrny súpis, inventarizačný zápis a vysporiadanie rozdielov",
          paragraphs: [
            "Inventúrny súpis musí obsahovať povinné náležitosti podľa § 30 ods. 2 zákona o účtovníctve vrátane podpisov členov komisie a osôb zodpovedných za majetok. Inventarizačný rozdiel (manko/schodok alebo prebytok) sa zaúčtuje do účtovného obdobia, za ktoré sa stav overoval.",
          ],
        },
        {
          heading: "Článok 3 – Odpisový plán dlhodobého hmotného a nehmotného majetku (§ 28)",
          paragraphs: [
            `Dlhodobý hmotný majetok (vstupná cena nad 1 700 €) a dlhodobý nehmotný majetok (nad 2 400 €) sa odpisuje rovnomerne mesačne od mesiaca zaradenia do užívania podľa schválenej doby použiteľnosti:`,
          ],
          table: {
            headers: ["Skupina obecného majetku", "Príklady majetku obce", "Doba odpisovania (roky)", "Metóda"],
            rows: [
              ["1. Softvér a licencie (DNM > 2 400 €)", "Účtovný SW, registratúrny systém, GIS", "4 roky", "Rovnomerná"],
              ["2. Výpočtová a kancelárska technika", "Počítače, servery, multifunkčné tlačiarne", "4 roky", "Rovnomerná"],
              ["3. Dopravné prostriedky a komunálna technika", "Traktor, kosačky, obecné vozidlo, hasičské vozidlo", "4 – 6 rokov", "Rovnomerná"],
              ["4. Drobná technická infraštruktúra a ihriská", "Detské ihriská, verejné osvetlenie, oplotenia", "8 – 12 rokov", "Rovnomerná"],
              ["5. Budovy, komunikácie a inžinierske stavby", "Obecný úrad, KD, MŠ/ZŠ, nájomné byty, cesty, kanalizácia", "20 – 40 rokov", "Rovnomerná"],
              ["6. Pozemky a umelecké diela", "Stavebné a ostatné pozemky obce", "Neodpisujú sa", "—"],
            ],
          },
        },
        {
          heading: "Článok 4 – Záverečné ustanovenia",
          paragraphs: [
            `Touto smernicou sa ruší ${p.repealedRegulation}. Smernica a odpisový plán nadobúdajú účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Zodpovedná osoba za evidenciu majetku a odpisy: ${p.accountantName}`,
        `Vydal dňa ${p.approvalDate} s účinnosťou od ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 20. REGISTRATÚRNY PORIADOK A REGISTRATÚRNY PLÁN OBCE (395/2002 Z. z.)
  // =========================================================================
  if (p.docType === "smernica-registratura") {
    return {
      docType: "smernica-registratura",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Registraturny-Poriadok-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 16 ods. 2 písm. b) zákona č. 395/2002 Z. z. o archívoch a registratúrach & vyhláška MV SR č. 628/2002 Z. z.",
      regulationKindLabel: `POVINNÝ INTERNÝ PREDPIS • Č. ${p.docNumber}`,
      mainTitle: `REGISTRATÚRNY PORIADOK A RÁMCOVÝ REGISTRATÚRNY PLÁN ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 16 ods. 2 písm. b) zákona č. 395/2002 Z. z. o archívoch a registratúrach v znení neskorších predpisov a vyhláškou MV SR č. 628/2002 Z. z. (po prerokovaní a schválení registratúrneho plánu príslušným štátnym archívom) vydáva tento Registratúrny poriadok:`,
      sections: [
        {
          heading: "Článok 1 – Správa registratúry, podateľňa a elektronická schránka (ÚPVS)",
          paragraphs: [
            `1. Správa registratúry v ${p.municipalityName} zahŕňa prijímanie, triedenie, evidovanie, obeh, vybavovanie, odosielanie, ukladanie, ochranu a vyraďovanie listinných aj elektronických registratúrnych záznamov (vrátane podaní doručených do elektronickej schránky obce na www.slovensko.sk).`,
            "2. Všetky doručené zásielky sa v deň doručenia zaevidujú v registratúrnom denníku pod evidenčným číslom a označia sa registratúrnou značkou a znakom hodnoty podľa registratúrneho plánu.",
          ],
        },
        {
          heading: "Článok 2 – Rámcový registratúrny plán a lehoty uloženia vybraných spisov",
          paragraphs: ["Prehľad základných vecných skupín, znakov hodnoty (A = archívny dokument) a lehôt uloženia:"],
          table: {
            headers: ["Reg. značka", "Vecná skupina registratúrnych záznamov", "Znak hodnoty / Lehota uloženia"],
            rows: [
              ["A-1", "Zápisnice, uznesenia OZ/MsZ a schválené VZN obce", "A – 10 rokov (trvalá archívna hodnota)"],
              ["A-2", "PHSR, Územný plán obce, Štatút a kronika obce", "A – 10 rokov (trvalá archívna hodnota)"],
              ["B-1", "Rozpočet obce, záverečný účet a účtovné závierky", "A – 10 rokov"],
              ["B-2", "Účtovné doklady, faktúry, objednávky a ZFK", "10 rokov (bez znaku A)"],
              ["C-1", "Zmluvy o prevode majetku obce a nájomné zmluvy (ŠFRB)", "A – 10 rokov po ukončení platnosti"],
              ["D-1", "Dokumentácia verejného obstarávania", "10 rokov po skončení VO / zmluvy"],
              ["E-1", "Mzdové listy a osobné spisy zamestnancov", "A – do 70 rokov veku zamestnanca"],
            ],
          },
        },
        {
          heading: "Článok 3 – Vyraďovacie konanie a ochrana registratúry",
          paragraphs: [
            "Vyraďovanie registratúrnych záznamov, ktorým uplynuli lehoty uloženia, sa vykonáva najmenej raz za päť rokov na základe návrhu na vyradenie predloženého príslušnému pracovisku Štátneho archívu MV SR. Bez právoplatného rozhodnutia štátneho archívu nesmie obec žiadny spis zničiť.",
          ],
        },
      ],
      closingClauseLines: [
        `Schválil: ${p.mayorName}, ${t.mayorTitle} • Dátum: ${p.approvalDate} • Účinnosť od: ${p.effectiveDate}`,
        "Upozornenie: Registratúrny plán obce podlieha schváleniu príslušným štátnym archívom (§ 16 ods. 3 zákona č. 395/2002 Z. z.).",
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 21. ORGANIZAČNÝ, PRACOVNÝ PORIADOK A ZÁSADY ODMEŇOVANIA
  // =========================================================================
  if (p.docType === "smernica-personalistika") {
    return {
      docType: "smernica-personalistika",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Organizacny-Pracovny-Poriadok-Odmenovanie-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: § 84 Zákonníka práce, zákon č. 553/2003 Z. z. o odmeňovaní vo verejnom záujme & § 25 ods. 8 zákona č. 369/1990 Zb.",
      regulationKindLabel: `INTERNÝ PERSONÁLNY A ORGANIZAČNÝ PREDPIS • Č. ${p.docNumber}`,
      mainTitle: `ORGANIZAČNÝ PORIADOK ${t.officeGen.toUpperCase()}, PRACOVNÝ PORIADOK A ZÁSADY ODMEŇOVANIA POSLANCOV A ZAMESTNANCOV`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 13 ods. 4 a § 16 zákona SNR č. 369/1990 Zb. o obecnom zriadení, § 84 zákona č. 311/2001 Z. z. Zákonník práce a zákonom č. 553/2003 Z. z. o odmeňovaní niektorých zamestnancov pri výkone práce vo verejnom záujme (a v časti odmeňovania poslancov v nadväznosti na uznesenie ${t.councilGen} č. ${p.resolutionNumber}) vydáva tento predpis:`,
      sections: [
        {
          heading: "Článok 1 – Organizačná štruktúra úradu a riadenie",
          paragraphs: [
            `1. ${t.officeName} je výkonným orgánom ${t.councilGen} a ${t.mayorTitle}, zloženým zo zamestnancov obce. Prácu úradu riadi a organizuje ${t.mayorTitle} (${p.mayorName}), resp. prednosta úradu, ak je funkcia zriadená.`,
            `2. Základné agendy úradu: ekonomicko-účtovná agenda a rozpočet (${p.accountantName}), dane a poplatky, správa majetku a nájomných bytov, podateľňa a registratúra, matrika a evidencia obyvateľov, technická údržba obce. Nezávislú vnútornú kontrolu vykonáva hlavný kontrolór (${p.controllerName}).`,
          ],
        },
        {
          heading: "Článok 2 – Pracovný poriadok (§ 84 Zákonníka práce)",
          paragraphs: [
            "1. Ustanovený týždenný pracovný čas zamestnancov je 37,5 hodiny týždenne (pri jednozmennej prevádzke). Evidencia pracovného času sa vedie denne.",
            "2. Zamestnanci sú povinní zachovávať mlčanlivosť o osobných údajoch a chránených skutočnostiach, dodržiavať etický kódex zamestnanca verejnej správy, predpisy BOZP/PO a riadne hospodáriť so zvereným majetkom obce.",
          ],
        },
        {
          heading: "Článok 3 – Odmeňovanie zamestnancov a Zásady odmeňovania poslancov",
          paragraphs: [
            "1. Zamestnanci obce sú zaradení do platových tried a stupňov podľa katalógu pracovných činností a stupnice platových taríf zákona č. 553/2003 Z. z. Výplatný termín mzdy je do 12. dňa nasledujúceho kalendárneho mesiaca.",
            "2. Poslancom zastupiteľstva patrí za výkon funkcie odmena podľa účasti na zasadnutiach zastupiteľstva a komisií v súlade so Zásadami odmeňovania schválenými zastupiteľstvom. Podľa § 25 ods. 8 zákona č. 369/1990 Zb. nesmie celková odmena poslanca (okrem zástupcu starostu) v kalendárnom roku presiahnuť jeden mesačný plat starostu bez zvýšenia.",
          ],
        },
      ],
      closingClauseLines: [
        `Vydal / schválil dňa: ${p.approvalDate} • Zrušuje sa: ${p.repealedRegulation} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 22. BEZPEČNOSTNÁ SMERNICA GDPR A URČENIE ZODPOVEDNEJ OSOBY (DPO)
  // =========================================================================
  if (p.docType === "smernica-gdpr") {
    return {
      docType: "smernica-gdpr",
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Bezpecnostna-Smernica-GDPR-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge: "Súlad: Nariadenie (EÚ) 2016/679 (GDPR – účinné od 25. 5. 2018) & zákon č. 18/2018 Z. z. o ochrane osobných údajov",
      regulationKindLabel: `INTERNÁ BEZPEČNOSTNÁ SMERNICA GDPR • Č. ${p.docNumber}`,
      mainTitle: `BEZPEČNOSTNÁ SMERNICA O OCHRANE OSOBNÝCH ÚDAJOV (GDPR), ANONYMIZÁCII ZVEREJŇOVANÝCH DOKUMENTOV A VÝKONE FUNKCIE DPO V ${p.municipalityName.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive} (ako štatutárny orgán prevádzkovateľa – orgánu verejnej moci), v súlade s čl. 24, čl. 32 a čl. 37 Nariadenia Európskeho parlamentu a Rady (EÚ) 2016/679 (GDPR) a zákonom č. 18/2018 Z. z. o ochrane osobných údajov vydáva túto bezpečnostnú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Identifikácia prevádzkovateľa a Zodpovednej osoby (DPO – čl. 37 GDPR)",
          paragraphs: [
            `1. Prevádzkovateľom osobných údajov je ${p.municipalityName}, so sídlom ${p.seatAddress}, IČO: ${p.ico}, e-mail: ${p.officialEmail}.`,
            `2. Ako orgán verejnej moci má obec povinnosť určiť Zodpovednú osobu (DPO) podľa čl. 37 ods. 1 písm. a) GDPR a oznámiť ju Úradu na ochranu osobných údajov SR (ÚOOÚ). Kontakt na DPO (${p.dpoContact}) je trvalo zverejnený na webovom sídle ${p.websiteUrl}.`,
          ],
        },
        {
          heading: "Článok 2 – Záväzné pravidlá anonymizácie dokumentov zverejňovaných na webe a v CRZ",
          paragraphs: [
            "V záujme predchádzania únikom osobných údajov pri plnení infozákona (§ 5a a § 5b zákona č. 211/2000 Z. z.) sú zamestnanci úradu pred každým zverejnením zmluvy, faktúry, objednávky, uznesenia alebo zápisnice OZ na webe alebo v CRZ povinní dôsledne a trvalo odstrániť (vymazať zo zdrojového súboru, nikdy nie len graficky prekryť čiernym obdĺžnikom v PDF!):",
          ],
          bullets: [
            "rodné číslo, dátum narodenia a číslo občianskeho preukazu alebo pasu každej fyzickej osoby,",
            "vlastnoručný podpis fyzickej osoby (pri skenoch zmlúv), súkromné telefónne číslo, súkromný e-mail a číslo bankového účtu (IBAN) fyzickej osoby – nepodnikateľa,",
            "presnú adresu trvalého pobytu (s číslom domu) a osobitné kategórie údajov podľa čl. 9 GDPR (zdravotný stav, ZŤP, hmotná núdza, sociálna výpomoc) v zápisniciach a uzneseniach OZ.",
          ],
        },
        {
          heading: "Článok 3 – Technické a organizačné bezpečnostné opatrenia (čl. 32 GDPR)",
          paragraphs: [
            "1. Prístup k informačným systémom obce (účtovníctvo, matrika, dane, ÚPVS) je chránený unikátnym prihlasovacím menom a silným heslom, automatickým zamykaním obrazovky a pravidelným šifrovaným zálohovaním dát.",
            "2. Listinné spisy obsahujúce osobné údaje sa ukladajú v uzamykateľných skriniach a po uplynutí lehôt uloženia sa bezpečne skartujú v súlade s registratúrnym poriadkom.",
          ],
        },
        {
          heading: "Článok 4 – Postup pri bezpečnostnom incidente (čl. 33 GDPR – lehota 72 hodín)",
          paragraphs: [
            `Každý zamestnanec je povinný bezodkladne (najneskôr v ten istý deň) nahlásiť podozrenie z úniku alebo neoprávneného zverejnenia osobných údajov ${t.mayorTitle} a Zodpovednej osobe (DPO: ${p.dpoContact}). Prevádzkovateľ posúdi riziko a v prípade potreby oznámi porušenie ochrany osobných údajov ÚOOÚ SR bez zbytočného odkladu, najneskôr do 72 hodín po tom, ako sa o ňom dozvedel.`,
          ],
        },
      ],
      closingClauseLines: [
        `Zodpovedná osoba (DPO): ${p.dpoContact} • Zverejnené na: ${p.websiteUrl}`,
        `Vydal dňa ${p.approvalDate} • Zrušuje sa: ${p.repealedRegulation} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [],
    };
  }

  // =========================================================================
  // 23. VYHLÁSENIE O PRÍSTUPNOSTI WEBOVÉHO SÍDLA (VYHLÁŠKA MIRRI č. 78/2020 Z. z.)
  // =========================================================================
  if (p.docType === "vyhlasenie-pristupnost") {
    return {
      docType: p.docType,
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Vyhlasenie-o-pristupnosti-MIRRI`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: Zákon č. 95/2019 Z. z. o ITVS • Vyhláška MIRRI SR č. 78/2020 Z. z. (v znení vyhl. č. 546/2021 Z. z.) • EN 301 549 / WCAG 2.1 AA • Smernica (EÚ) 2016/2102",
      regulationKindLabel: "POVINNÝ DOKUMENT WEBOVÉHO SÍDLA",
      mainTitle: `VYHLÁSENIE O PRÍSTUPNOSTI WEBOVÉHO SÍDLA ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.municipalityName} (IČO: ${p.ico}, sídlo: ${p.seatAddress}) sa zaväzuje sprístupniť svoje webové sídlo ${p.websiteUrl} v súlade so zákonom č. 95/2019 Z. z. o informačných technológiách verejnej správy a o zmene a doplnení niektorých zákonov v znení neskorších predpisov a vykonávacou vyhláškou MIRRI SR č. 78/2020 Z. z. o štandardoch pre informačné technológie verejnej správy (v znení vyhlášky č. 546/2021 Z. z.). Toto vyhlásenie o prístupnosti sa vzťahuje na webové sídlo ${p.websiteUrl}.`,
      sections: [
        {
          heading: "Článok 1 – Stav súladu",
          paragraphs: [
            `Webové sídlo ${p.websiteUrl} je v ČIASTOČNOM SÚLADE so zákonom č. 95/2019 Z. z. o informačných technológiách verejnej správy a s príslušnými technickými požiadavkami podľa európskej normy EN 301 549 (WCAG 2.1 úroveň AA) z dôvodu prvkov neprístupného obsahu uvedených v článku 2 tohto vyhlásenia.`,
          ],
        },
        {
          heading: "Článok 2 – Neprístupný obsah a odôvodnenie",
          paragraphs: [
            "Nižšie uvedený obsah nie je prístupný z týchto dôvodov:",
          ],
          bullets: [
            "a) Nesúlad s pravidlami prístupnosti (vyhláška č. 78/2020 Z. z.): Niektoré staršie vložené obrázky nemusia obsahovať úplný alternatívny text (alt), prípadne niektoré staršie dokumenty vytvorené vo formáte PDF nie sú plne štruktúrované značkami (PDF/UA) alebo neobsahujú strojovo čitateľnú textovú vrstvu (skenované prílohy).",
            "b) Neprimeraná záťaž (§ 14 ods. 3 zákona č. 95/2019 Z. z.): Rozsiahly archív starších dokumentov (zápisnice, uznesenia, zmluvy, územnoplánovacie mapy a skeny dokumentov tretích strán zverejnených pred zavedením štandardov prístupnosti) nie je dodatočne ručne prerábaný do plne štruktúrovanej podoby z dôvodu neprimeranej administratívnej, časovej a finančnej záťaže pre samosprávu. Na požiadanie občana poskytne úrad príslušný dokument v prístupnej alternatívnej podobe.",
            "c) Obsah, ktorý nepatrí do rozsahu pôsobnosti predpisov: Archívne súbory zverejnené pred 23. septembrom 2018 (ak sa nepoužívajú v aktívnych administratívnych procesoch), živé video/audio prenosy zo zasadnutí zastupiteľstva a mapové podklady, pri ktorých sú kľúčové údaje sprístupnené v textovej forme.",
          ],
        },
        {
          heading: "Článok 3 – Vypracovanie tohto vyhlásenia o prístupnosti",
          paragraphs: [
            `Toto vyhlásenie o prístupnosti bolo vypracované dňa ${p.approvalDate}.`,
            `Vyhlásenie bolo vypracované na základe samohodnotenia vykonaného ${p.municipalityName} s podporou automatizovaného auditu prístupnosti podľa vyhlášky MIRRI SR č. 78/2020 Z. z. (WCAG 2.1 AA).`,
            `Vyhlásenie bolo naposledy skontrolované a aktualizované dňa ${p.approvalDate}. Povinná pravidelná kontrola vyhlásenia sa vykonáva najmenej raz ročne.`,
          ],
        },
        {
          heading: "Článok 4 – Spätná väzba a kontaktné informácie",
          paragraphs: [
            `V prípade akýchkoľvek problémov s prístupnosťou webového sídla ${p.websiteUrl}, oznámenia nesúladu alebo žiadosti o poskytnutie informácie/dokumentu v prístupnej forme môžete kontaktovať ${t.officeName} ${p.municipalityGenitive}:`,
          ],
          bullets: [
            `Zodpovedná osoba za správu obsahu webu: ${t.officeName} – ${p.municipalityName}`,
            `Adresa: ${p.seatAddress}`,
            `E-mail pre podnety a spätnú väzbu: ${p.officialEmail}`,
            `Štatutárny zástupca: ${p.mayorName}, ${t.mayorTitle}`,
          ],
        },
        {
          heading: "Článok 5 – Vynucovacie konanie",
          paragraphs: [
            "V prípade neuspokojivých odpovedí na podnety alebo žiadosti zaslané v rámci spätnej väzby podľa článku 4 sa môžete obrátiť na subjekt poverený presadzovaním práva (vynucovací orgán):",
          ],
          bullets: [
            "Názov: Ministerstvo investícií, regionálneho rozvoja a informatizácie SR (MIRRI SR)",
            "Adresa: Pribinova 25, 811 09 Bratislava",
            "E-mail: audit@mirri.gov.sk",
            "Webová stránka: https://mirri.gov.sk",
          ],
        },
      ],
      closingClauseLines: [
        `Zverejnenie: Povinne umiestniť v pätičke všetkých podstránok webu ${p.websiteUrl} (sekcia „Vyhlásenie o prístupnosti“).`,
        `Vyhotovené dňa ${p.approvalDate} • Platnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA Č. 1 – INTERNÝ METODICKÝ POKYN PRE ÚRAD",
          title: "PRAVIDLÁ TVORBY A ZVEREJŇOVANIA PRÍSTUPNÝCH DOKUMENTOV (WORD A PDF)",
          sections: [
            {
              heading: "1. Ako správne vytvárať nové dokumenty na zverejnenie",
              paragraphs: [
                `Tento stručný návod je určený všetkým zamestnancom ${t.officeGen} ${p.municipalityGenitive}, ktorí pripravujú VZN, oznamy, uznesenia alebo zmluvy na zverejnenie na webe ${p.websiteUrl}.`,
              ],
              bullets: [
                "Vždy exportujte PDF priamo z Wordu („Uložiť ako → PDF → Možnosti → Značky štruktúry dokumentu pre zjednodušenie ovládania“) – netlačte dokument len preto, aby ste ho znova naskenovali ako nečitateľný obrázok.",
                "V programe Word používajte zabudované štýly nadpisov (Nadpis 1, Nadpis 2, Normálny text), nie iba ručné zväčšenie a stučnenie písma.",
                "Pri obrázkoch a fotkách na webe alebo v dokumente vždy vyplňte krátky alternatívny text (popis, čo je na obrázku).",
                "V tabuľkách nepoužívajte prázdne bunky na zarovnávanie textu a vždy označte hlavičkový riadok tabuľky.",
                "Ak je nutné zverejniť podpísanú papierovú zmluvu, pred nahraním na web ju spracujte cez anonymizáciu (odstránenie rodného čísla, OP, súkromného IBAN-u a podpisu občana) a pri oznamoch vždy pripojte aj krátky textový súhrn priamo na stránke.",
              ],
            },
            {
              heading: "2. Lehoty na vybavenie podnetu občana",
              paragraphs: [
                `Ak občan nahlási prostredníctvom spätnej väzby (${p.officialEmail}) neprístupný obsah alebo požiada o dokument v prístupnej podobe, úrad zabezpečí vybavenie požiadavky v primeranej lehote bezodkladne, spravidla do 15 pracovných dní (v odôvodnených prípadoch v lehote podľa zákona o slobodnom prístupe k informáciám).`,
              ],
            },
          ],
        },
      ],
    };
  }

  return null;
}
