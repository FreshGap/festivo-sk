import type { MunicipalDocType } from "./municipalDocumentGenerator";

export type ChecklistItemStatus =
  | "found_on_web"
  | "outdated_on_web"
  | "verified_from_attachment"
  | "not_found_on_web";

export type ChecklistCategory =
  | "vzn_povinne"
  | "plany_strategicke"
  | "vzn_situacne"
  | "smernice_interne"
  | "web_povinnosti";

export interface MunicipalChecklistItem {
  id: string;
  category: ChecklistCategory;
  title: string;
  lawReference: string;
  mustPublishOnWeb: boolean;
  publicationNote: string;
  keywords: string[];
  generatorDocType?: MunicipalDocType;
}

export const LEGISLATION_LAST_REVIEWED =
  "10. 12. 2026 (vrátane novely ZVO od 1. 8. 2024 – limit 50 000 €, zberu textilu od 1. 1. 2025, PHSR 539/2008 Z. z. a pravidiel GDPR od 25. 5. 2018)";

export const MUNICIPAL_CHECKLIST: MunicipalChecklistItem[] = [
  // A. POVINNÉ VZN (MUSIA BYŤ ZVEREJNENÉ NA WEBE)
  {
    id: "vzn-miestne-dane",
    category: "vzn_povinne",
    title: "VZN o miestnych daniach a poplatku za komunálne odpady",
    lawReference: "§ 7 zákona č. 582/2004 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené na webe / úradnej tabuli",
    generatorDocType: "vzn-dane-poplatky",
    keywords: [
      "miestnych daniach",
      "miestne dane",
      "daň z nehnuteľností",
      "dane z nehnuteľností",
      "poplatku za komunálne odpady",
      "poplatok za komunálne odpady",
      "ko a dso",
    ],
  },
  {
    id: "vzn-odpady",
    category: "vzn_povinne",
    title: "VZN o nakladaní s komunálnymi odpadmi a drobnými stavebnými odpadmi",
    lawReference: "§ 81 ods. 7 a 8 zákona č. 79/2015 Z. z. (vrátane textilu od 1. 1. 2025)",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené na webe",
    generatorDocType: "vzn-odpady",
    keywords: [
      "nakladaní s komunálnymi odpadmi",
      "nakladanie s komunálnymi odpadmi",
      "odpadové vzn",
      "nakladaní s ko",
      "zbere a preprave komunálnych odpadov",
      "systéme zberu komunálnych odpadov",
    ],
  },
  {
    id: "vzn-socialne-sluzby",
    category: "vzn_povinne",
    title: "VZN o poskytovaní sociálnych služieb a spôsobe úhrad",
    lawReference: "§ 72 a § 74 zákona č. 448/2008 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené (ak obec poskytuje sociálne služby)",
    generatorDocType: "vzn-socialne-sluzby",
    keywords: [
      "sociálnych službách",
      "poskytovaní sociálnych služieb",
      "úhradách za sociálne",
      "opatrovateľskej službe",
      "opatrovateľská služba",
      "úhrade za opatrovateľskú službu",
      "socialnych sluzbach",
    ],
  },
  {
    id: "vzn-trhovy-poriadok",
    category: "vzn_povinne",
    title: "VZN o trhovom poriadku",
    lawReference: "§ 5 a § 7 zákona č. 178/1998 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené (ak obec zriaďuje trhové miesta / jarmoky)",
    generatorDocType: "vzn-trhovy-poriadok",
    keywords: [
      "trhový poriadok",
      "trhovom poriadku",
      "trhové miesta",
      "predaja výrobkov a poskytovania služieb na trhových",
    ],
  },
  {
    id: "vzn-cistota-prevadzka",
    category: "vzn_povinne",
    title: "VZN o udržiavaní čistoty v obci, ochrane zelene a čase predaja",
    lawReference: "§ 4 ods. 3 písm. h) a ods. 5 zákona č. 369/1990 Zb.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené na webe / úradnej tabuli",
    generatorDocType: "vzn-cistota-prevadzka",
    keywords: [
      "udržiavaní čistoty",
      "verejnom poriadku",
      "ochrane verejnej zelene",
      "času predaja v obchode",
      "čase predaja v obchode",
      "pravidlách času predaja",
      "pravidlach casu predaja",
      "čase prevádzky služieb",
      "prevádzkovom čase",
    ],
  },

  // B. STRATEGICKÉ, ROZVOJOVÉ A KRÍZOVÉ PLÁNY OBCE
  {
    id: "plan-phsr",
    category: "plany_strategicke",
    title: "Program hospodárskeho rozvoja a sociálneho rozvoja obce (PHSR / PRO)",
    lawReference: "§ 8 zákona č. 539/2008 Z. z. o podpore regionálneho rozvoja",
    mustPublishOnWeb: true,
    publicationNote: "Povinný rozvojový dokument pre čerpanie dotácií a eurofondov",
    generatorDocType: "plan-phsr",
    keywords: [
      "phsr",
      "phrsr",
      "program hospodárskeho",
      "program rozvoja obce",
      "program rozvoja mesta",
      "hospodárskeho a sociálneho rozvoja",
    ],
  },
  {
    id: "plan-komunitny-socialny",
    category: "plany_strategicke",
    title: "Komunitný plán sociálnych služieb obce (KPSS)",
    lawReference: "§ 80 písm. a) a § 83 zákona č. 448/2008 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne vypracovaný a schválený zastupiteľstvom obce",
    generatorDocType: "plan-komunitny-socialny",
    keywords: [
      "komunitný plán",
      "komunitny plan",
      "komunitného plánu",
      "kpss",
    ],
  },
  {
    id: "vzn-povodnovy-plan",
    category: "plany_strategicke",
    title: "Povodňový plán záchranných prác obce",
    lawReference: "§ 10 a § 24 zákona č. 7/2010 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne vypracovaný, aktualizovaný a zverejnený plán obce",
    generatorDocType: "plan-povodnovy",
    keywords: ["povodňový plán", "povodňových záchranných", "ochrane pred povodňami"],
  },
  {
    id: "smernica-poziarny-poriadok",
    category: "plany_strategicke",
    title: "Požiarny poriadok obce (ochrana pred požiarmi)",
    lawReference: "§ 15 ods. 1 písm. d) zákona č. 314/2001 Z. z. & vyhl. č. 121/2002 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne schválený a zverejnený na úradnej tabuli / webe",
    generatorDocType: "smernica-poziarny-poriadok",
    keywords: [
      "požiarny poriadok",
      "požiarnom poriadku",
      "ochrane pred požiarmi",
      "požiarnej ochrane obce",
    ],
  },

  // C. SITUAČNÉ VZN A ZÁKLADNÉ SAMOSPRÁVNE NORMY
  {
    id: "predpis-zasady-majetok",
    category: "vzn_situacne",
    title: "Zásady hospodárenia a nakladania s majetkom obce",
    lawReference: "§ 9 ods. 1 zákona č. 138/1991 Zb. o majetku obcí",
    mustPublishOnWeb: true,
    publicationNote: "Povinne schválené zastupiteľstvom (každá obec a mesto)",
    generatorDocType: "predpis-zasady-majetok",
    keywords: [
      "zásady hospodárenia",
      "zásadách hospodárenia",
      "nakladania s majetkom",
      "nakladaní s majetkom",
      "hospodárenia s majetkom",
    ],
  },
  {
    id: "predpis-statut-rokovaci",
    category: "vzn_situacne",
    title: "Štatút obce a Rokovací poriadok obecného zastupiteľstva",
    lawReference: "§ 11 ods. 4 písm. k) a § 12 ods. 12 zákona č. 369/1990 Zb.",
    mustPublishOnWeb: true,
    publicationNote: "Základné organizačné normy schvaľované zastupiteľstvom",
    generatorDocType: "predpis-statut-rokovaci",
    keywords: [
      "štatút obce",
      "štatút mesta",
      "rokovací poriadok",
      "rokovacom poriadku",
    ],
  },
  {
    id: "vzn-najomne-byty",
    category: "vzn_situacne",
    title: "VZN o prideľovaní nájomných bytov (ŠFRB)",
    lawReference: "Zákon č. 443/2010 Z. z. (§ 12 a § 22)",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené (ak obec vlastní nájomné byty)",
    generatorDocType: "vzn-byty",
    keywords: [
      "prideľovaní nájomných bytov",
      "nakladaní s nájomnými bytmi",
      "pridelovani najomnych bytov",
      "nájomných bytov",
      "obecné nájomné byty",
      "šfrb",
    ],
  },
  {
    id: "vzn-pohrebisko",
    category: "vzn_situacne",
    title: "VZN / Prevádzkový poriadok pohrebiska (cintorína)",
    lawReference: "§ 18 a § 19 zákona č. 131/2010 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené (ak obec spravuje pohrebisko)",
    generatorDocType: "vzn-pohrebisko",
    keywords: [
      "poriadok pohrebiska",
      "poriadok pohrebísk",
      "prevádzkový poriadok cintorína",
      "pohrebiskách",
    ],
  },

  // D. INTERNÉ SMERNICE (NEMUSIA BYŤ ZVEREJNENÉ NA WEBE, ALE MUSIA BYŤ SCHVÁLENÉ)
  {
    id: "smernica-vo-50k",
    category: "smernice_interne",
    title: "Smernica o zadávaní zákaziek malého rozsahu (limit 50 000 € bez DPH)",
    lawReference: "§ 1 ods. 14 zákona č. 343/2015 Z. z. (novela od 1. 8. 2024)",
    mustPublishOnWeb: false,
    publicationNote: "Interná smernica (nemusí byť zverejnená na webe)",
    generatorDocType: "smernica-vo",
    keywords: [
      "zákaziek malého rozsahu",
      "smernica o verejnom obstarávaní",
      "smernica pre zadávanie zákaziek",
    ],
  },
  {
    id: "smernica-uctovnictvo",
    category: "smernice_interne",
    title: "Smernica o vedení účtovníctva a účtovnom rozvrhu",
    lawReference: "Zákon č. 431/2002 Z. z. & Opatrenie MF SR č. MF/16786/2007-31",
    mustPublishOnWeb: false,
    publicationNote: "Interná smernica (nemusí byť zverejnená na webe)",
    generatorDocType: "smernica-uctovnictvo",
    keywords: ["vedení účtovníctva", "smernica o účtovníctve", "účtovný rozvrh"],
  },
  {
    id: "smernica-obeh-dokladov",
    category: "smernice_interne",
    title: "Smernica o obehu účtovných dokladov",
    lawReference: "Zákon č. 431/2002 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Interná smernica (nemusí byť zverejnená na webe)",
    generatorDocType: "smernica-obeh",
    keywords: ["obehu účtovných dokladov", "obeh účtovných dokladov", "obeh dokladov"],
  },
  {
    id: "smernica-inventarizacia",
    category: "smernice_interne",
    title: "Smernica o inventarizácii majetku a záväzkov + Odpisový plán",
    lawReference: "§ 29–30 zákona č. 431/2002 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Interná smernica (nemusí byť zverejnená na webe)",
    generatorDocType: "smernica-inventarizacia",
    keywords: ["smernica o inventarizácii", "odpisový plán majetku", "inventarizácii majetku"],
  },
  {
    id: "smernica-financna-kontrola",
    category: "smernice_interne",
    title: "Smernica o vykonávaní základnej finančnej kontroly",
    lawReference: "§ 6–8 zákona č. 357/2015 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Interná smernica (nemusí byť zverejnená na webe)",
    generatorDocType: "smernica-zfk",
    keywords: ["smernica o finančnej kontrole", "základnej finančnej kontroly", "vykonávaní finančnej kontroly"],
  },
  {
    id: "smernica-registratura",
    category: "smernice_interne",
    title: "Registratúrny poriadok a registratúrny plán",
    lawReference: "§ 16 ods. 2 písm. b) zákona č. 395/2002 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Interný predpis (nemusí byť zverejnený na webe)",
    generatorDocType: "smernica-registratura",
    keywords: ["registratúrny poriadok", "registratúrny plán"],
  },
  {
    id: "smernica-personalistika",
    category: "smernice_interne",
    title: "Organizačný poriadok, Pracovný poriadok a Zásady odmeňovania",
    lawReference: "§ 84 ZP, zákon č. 369/1990 Zb. a č. 553/2003 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Interné predpisy (poriadok odmeňovania poslancov býva na webe)",
    generatorDocType: "smernica-personalistika",
    keywords: [
      "organizačný poriadok",
      "pracovný poriadok",
      "poriadok odmeňovania",
      "zásady odmeňovania",
    ],
  },
  {
    id: "smernica-staznosti-whistleblowing",
    category: "smernice_interne",
    title: "Zásady vybavovania sťažností a oznamovania protispoločenskej činnosti",
    lawReference: "Zákony č. 9/2010 Z. z. a č. 54/2019 Z. z.",
    mustPublishOnWeb: false,
    publicationNote: "Kanál na podávanie oznámení (whistleblowing) má byť zverejnený na webe",
    generatorDocType: "smernica-whistleblowing",
    keywords: [
      "vybavovania sťažností",
      "vybavovaní sťažností",
      "protispoločenskej činnosti",
      "oznamovateľov protispoločenskej",
      "kriminality alebo inej protispoločenskej činnosti",
      "oznamovaní protispoločenskej činnosti",
    ],
  },
  {
    id: "smernica-bozp-gdpr",
    category: "smernice_interne",
    title: "Ochrana osobných údajov (GDPR) a určenie Zodpovednej osoby (DPO)",
    lawReference: "Nariadenie GDPR (od 25. 5. 2018) a zákon č. 18/2018 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Informačná povinnosť GDPR a kontakt na DPO musia byť na webe",
    generatorDocType: "smernica-gdpr",
    keywords: [
      "ochrana osobných údajov",
      "osobnyudaj.sk",
      "zodpovedná osoba",
      "spracúvaní osobných údajov",
    ],
  },

  // E. POVINNOSTI WEBOVÉHO SÍDLA (MUSIA BYŤ ZVEREJNENÉ NA WEBE)
  {
    id: "web-uradna-tabula",
    category: "web_povinnosti",
    title: "Elektronická úradná tabuľa",
    lawReference: "Zákon č. 369/1990 Zb.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené na webe",
    keywords: ["úradná tabuľa", "uradna tabula", "uradna-tabula", "úradnej tabule"],
  },
  {
    id: "web-zmluvy-faktury",
    category: "web_povinnosti",
    title: "Zverejňovanie zmlúv, faktúr a objednávok",
    lawReference: "§ 5a a § 5b zákona č. 211/2000 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinne zverejnené na webe",
    keywords: [
      "zmluvy faktúry objednávky",
      "zmluvy, faktúry",
      "povinne-zverejnovanie/zmluvy",
      "zverejnovanie/zmluvy",
      "zverejňovanie zmlúv",
      "/zmluvy",
      "crz.gov.sk",
      "samospravaonline.sk",
      "centrálny register zmlúv",
    ],
  },
  {
    id: "web-wcag-pristupnost",
    category: "web_povinnosti",
    title: "Prístupnosť webu pre slabozrakých a Vyhlásenie o prístupnosti (WCAG 2.1)",
    lawReference: "Zákon č. 95/2019 Z. z. o ITVS a vyhláška MIRRI SR č. 78/2020 Z. z.",
    mustPublishOnWeb: true,
    publicationNote: "Povinné Vyhlásenie o prístupnosti (MIRRI SR) a režim pre slabozrakých",
    generatorDocType: "vyhlasenie-pristupnost",
    keywords: [
      "vyhlásenie o prístupnosti",
      "vyhlasenie o pristupnosti",
      "slabozrak",
      "vysoký kontrast",
      "/seniori",
      "bezbariérov",
      "textová verzia",
    ],
  },
];
