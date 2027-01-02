import { generateExtendedMunicipalDocument } from "./municipalDocumentTemplatesExtended";

export type MunicipalDocType =
  | "plan-phsr"
  | "plan-komunitny-socialny"
  | "plan-povodnovy"
  | "smernica-poziarny-poriadok"
  | "predpis-zasady-majetok"
  | "predpis-statut-rokovaci"
  | "smernica-vo"
  | "smernica-zfk"
  | "smernica-uctovnictvo"
  | "smernica-obeh"
  | "smernica-inventarizacia"
  | "smernica-registratura"
  | "smernica-personalistika"
  | "smernica-whistleblowing"
  | "smernica-gdpr"
  | "vzn-dane-poplatky"
  | "vzn-odpady"
  | "vzn-socialne-sluzby"
  | "vzn-trhovy-poriadok"
  | "vzn-cistota-prevadzka"
  | "vzn-byty"
  | "vzn-pohrebisko"
  | "vyhlasenie-pristupnost";

export type MunicipalityKind = "obec" | "mesto";

export interface DocumentGeneratorParams {
  docType: MunicipalDocType;
  municipalityKind: MunicipalityKind;
  municipalityName: string;       // napr. "Obec Trstín" alebo "Mesto Modra"
  municipalityGenitive: string;   // 2. pád: napr. "Obce Trstín" alebo "Mesta Modra"
  seatAddress: string;            // napr. "Trstín č. 99, 919 05 Trstín"
  ico: string;                    // napr. "00313084"
  dic: string;                    // napr. "2021162541"
  websiteUrl: string;             // napr. "www.trstin.sk"
  officialEmail: string;          // napr. "obec@trstin.sk"
  mayorName: string;              // napr. "Ing. Peter Novák"
  mayorRole: string;              // napr. "starosta obce" / "starostka obce" / "primátor mesta"
  controllerName: string;         // napr. "Ing. Mária Horváthová, hlavná kontrolórka"
  accountantName: string;         // napr. "Bc. Jana Kováčová, referentka účtovníctva a rozpočtu"

  // Evidenčné a schvaľovacie údaje
  docNumber: string;              // napr. "1/2026"
  issuePlace: string;             // napr. "V Trstíne"
  draftPostedDate: string;        // pre VZN: vyvesenie návrhu min. 15 dní pred OZ
  approvalDate: string;           // dátum vydania smernice / schválenia VZN na OZ
  resolutionNumber: string;       // pre VZN: č. uznesenia OZ
  finalPostedDate: string;        // pre VZN: vyvesenie schváleného VZN na úradnej tabuli
  effectiveDate: string;          // dátum účinnosti predpisu
  repealedRegulation: string;     // zrušovacie ustanovenie (predošlý predpis)

  // Špecifické parametre pre jednotlivé smernice a VZN
  voCashLimit: string;            // drobný hotovostný nákup v € bez DPH (napr. "300")
  voDirectOrderLimit: string;     // priama objednávka bez prieskumu v € bez DPH (napr. "5 000")
  voSimpleSurveyLimit: string;    // zjednodušený prieskum trhu 3 ponuky v € bez DPH (napr. "20 000")

  zfkSmallMunicipalityMode: boolean; // malá obec podľa § 7 ods. 2 zákona č. 357/2015 Z. z.

  dhmMinThreshold: string;        // hranica evidencie drobného hmotného majetku v € (napr. "300")
  invoiceApprovalDays: string;    // lehota kontroly faktúry v dňoch (napr. "5")
  bankIban: string;               // hlavný účet obce IBAN

  whistleblowingEmail: string;    // schránka pre oznamovanie protispoločenskej činnosti

  apartmentsAddress: string;      // adresa a súpisné čísla nájomných bytových domov
  depositMonths: string;          // výška zábezpeky v mesiacoch (max. 6 podľa § 12 ods. 7)
  depositBankIban: string;        // osobitný účet pre finančnú zábezpeku (§ 12 ods. 8)

  wasteCollectionCompany: string; // zberová spoločnosť
  mixedWasteInterval: string;     // interval vývozu zmesového KO
  collectionYardAddress: string;  // prevádzková doba a adresa zberného dvora
  textileCollectionMethod: string;// spôsob triedeného zberu textilu (od 1. 1. 2025)

  koRatePerPersonDay: string;     // sadzba poplatku za KO (€ / osoba / deň)
  dsoRatePerKg: string;           // sadzba poplatku za DSO (€ / kg)
  dogTaxRate: string;             // sadzba dane za psa (€ / rok)
  buildingLandTaxRate: string;    // sadzba dane zo stavieb na bývanie (€ / m2)

  cemeteryOperator: string;       // prevádzkovateľ pohrebiska
  cemeteryDecompositionYears: string; // tlecia doba (min. 10 rokov)
  graveFeeSingle10Y: string;      // nájomné jednohrob na 10 rokov (€)
  graveFeeDouble10Y: string;      // nájomné dvojhrob na 10 rokov (€)

  // Špecifické parametre pre PHSR / PRO, Sociálne služby, Majetok a GDPR
  phsrPeriod: string;             // programové obdobie PHSR (napr. "2026 – 2032")
  phsrDistrictAndRegion: string;  // okres a kraj (napr. "okrese Trnava, Trnavský samosprávny kraj")
  phsrPopulation: string;         // počet obyvateľov obce
  phsrAreaKm2: string;            // výmera katastra v km2
  phsrVision: string;             // strategická vízia obce
  phsrKeyProjects: string;        // kľúčové projektové zámery obce
  socialCareHourlyRate: string;   // hodinová sadzba opatrovateľskej služby (€ / hod.)
  propertyMayorLimit: string;     // limit starostu pri nakladaní s hnuteľným majetkom (€)
  dpoContact: string;             // kontakt na Zodpovednú osobu (DPO)
}

export interface DocumentTable {
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  heading: string;
  subheading?: string;
  paragraphs: string[];
  bullets?: string[];
  table?: DocumentTable;
}

export interface DocumentAppendix {
  label: string;       // napr. "PRÍLOHA Č. 1"
  title: string;       // napr. "KRYCÍ LIST VÝKONU ZÁKLADNEJ FINANČNEJ KONTROLY"
  sections: DocumentSection[];
}

export interface GeneratedMunicipalDocument {
  docType: MunicipalDocType;
  category: "smernica" | "vzn" | "plan";
  fileNameBase: string;
  headerOrgTitle: string;
  headerSubTitle: string;
  lawComplianceBadge: string;
  regulationKindLabel: string;
  mainTitle: string;
  preamble: string;
  sections: DocumentSection[];
  closingClauseLines: string[];
  signatureBlock: {
    placeAndDate: string;
    signerName: string;
    signerRole: string;
  };
  appendices: DocumentAppendix[];
}

export const DOCUMENT_CATALOG: {
  id: MunicipalDocType;
  category: "smernica" | "vzn" | "plan";
  label: string;
  shortLaw: string;
}[] = [
  // STRATEGICKÉ A POVINNÉ PLÁNY OBCE
  {
    id: "plan-phsr",
    category: "plan",
    label: "1. Program hospodárskeho rozvoja a sociálneho rozvoja (PHSR / PRO)",
    shortLaw: "§ 8 zákona č. 539/2008 Z. z. o podpore regionálneho rozvoja & Metodika MIRRI SR (SEA)",
  },
  {
    id: "plan-komunitny-socialny",
    category: "plan",
    label: "2. Komunitný plán sociálnych služieb obce (KPSS)",
    shortLaw: "§ 80 písm. a) a § 83 zákona č. 448/2008 Z. z. o sociálnych službách",
  },
  {
    id: "plan-povodnovy",
    category: "plan",
    label: "3. Povodňový plán záchranných prác obce",
    shortLaw: "§ 10 a § 24 zákona č. 7/2010 Z. z. o ochrane pred povodňami",
  },
  {
    id: "smernica-poziarny-poriadok",
    category: "vzn",
    label: "4. VZN – Požiarny poriadok obce (ochrana pred požiarmi)",
    shortLaw: "§ 15 ods. 1 písm. d) zákona č. 314/2001 Z. z. & § 36 vyhlášky č. 121/2002 Z. z.",
  },
  {
    id: "vyhlasenie-pristupnost",
    category: "smernica",
    label: "23. Vyhlásenie o prístupnosti webového sídla obce (MIRRI) + Metodika pre úrad",
    shortLaw: "§ 14 a Príloha č. 1 vyhlášky MIRRI SR č. 78/2020 Z. z. & zákon č. 95/2019 Z. z. o ITVS (WCAG 2.1 AA)",
  },
  // ZÁKLADNÉ VZN OBCE
  {
    id: "vzn-dane-poplatky",
    category: "vzn",
    label: "5. VZN o miestnych daniach a miestnom poplatku za komunálne odpady a DSO",
    shortLaw: "Zákon č. 582/2004 Z. z. o miestnych daniach a miestnom poplatku za KO a DSO",
  },
  {
    id: "vzn-odpady",
    category: "vzn",
    label: "6. VZN o nakladaní s komunálnymi odpadmi a DSO (vrátane textilu od 1. 1. 2025)",
    shortLaw: "§ 81 ods. 7 písm. c) a ods. 8 zákona č. 79/2015 Z. z. o odpadoch",
  },
  {
    id: "vzn-socialne-sluzby",
    category: "vzn",
    label: "7. VZN o poskytovaní sociálnych služieb a spôsobe určenia úhrad",
    shortLaw: "§ 72, § 73 a § 74 zákona č. 448/2008 Z. z. o sociálnych službách",
  },
  {
    id: "vzn-trhovy-poriadok",
    category: "vzn",
    label: "8. VZN o trhovom poriadku a podmienkach predaja na trhových miestach",
    shortLaw: "§ 5 a § 7 zákona č. 178/1998 Z. z.",
  },
  {
    id: "vzn-cistota-prevadzka",
    category: "vzn",
    label: "9. VZN o udržiavaní čistoty, ochrane verejnej zelene a pravidlách času predaja",
    shortLaw: "§ 4 ods. 3 písm. h) a ods. 5 písm. a) zákona č. 369/1990 Zb.",
  },
  {
    id: "vzn-byty",
    category: "vzn",
    label: "10. VZN o podmienkach prideľovania nájomných bytov (ŠFRB a obecné byty)",
    shortLaw: "Zákon č. 443/2010 Z. z. (§ 12 a § 22) & zákon č. 150/2013 Z. z. o ŠFRB",
  },
  {
    id: "vzn-pohrebisko",
    category: "vzn",
    label: "11. VZN – Prevádzkový poriadok pohrebiska (cintorína) a cenník hrobových miest",
    shortLaw: "§ 18 a § 19 zákona č. 131/2010 Z. z. o pohrebníctve",
  },
  // ZÁKLADNÉ NORMY ZASTUPITEĽSTVA
  {
    id: "predpis-zasady-majetok",
    category: "smernica",
    label: "12. Zásady hospodárenia a nakladania s majetkom obce",
    shortLaw: "§ 9 ods. 1, § 9a a § 9aa zákona č. 138/1991 Zb. o majetku obcí (novela 204/2023 Z. z.)",
  },
  {
    id: "predpis-statut-rokovaci",
    category: "smernica",
    label: "13. Štatút obce a Rokovací poriadok obecného zastupiteľstva",
    shortLaw: "§ 11 ods. 4 písm. k) a § 12 ods. 12 zákona č. 369/1990 Zb.",
  },
  // INTERNÉ SMERNICE ÚRADU, VO A ÚČTOVNÍCTVA
  {
    id: "smernica-vo",
    category: "smernica",
    label: "14. Smernica o zadávaní zákaziek malého rozsahu (< 50 000 € bez DPH) + Krycí list ZFK",
    shortLaw: "§ 1 ods. 14 zákona č. 343/2015 Z. z. (novela č. 179/2024 Z. z.) & vyhl. ÚVO č. 421/2025 Z. z.",
  },
  {
    id: "smernica-zfk",
    category: "smernica",
    label: "15. Smernica o vykonávaní základnej finančnej kontroly (ZFK) + Krycie listy",
    shortLaw: "§ 6, § 7 a § 8 zákona č. 357/2015 Z. z. o finančnej kontrole a audite",
  },
  {
    id: "smernica-uctovnictvo",
    category: "smernica",
    label: "16. Smernica o vedení účtovníctva a účtovnom rozvrhu obce",
    shortLaw: "Zákon č. 431/2002 Z. z. o účtovníctve & Opatrenie MF SR č. MF/16786/2007-31",
  },
  {
    id: "smernica-obeh",
    category: "smernica",
    label: "17. Smernica o obehu účtovných dokladov, evidencii majetku a finančnej kontrole",
    shortLaw: "Zákon č. 431/2002 Z. z. o účtovníctve & § 7 zákona č. 357/2015 Z. z.",
  },
  {
    id: "smernica-inventarizacia",
    category: "smernica",
    label: "18. Smernica o inventarizácii majetku a záväzkov + Odpisový plán",
    shortLaw: "§ 28, § 29 a § 30 zákona č. 431/2002 Z. z. o účtovníctve",
  },
  {
    id: "smernica-registratura",
    category: "smernica",
    label: "19. Registratúrny poriadok a rámcový registratúrny plán obce",
    shortLaw: "§ 16 ods. 2 písm. b) zákona č. 395/2002 Z. z. o archívoch a registratúrach",
  },
  {
    id: "smernica-personalistika",
    category: "smernica",
    label: "20. Organizačný poriadok, Pracovný poriadok a Zásady odmeňovania",
    shortLaw: "§ 84 ZP, zákon č. 553/2003 Z. z. a § 25 ods. 8 zákona č. 369/1990 Zb.",
  },
  {
    id: "smernica-whistleblowing",
    category: "smernica",
    label: "21. Smernica o vybavovaní sťažností a oznamovaní protispoločenskej činnosti (Whistleblowing)",
    shortLaw: "Zákon č. 9/2010 Z. z. o sťažnostiach & zákon č. 54/2019 Z. z. (novela č. 189/2023 Z. z.)",
  },
  {
    id: "smernica-gdpr",
    category: "smernica",
    label: "22. Bezpečnostná smernica ochrany osobných údajov (GDPR) a určenie DPO",
    shortLaw: "Nariadenie (EÚ) 2016/679 (GDPR od 25. 5. 2018) & zákon č. 18/2018 Z. z.",
  },
];

export const DEFAULT_GENERATOR_PARAMS: DocumentGeneratorParams = {
  docType: "smernica-vo",
  municipalityKind: "obec",
  municipalityName: "Obec Trstín",
  municipalityGenitive: "Obce Trstín",
  seatAddress: "Trstín č. 99, 919 05 Trstín",
  ico: "00313084",
  dic: "2021162541",
  websiteUrl: "www.trstin.sk",
  officialEmail: "obec@trstin.sk",
  mayorName: "Ing. Peter Novák",
  mayorRole: "starosta obce",
  controllerName: "Ing. Mária Horváthová, hlavná kontrolórka obce",
  accountantName: "Bc. Jana Kováčová, samostatná odborná referentka účtovníctva",

  docNumber: "1/2026",
  issuePlace: "V Trstíne",
  draftPostedDate: "15. 11. 2026",
  approvalDate: "03. 12. 2026",
  resolutionNumber: "48/2026",
  finalPostedDate: "04. 12. 2026",
  effectiveDate: "01. 01. 2027",
  repealedRegulation: "doterajší vnútorný predpis upravujúci predmetnú oblasť v platnom znení",

  voCashLimit: "300",
  voDirectOrderLimit: "5 000",
  voSimpleSurveyLimit: "20 000",

  zfkSmallMunicipalityMode: false,

  dhmMinThreshold: "300",
  invoiceApprovalDays: "5",
  bankIban: "SK00 0200 0000 0000 0000 0000",

  whistleblowingEmail: "kontrolor@trstin.sk",

  apartmentsAddress: "Bytový dom súp. č. 412, 919 05 Trstín",
  depositMonths: "6",
  depositBankIban: "SK00 0200 0000 0000 1111 2222",

  wasteCollectionCompany: "FCC Trnava, s.r.o.",
  mixedWasteInterval: "1× za 14 dní",
  collectionYardAddress: "Areál zberného dvora Trstín – Sobota 08:00 – 12:00 hod.",
  textileCollectionMethod: "označené zberné kontajnery na čistý textil rozmiestnené v obci a odber na zbernom dvore",

  koRatePerPersonDay: "0,0959",
  dsoRatePerKg: "0,05",
  dogTaxRate: "10,00",
  buildingLandTaxRate: "0,15",

  cemeteryOperator: "Obec Trstín prostredníctvom Obecného úradu",
  cemeteryDecompositionYears: "10",
  graveFeeSingle10Y: "35,00",
  graveFeeDouble10Y: "70,00",

  phsrPeriod: "2026 – 2032",
  phsrDistrictAndRegion: "okrese Trnava, Trnavský samosprávny kraj",
  phsrPopulation: "1 420",
  phsrAreaKm2: "26,1",
  phsrVision:
    "Moderná, zelená, bezpečná a finančne stabilná obec s kvalitnými službami pre mladé rodiny aj seniorov.",
  phsrKeyProjects:
    "Rekonštrukcia miestnych komunikácií a chodníkov, zateplenie kultúrneho domu a materskej školy, obecné nájomné byty ŠFRB, modernizácia LED verejného osvetlenia a rozšírenie zberného dvora.",
  socialCareHourlyRate: "2,50",
  propertyMayorLimit: "5 000",
  dpoContact: "dpo@trstin.sk (externá Zodpovedná osoba)",
};

function slugifySk(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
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

function buildVznCommonAppendices(
  p: DocumentGeneratorParams,
  vznShortSubject: string,
  specificImpactNote: string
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
            `Návrh Všeobecne záväzného nariadenia č. ${p.docNumber} (${vznShortSubject}) sa predkladá na rokovanie ${t.councilGen} v ${p.municipalityName} v súlade s § 6 ods. 1 a § 11 ods. 4 písm. g) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov.`,
            `Cieľom predkladaného VZN je zosúladenie miestnej normatívnej úpravy ${p.municipalityGenitive} s aktuálne platnou legislatívou Slovenskej republiky, aplikačnou praxou a metodickými usmerneniami prokuratúry SR tak, aby boli práva a povinnosti obyvateľov aj samosprávy upravené určito, zrozumiteľne a bez rozporu so zákonom.`,
          ],
        },
        {
          heading: "II. Doložka finančných, ekonomických a rozpočtových vplyvov",
          paragraphs: [
            specificImpactNote,
            `Prijatie predkladaného VZN je v súlade so schváleným programovým rozpočtom ${p.municipalityGenitive} a so zákonom č. 583/2004 Z. z. o rozpočtových pravidlách územnej samosprávy.`,
          ],
        },
        {
          heading: "III. Vyhodnotenie pripomienkového konania (§ 6 ods. 3 a 4 zákona č. 369/1990 Zb.)",
          paragraphs: [
            `Návrh VZN bol v zákonnej lehote najmenej 15 dní pred rokovaním ${t.councilGen} vyvesený na úradnej tabuli a zverejnený na webovom sídle ${p.websiteUrl} dňa ${p.draftPostedDate}. Fyzické osoby a právnické osoby mohli uplatniť pripomienky v písomnej forme, elektronicky na adresu ${p.officialEmail} alebo ústne do zápisnice na ${t.officeName} v lehote najneskôr 10 dní pred rokovaním ${t.councilShort}.`,
          ],
        },
      ],
    },
    {
      label: "PRÍLOHA B (NÁVRH NA UZNESENIE A HARMONOGRAM LEHÔT)",
      title: `NÁVRH UZNESENIA ${t.councilGen.toUpperCase()} A KONTROLNÝ LIST PROCESU PRIJATIA VZN`,
      sections: [
        {
          heading: `Návrh na uznesenie č. ${p.resolutionNumber}`,
          paragraphs: [
            `${t.councilName} ${p.municipalityGenitive} po prerokovaní návrhu a vyhodnotení pripomienkového konania podľa § 6 ods. 1 a § 12 ods. 7 zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov (trojpätinovou väčšinou prítomných poslancov):`,
            `A. SCHVAĽUJE Všeobecne záväzné nariadenie ${p.municipalityGenitive} č. ${p.docNumber} (${vznShortSubject}) s účinnosťou od ${p.effectiveDate}.`,
            `B. UKLADÁ ${t.officeName} zabezpečiť vyvesenie schváleného VZN č. ${p.docNumber} na úradnej tabuli a zverejnenie na webovom sídle ${p.websiteUrl} po dobu najmenej 15 dní v súlade s § 6 ods. 8 zákona č. 369/1990 Zb.`,
          ],
        },
        {
          heading: "Kontrolný harmonogram zákonných lehôt (prevencia protestu prokurátora)",
          paragraphs: [
            "Dodržanie zákonných lehôt pri prijímaní VZN podľa § 6 zákona č. 369/1990 Zb. o obecnom zriadení:",
          ],
          table: {
            headers: ["Procesný krok podľa § 6 zákona č. 369/1990 Zb.", "Zákonná požiadavka", "Údaj pre tento predpis"],
            rows: [
              ["1. Zverejnenie návrhu VZN na tabuli a webe (§ 6 ods. 3)", "Najmenej 15 dní pred rokovaním OZ", p.draftPostedDate],
              ["2. Lehota na uplatnenie pripomienok občanov (§ 6 ods. 4)", "Najneskôr 10 dní pred rokovaním OZ", "Do 10 dní pred schôdzou"],
              ["3. Vyhodnotenie pripomienok s príslušnou komisiou (§ 6 ods. 6)", "Najneskôr 3 dni pred rokovaním OZ", "Predložené poslancom"],
              ["4. Schválenie VZN zastupiteľstvom (§ 12 ods. 7)", "3/5 väčšina prítomných poslancov", `${p.approvalDate} (uzn. č. ${p.resolutionNumber})`],
              ["5. Vyhlásenie VZN vyvesením na 15 dní (§ 6 ods. 8)", "Podmienka platnosti VZN", p.finalPostedDate],
              ["6. Nadobudnutie účinnosti VZN (§ 6 ods. 8)", "Najskôr 15. dňom od vyvesenia", p.effectiveDate],
            ],
          },
        },
      ],
    },
  ];
}

function buildZfkCoverSheetSection(p: DocumentGeneratorParams): DocumentSection {
  return {
    heading: "Vzor: Krycí (kontrolný) list výkonu základnej finančnej kontroly (§ 7 ods. 3 zákona č. 357/2015 Z. z.)",
    paragraphs: [
      `Subjekt verejnej správy: ${p.municipalityName}, ${p.seatAddress}, IČO: ${p.ico}`,
      "Identifikácia finančnej operácie (faktúra / zmluva / objednávka / výdavkový doklad č.): .................................................",
      "Suma finančnej operácie v EUR: .............................. €   |   Rozpočtová klasifikácia (položka/program): ..............................",
      "Overenie súladu finančnej operácie podľa § 6 ods. 4 zákona č. 357/2015 Z. z. (rozpočet, osobitné predpisy, medzinárodné zmluvy, zmluvy uzatvorené obcou, hospodárnosť, efektívnosť, účinnosť a účelnosť):",
    ],
    table: {
      headers: [
        "Stupeň overenia (§ 7 ods. 1 a 3)",
        "Meno, priezvisko a funkcia",
        "Zákonné vyjadrenie (nehodiace prečiarknite)",
        "Dátum a podpis",
      ],
      rows: [
        [
          "1. Zamestnanec zodpovedný za rozpočet / účtovníctvo / VO / majetok",
          p.accountantName,
          "Finančnú operáciu JE / NIE JE možné vykonať.\nV operácii JE / NIE JE možné pokračovať.",
          "Dátum: ...............\nPodpis: ...............",
        ],
        [
          "2. Štatutárny orgán (resp. písomne poverený vedúci zamestnanec)",
          `${p.mayorName}, ${p.mayorRole}`,
          "Finančnú operáciu JE / NIE JE možné vykonať.\nV operácii JE / NIE JE možné pokračovať.",
          "Dátum: ...............\nPodpis: ...............",
        ],
      ],
    },
  };
}

export function generateMunicipalDocument(
  params: DocumentGeneratorParams
): GeneratedMunicipalDocument {
  const p = { ...DEFAULT_GENERATOR_PARAMS, ...params };
  const extended = generateExtendedMunicipalDocument(p);
  if (extended) return extended;

  const t = getTerms(p);

  const headerOrgTitle = p.municipalityName.toUpperCase();
  const headerSubTitle = `${t.officeName}, ${p.seatAddress} • IČO: ${p.ico}${
    p.dic ? ` • DIČ: ${p.dic}` : ""
  } • Web: ${p.websiteUrl}`;

  // =========================================================================
  // 1. SMERNICA O VEREJNOM OBSTARÁVANÍ (< 50 000 € BEZ DPH)
  // =========================================================================
  if (p.docType === "smernica-vo") {
    return {
      docType: p.docType,
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-VO-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: zákon č. 343/2015 Z. z. (novela č. 179/2024 Z. z. – § 1 ods. 14), vyhláška ÚVO č. 421/2025 Z. z., § 7 zákona č. 357/2015 Z. z. a § 5a–5b zákona č. 211/2000 Z. z.",
      regulationKindLabel: `INTERNÁ SMERNICA Č. ${p.docNumber}`,
      mainTitle: `O ZADÁVANÍ ZÁKAZIEK MALÉHO ROZSAHU A PRAVIDLÁCH HOSPODÁRNEHO NAKUPOVANIA DO 50 000 EUR BEZ DPH V PODMIENKACH ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 13 ods. 4 zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov, § 1 ods. 14 zákona č. 343/2015 Z. z. o verejnom obstarávaní a o zmene a doplnení niektorých zákonov v znení zákona č. 179/2024 Z. z. (ďalej len „ZVO“), § 19 ods. 3 zákona č. 523/2004 Z. z. o rozpočtových pravidlách verejnej správy a § 6 a § 7 zákona č. 357/2015 Z. z. o finančnej kontrole a audite vydáva túto internú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Úvodné ustanovenia a predmet úpravy",
          paragraphs: [
            `1. Táto interná smernica upravuje jednotný, transparentný a hospodárny postup verejného obstarávateľa – ${p.municipalityName}, so sídlom ${p.seatAddress}, IČO: ${p.ico} (ďalej len „verejný obstarávateľ“ alebo „${t.orgNoun}“) pri príprave, zadávaní, schvaľovaní, evidencii a zverejňovaní zákaziek na dodanie tovaru, uskutočnenie stavebných prác a poskytnutie služieb malého rozsahu podľa § 1 ods. 14 ZVO, ktorých predpokladaná hodnota zákazky (ďalej len „PHZ“) je nižšia ako 50 000 EUR bez DPH v priebehu kalendárneho roka alebo počas platnosti zmluvy, ak sa zmluva uzatvára na dlhšie obdobie ako jeden kalendárny rok.`,
            `2. Nadobudnutím účinnosti novely ZVO č. 179/2024 Z. z. (od 1. 8. 2024) bola kategória „zákaziek s nízkou hodnotou“ zrušená. Zákazky s predpokladanou hodnotou rovnou alebo vyššou ako 50 000 EUR bez DPH až do finančných limitov podľa vyhlášky ÚVO č. 421/2025 Z. z. (216 000 EUR bez DPH pre tovary a služby; 5 404 000 EUR bez DPH pre stavebné práce) sú podlimitnými zákazkami podľa § 5 ods. 3 ZVO a zadávajú sa výlučne v režime ZVO prostredníctvom odborne spôsobilej osoby.`,
            `3. Táto smernica je záväzná pre štatutárny orgán a všetkých zamestnancov ${p.municipalityGenitive} podieľajúcich sa na príprave nákupov, vystavovaní objednávok, uzatváraní zmlúv a výkone základnej finančnej kontroly.`,
          ],
        },
        {
          heading: "Článok 2 – Základné zásady a zákaz delenia zákaziek",
          paragraphs: [
            `1. Pri zadávaní zákaziek malého rozsahu je ${t.orgNoun} povinná dodržiavať princíp rovnakého zaobchádzania, nediskriminácie, transparentnosti, proporcionality a predovšetkým princíp hospodárnosti, efektívnosti, účinnosti a účelnosti pri nakladaní s verejnými prostriedkami (§ 19 ods. 3 zákona č. 523/2004 Z. z.).`,
            `2. Predpokladaná hodnota zákazky (PHZ) sa určuje ako cena bez dane z pridanej hodnoty (bez DPH) na základe aktuálnych údajov o cenách na trhu pred začatím obstarávania.`,
            `3. V súlade s § 6 ods. 16 písm. a) ZVO je prísne zakázané rozdeliť predmet zákazky v priebehu kalendárneho roka s cieľom znížiť predpokladanú hodnotu zákazky pod finančný limit 50 000 EUR bez DPH alebo pod interné finančné pásma stanovené v Článku 3 tejto smernice.`,
          ],
        },
        {
          heading: "Článok 3 – Finančné pásma a postupy pri zákazkách malého rozsahu",
          paragraphs: [
            `Pre zabezpečenie pružného chodu ${t.officeGen} a súčasne preukázateľnej hospodárnosti sa zákazky malého rozsahu (PHZ nižšia ako 50 000 EUR bez DPH) rozdeľujú do štyroch finančných pásiem:`,
          ],
          table: {
            headers: [
              "Pásmo",
              "Predpokladaná hodnota (bez DPH)",
              "Povinný postup obstarávania",
              "Forma zmluvného vzťahu a dokladovania",
            ],
            rows: [
              [
                "Pásmo I.\nDrobný nákup",
                `do ${p.voCashLimit} EUR vrátane`,
                "Priamy nákup v hotovosti alebo platobnou kartou u jedného dodávateľa po predchádzajúcom súhlase štatutára a overení rozpočtového krytia.",
                "Pokladničný doklad (eKasa) + výdavkový pokladničný doklad + ZFK (§ 7 zákona č. 357/2015 Z. z.).",
              ],
              [
                "Pásmo II.\nPriama objednávka",
                `nad ${p.voCashLimit} EUR do ${p.voDirectOrderLimit} EUR vrátane`,
                "Priame zadanie vybranému dodávateľovi na základe overenia bežnej trhovej ceny (cenník, e-shop, predchádzajúce plnenie).",
                `Písomná objednávka (alebo zmluva) schválená štatutárom po vykonaní ZFK + zverejnenie na ${p.websiteUrl}.`,
              ],
              [
                "Pásmo III.\nZjednodušený prieskum",
                `nad ${p.voDirectOrderLimit} EUR do ${p.voSimpleSurveyLimit} EUR vrátane`,
                "Prieskum trhu oslovením minimálne 3 hospodárskych subjektov (e-mailom, z cenníkov/e-shopov alebo zverejnením výzvy na webe).",
                "Záznam z prieskumu trhu (Príloha č. 1) + písomná objednávka alebo zmluva + ZFK.",
              ],
              [
                "Pásmo IV.\nRozšírený prieskum",
                `nad ${p.voSimpleSurveyLimit} EUR do 49 999,99 EUR`,
                `Písomná výzva na predloženie ponuky zaslaná min. 3 dodávateľom a/alebo zverejnená na ${p.websiteUrl} s lehotou na predloženie ponúk min. 5 pracovných dní.`,
                "Písomná zmluva (povinné zverejnenie v CRZ!) + Zápisnica z vyhodnotenia ponúk + ZFK.",
              ],
            ],
          },
        },
        {
          heading: "Článok 4 – Výnimky z povinnosti vykonávať prieskum trhu",
          paragraphs: [
            `Prieskum trhu u troch dodávateľov v Pásme III. a IV. sa nevyžaduje v odôvodnených prípadoch, ak o tom vyhotoví poverený zamestnanec písomný záznam schválený štatutárom, najmä ak ide o:`,
          ],
          bullets: [
            "mimoriadnu udalosť, haváriu, povodňovú situáciu alebo bezprostredné ohrozenie života, zdravia a majetku obce,",
            "plnenie, ktoré môže z technických, autorskoprávnych alebo výhradných dôvodov dodať len jediný subjekt (napr. upgrade existujúceho informačného systému obce, dodávka energií a regulovaných sieťových služieb),",
            "nákup právnych služieb, zastupovania v súdnom konaní, notárskych a znaleckých úkonov.",
          ],
        },
        {
          heading: "Článok 5 – Základná finančná kontrola a konflikt záujmov",
          paragraphs: [
            `1. Pred vystavením každej objednávky, pred uzatvorením zmluvy a pred úhradou každej faktúry musí byť vykonaná základná finančná kontrola podľa § 7 zákona č. 357/2015 Z. z. minimálne dvoma osobami (${p.accountantName} a ${p.mayorName}, ${t.mayorTitle}) na krycom liste podľa Prílohy č. 2 tejto smernice.`,
            `2. Štatutárny orgán a zamestnanci podieľajúci sa na príprave zákazky nesmú byť v konflikte záujmov vo vzťahu k osloveným uchádzačom (§ 23 ZVO primerane). Pri zistení konfliktu záujmov zamestnanec bezodkladne písomne informuje ${t.mayorTitle}.`,
          ],
        },
        {
          heading: "Článok 6 – Povinné zverejňovanie zmlúv v CRZ, objednávok a faktúr na webe a archivácia",
          paragraphs: [
            `1. Písomné zmluvy, ktoré sú povinne zverejňovanými zmluvami podľa § 5a zákona č. 211/2000 Z. z. o slobodnom prístupe k informáciám v znení neskorších predpisov, je ${t.orgNoun} povinná zverejniť bezodkladne v Centrálnom registri zmlúv (www.crz.gov.sk). Povinne zverejňovaná zmluva nadobúda účinnosť dňom nasledujúcim po dni jej zverejnenia v CRZ (§ 47a ods. 1 Občianskeho zákonníka), ak si strany nedohodnú neskorší dátum účinnosti.`,
            `2. Údaje o vyhotovených objednávkach tovarov, služieb a prác zverejňuje ${t.officeName} na webovom sídle ${p.websiteUrl} do 10 pracovných dní odo dňa ich vyhotovenia a údaje o faktúrach do 30 dní odo dňa zaplatenia faktúry, najneskôr však do 90 dní odo dňa jej doručenia (§ 5b zákona č. 211/2000 Z. z.), pri dôslednej anonymizácii chránených osobných údajov fyzických osôb podľa Nariadenia GDPR.`,
            `3. Kompletná dokumentácia k zákazkám malého rozsahu (určenie PHZ, výzvy, doručené ponuky, záznam z prieskumu trhu, zmluva/objednávka, krycí list ZFK) sa uchováva po dobu 10 rokov od ukončenia zmluvného vzťahu alebo úhrady.`,
          ],
        },
        {
          heading: "Článok 7 – Zrušovacie a záverečné ustanovenia",
          paragraphs: [
            `1. Dňom nadobudnutia účinnosti tejto smernice sa ruší ${p.repealedRegulation}.`,
            `2. Neoddeliteľnou súčasťou tejto smernice je Príloha č. 1 (Záznam z prieskumu trhu a určenia PHZ) a Príloha č. 2 (Krycí list základnej finančnej kontroly).`,
            `3. Táto interná smernica nadobúda platnosť dňom jej podpisu (${p.approvalDate}) a účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Schválil a vydal dňa: ${p.approvalDate}`,
        `Nadobudnutie účinnosti: ${p.effectiveDate}`,
        `Kontrolu dodržiavania vykonáva: ${p.controllerName}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA Č. 1 K SMERNICI Č. " + p.docNumber,
          title: "ZÁZNAM Z PRIESKUMU TRHU A URČENIA PREDPOKLADANEJ HODNOTY ZÁKAZKY (PHZ)",
          sections: [
            {
              heading: "Identifikácia zákazky malého rozsahu (§ 1 ods. 14 ZVO)",
              paragraphs: [
                `Verejný obstarávateľ: ${p.municipalityName}, ${p.seatAddress}, IČO: ${p.ico}`,
                "Názov a stručný opis predmetu zákazky: ...........................................................................................",
                "Druh zákazky:  [ ] Tovar    [ ] Služba    [ ] Stavebné práce     |     Kritérium vyhodnotenia: Najnižšia cena",
                "Určená predpokladaná hodnota zákazky (PHZ bez DPH): ................................. EUR",
              ],
              table: {
                headers: [
                  "Por. č.",
                  "Obchodné meno a sídlo osloveného dodávateľa + IČO",
                  "Spôsob oslovenia / zdroj ceny",
                  "Ponúknutá cena v EUR bez DPH",
                  "Ponúknutá cena v EUR s DPH",
                ],
                rows: [
                  ["1.", ".......................................................", "e-mail / výzva / cenník", "................. €", "................. €"],
                  ["2.", ".......................................................", "e-mail / výzva / cenník", "................. €", "................. €"],
                  ["3.", ".......................................................", "e-mail / výzva / cenník", "................. €", "................. €"],
                ],
              },
            },
            {
              heading: "Vyhodnotenie prieskumu a vyhlásenie o neprítomnosti konfliktu záujmov",
              paragraphs: [
                "Úspešný dodávateľ (poradie č. 1): .........................................................................................................",
                "Odôvodnenie výberu: Ponuka spĺňa všetky požiadavky na predmet zákazky a predstavuje najhospodárnejšie riešenie.",
                `Vyhlasujem, že vo vzťahu k osloveným dodávateľom a úspešnému uchádzačovi nie som v konflikte záujmov.`,
                `Prieskum trhu vykonal: ........................................   Dátum: ...................   Schválil: ${p.mayorName} (${t.mayorTitle})`,
              ],
            },
          ],
        },
        {
          label: "PRÍLOHA Č. 2 K SMERNICI Č. " + p.docNumber,
          title: "KRYCÍ LIST VÝKONU ZÁKLADNEJ FINANČNEJ KONTROLY",
          sections: [buildZfkCoverSheetSection(p)],
        },
      ],
    };
  }

  // =========================================================================
  // 2. SMERNICA O VYKONÁVANÍ ZÁKLADNEJ FINANČNEJ KONTROLY (ZFK)
  // =========================================================================
  if (p.docType === "smernica-zfk") {
    return {
      docType: p.docType,
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-ZFK-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: § 6, § 7 a § 8 zákona č. 357/2015 Z. z. o finančnej kontrole a audite & Metodické usmernenie MF SR",
      regulationKindLabel: `INTERNÁ SMERNICA Č. ${p.docNumber}`,
      mainTitle: `O VYKONÁVANÍ ZÁKLADNEJ FINANČNEJ KONTROLY A ADMINISTRATÍVNEJ FINANČNEJ KONTROLY V PODMIENKACH ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 5 ods. 1 a 2, § 6, § 7 a § 8 zákona č. 357/2015 Z. z. o finančnej kontrole a audite a o zmene a doplnení niektorých zákonov v znení neskorších predpisov (ďalej len „zákon o finančnej kontrole“) a § 13 ods. 4 zákona SNR č. 369/1990 Zb. o obecnom zriadení vydáva túto internú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Účel a rozsah pôsobnosti smernice",
          paragraphs: [
            `1. Táto smernica upravuje postup, zodpovedné osoby, náležitosti a spôsob dokumentovania základnej finančnej kontroly (ďalej len „ZFK“) a administratívnej finančnej kontroly v podmienkach orgánu verejnej správy – ${p.municipalityName}, IČO: ${p.ico}.`,
            `2. Finančnou operáciou alebo jej časťou je podľa § 2 písm. g) zákona o finančnej kontrole príjem, poskytnutie alebo použitie verejných prostriedkov, právny úkon alebo iný úkon majetkovej povahy (najmä schválenie objednávky, uzatvorenie zmluvy, prijatie dotácie, vyrubenie dane/poplatku, úhrada faktúry, výplata miezd a pokladničné operácie).`,
          ],
        },
        {
          heading: "Článok 2 – Predmet overovania pri základnej finančnej kontrole (§ 6 ods. 4)",
          paragraphs: [
            "Základnou finančnou kontrolou sa pri každej finančnej operácii alebo jej časti overuje vždy jej objektívny súlad so skutočnosťami podľa § 6 ods. 4 zákona o finančnej kontrole, a to so:",
          ],
          bullets: [
            `schváleným rozpočtom ${p.municipalityGenitive} na príslušný rozpočtový rok a nasledujúce dva roky (ak ide o viacročný záväzok),`,
            "osobitnými predpismi a medzinárodnými zmluvami, ktorými je Slovenská republika viazaná,",
            `uzatvorenými zmluvami, kolektívnou zmluvou a vnútornými predpismi ${p.municipalityGenitive},`,
            "rozhodnutiami vydanými na základe osobitných predpisov,",
            "princípmi hospodárnosti, efektívnosti, účinnosti a účelnosti pri hospodárení s verejnými prostriedkami.",
          ],
        },
        {
          heading: "Článok 3 – Osoby vykonávajúce základnú finančnú kontrolu (§ 7 ods. 1 a 2)",
          paragraphs: [
            p.zfkSmallMunicipalityMode
              ? `1. Vzhľadom na personálne obsadenie ${t.officeGen} s nízkym počtom zamestnancov sa pri výkone ZFK uplatňuje osobitný režim podľa § 7 ods. 2 zákona o finančnej kontrole: základnú finančnú kontrolu vykonáva štatutárny orgán (${p.mayorName}, ${t.mayorTitle}) a najmenej jedna ďalšia fyzická osoba (${p.accountantName}, prípadne uznesením ${t.councilShort} určený poslanec alebo iná osoba).`
              : `1. Základnú finančnú kontrolu vykonáva vždy dvojica zodpovedných osôb (princíp štyroch očí) podľa § 7 ods. 1 zákona o finančnej kontrole:\na) na prvom stupni zamestnanec zodpovedný za rozpočet, účtovníctvo, verejné obstarávanie alebo správu majetku (${p.accountantName}),\nb) na druhom stupni štatutárny orgán (${p.mayorName}, ${t.mayorTitle}) alebo ním písomne určený vedúci zamestnanec.`,
            "2. Hlavný kontrolór nesmie vykonávať základnú finančnú kontrolu finančných operácií obce, nakoľko je nezávislým kontrolným orgánom obce podľa § 18a a § 18f zákona č. 369/1990 Zb.",
          ],
        },
        {
          heading: "Článok 4 – Povinné náležitosti záznamu o vykonaní ZFK (§ 7 ods. 3)",
          paragraphs: [
            "1. Vykonanie ZFK potvrdzujú zodpovedné osoby priamo na doklade súvisiacom s finančnou operáciou (odtlačkom pečiatky ZFK) alebo na priloženom Krycom liste ZFK (Príloha č. 1) uvedením všetkých štyroch zákonných náležitostí:",
          ],
          bullets: [
            "meno, priezvisko a funkcia zamestnanca / štatutárneho orgánu, ktorý ZFK vykonal,",
            "dátum vykonania základnej finančnej kontroly (musí predchádzať úhrade/plneniu alebo súhlasiť s dňom rozhodnutia),",
            "vlastnoručný podpis (alebo kvalifikovaný elektronický podpis v elektronickom registratúrnom systéme),",
            "jednoznačné vyjadrenie: „Finančnú operáciu je / nie je možné vykonať“, „V finančnej operácii je / nie je možné pokračovať“ alebo „Poskytnuté plnenie je / nie je možné vymáhať“ (ak už bolo plnenie poskytnuté).",
          ],
        },
        {
          heading: "Článok 5 – Súhrnný krycí list a administratívna finančná kontrola (§ 8)",
          paragraphs: [
            "1. Pri hromadných rovnakých finančných operáciách (najmä výplatné listiny miezd, odvody do poisťovní, hromadné výmery miestnych daní a poplatkov, pokladničné knihy drobných príjmov) možno ZFK vykonať na jednom súhrnnom krycom liste, ku ktorému je pevne pripojený menný/položkový zoznam operácií s celkovou sumou.",
            `2. Ak ${t.orgNoun} poskytuje dotáciu zo svojho rozpočtu právnickej osobe alebo fyzickej osobe – podnikateľovi podľa VZN o dotáciách, pri zúčtovaní poskytnutej dotácie je povinná vykonať administratívnu finančnú kontrolu podľa § 8 zákona o finančnej kontrole a vyhotoviť návrh správy / správu z kontroly.`,
          ],
        },
        {
          heading: "Článok 6 – Záverečné ustanovenia",
          paragraphs: [
            `1. Touto smernicou sa ruší ${p.repealedRegulation}.`,
            `2. Smernica nadobúda platnosť dňom ${p.approvalDate} a účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Vydal a schválil: ${p.mayorName}, ${t.mayorTitle}`,
        `Dátum vydania: ${p.approvalDate} • Účinnosť od: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA Č. 1 K SMERNICI Č. " + p.docNumber,
          title: "KRYCÍ LIST VÝKONU ZÁKLADNEJ FINANČNEJ KONTROLY",
          sections: [buildZfkCoverSheetSection(p)],
        },
        {
          label: "PRÍLOHA Č. 2 K SMERNICI Č. " + p.docNumber,
          title: "PÍSOMNÉ POVERENIE ZAMESTNANCA VÝKONOM ZÁKLADNEJ FINANČNEJ KONTROLY",
          sections: [
            {
              heading: "Poverenie podľa § 7 ods. 1 zákona č. 357/2015 Z. z.",
              paragraphs: [
                `Ako štatutárny orgán subjektu verejnej správy ${p.municipalityName}, IČO: ${p.ico}, týmto písomne poverujem zamestnanca:`,
                `Meno, priezvisko a zaradenie: ${p.accountantName}`,
                `výkonom základnej finančnej kontroly na 1. stupni pri všetkých príjmových, výdavkových a zmluvných finančných operáciách ${p.municipalityGenitive} v rozsahu overenia rozpočtového krytia, účtovnej správnosti a vecnej príslušnosti s účinnosťou od ${p.effectiveDate}.`,
                `${p.issuePlace}, dňa ${p.approvalDate}`,
                `Podpis štatutárneho orgánu: ..................................................   Podpis povereného zamestnanca (prevzal): ..................................................`,
              ],
            },
          ],
        },
      ],
    };
  }

  // =========================================================================
  // 3. SMERNICA O OBEHU ÚČTOVNÝCH DOKLADOV A INVENTARIZÁCII
  // =========================================================================
  if (p.docType === "smernica-obeh") {
    return {
      docType: p.docType,
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-Obeh-Dokladov-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: zákon č. 431/2002 Z. z. o účtovníctve, Opatrenie MF SR č. MF/16786/2007-31, zákon č. 595/2003 Z. z. (limity 1 700 € / 2 400 €) a zákon č. 357/2015 Z. z.",
      regulationKindLabel: `INTERNÝ ÚČTOVNÝ PREDPIS Č. ${p.docNumber}`,
      mainTitle: `SMERNICA O OBEHU ÚČTOVNÝCH DOKLADOV, VEDENÍ ÚČTOVNÍCTVA, OCEŇOVANÍ MAJETKU A INVENTARIZÁCII V PODMIENKACH ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, podľa zákona č. 431/2002 Z. z. o účtovníctve v znení neskorších predpisov, Opatrenia MF SR č. MF/16786/2007-31, ktorým sa ustanovujú podrobnosti o postupoch účtovania a rámcovej účtovej osnove pre rozpočtové organizácie, príspevkové organizácie, štátne fondy, obce a vyššie územné celky v znení neskorších predpisov a zákona č. 583/2004 Z. z. o rozpočtových pravidlách územnej samosprávy vydáva túto internú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Systém vedenia účtovníctva a účtovné obdobie",
          paragraphs: [
            `1. Účtovná jednotka ${p.municipalityName}, sídlo ${p.seatAddress}, IČO: ${p.ico}, vedie podvojné účtovníctvo v peňažných jednotkách meny euro (EUR) za účtovné obdobie kalendárneho roka (od 1. 1. do 31. 12.) s priebežným uplatňovaním rozpočtovej klasifikácie MF SR.`,
            `2. Hlavný bankový účet ${p.municipalityGenitive} je vedený s číslom IBAN: ${p.bankIban}. Finančné prostriedky účelových fondov (najmä rezervný fond, sociálny fond a osobitný účet finančnej zábezpeky nájomných bytov) sa sledujú oddelene.`,
          ],
        },
        {
          heading: "Článok 2 – Náležitosti účtovných dokladov (§ 10 zákona č. 431/2002 Z. z.)",
          paragraphs: [
            "Účtovné zápisy sa vykonávajú výlučne na základe preukázateľných účtovných dokladov, ktoré musia obsahovať slovné a číselné označenie dokladu, obsah účtovného prípadu a označenie jeho účastníkov, peňažnú sumu, dátum vyhotovenia dokladu, dátum uskutočnenia účtovného prípadu, podpisový záznam osoby zodpovednej za účtovný prípad, osoby zodpovednej za zaúčtovanie a záznam o vykonaní ZFK (§ 7 zákona č. 357/2015 Z. z.).",
          ],
        },
        {
          heading: "Článok 3 – Obeh dodávateľských faktúr, objednávok a zmlúv",
          paragraphs: [
            `1. Každá doručená dodávateľská faktúra (listinne alebo elektronicky na ${p.officialEmail}) sa v deň doručenia zaeviduje v podateľni do knihy došlých faktúr s podacou pečiatkou a pridelí sa jej interné evidenčné číslo.`,
            `2. Do ${p.invoiceApprovalDays} pracovných dní od doručenia sa k faktúre pripojí príslušná objednávka/zmluva a preberací protokol/dodací list, vykoná sa vecná a formálna kontrola, pridelí sa rozpočtová klasifikácia a vykoná sa základná finančná kontrola dvojicou oprávnených osôb (${p.accountantName} a ${p.mayorName}).`,
            `3. Bezodkladne po zaevidovaní a v zákonných lehotách podľa § 5b zákona č. 211/2000 Z. z. zabezpečí poverený zamestnanec zverejnenie údajov o faktúre a objednávke na webovom sídle ${p.websiteUrl}.`,
          ],
        },
        {
          heading: "Článok 4 – Klasifikácia a hranice ocenenia dlhodobého a drobného majetku",
          paragraphs: [
            `V súlade s § 22 zákona č. 595/2003 Z. z. o dani z príjmov a postupmi účtovania pre obce sa stanovujú nasledovné hodnotové hranice majetku:`,
          ],
          table: {
            headers: ["Kategória majetku", "Vstupná cena", "Spôsob účtovania a evidencie v obci"],
            rows: [
              [
                "Dlhodobý hmotný majetok (DHM)",
                "nad 1 700,00 EUR a doba použiteľnosti > 1 rok",
                "Účtová skupina 02 – odpisovaný DHM podľa schváleného odpisového plánu obce.",
              ],
              [
                "Dlhodobý nehmotný majetok (DNM)",
                "nad 2 400,00 EUR a doba použiteľnosti > 1 rok",
                "Účtová skupina 01 – odpisovaný nehmotný majetok (softvér, licencie).",
              ],
              [
                "Drobný dlhodobý hmotný majetok",
                `od ${p.dhmMinThreshold} EUR do 1 700,00 EUR vrátane`,
                "Účtuje sa do nákladov pri zaradení do užívania a vedie sa na podsúvahových účtoch / v operatívnej inventárnej evidencii.",
              ],
              [
                "Drobný spotrebný materiál",
                `do ${p.dhmMinThreshold} EUR`,
                "Priama spotreba do nákladov (účtová skupina 501); vybrané náradie sa eviduje na osobných kartách zamestnancov.",
              ],
            ],
          },
        },
        {
          heading: "Článok 5 – Pokladničná agenda a cestovné náhrady",
          paragraphs: [
            "1. Pokladničné operácie sa účtujú v deň ich uskutočnenia v pokladničnej knihe na základe príjmových a výdavkových pokladničných dokladov. Inventarizácia pokladničnej hotovosti sa vykonáva najmenej raz ročne ku dňu účtovnej závierky.",
            "2. Tuzemské a zahraničné pracovné cesty zamestnancov a starostu sa vysielajú na písomnom cestovnom príkaze pred nástupom na cestu a vyúčtujú sa do 10 pracovných dní od ukončenia pracovnej cesty podľa zákona č. 283/2002 Z. z. o cestovných náhradách.",
          ],
        },
        {
          heading: "Článok 6 – Inventarizácia majetku, záväzkov a rozdielu majetku a záväzkov (§ 29–30)",
          paragraphs: [
            `1. Riadna inventarizácia všetkého majetku, záväzkov a vlastného imania sa vykonáva ku dňu riadnej účtovnej závierky (31. 12.) na základe príkazu ${t.mayorTitle}, ktorým sa menuje Ústredná inventarizačná komisia a dielčie inventarizačné komisie.`,
            "2. Fyzická inventúra hmotného majetku sa môže vykonať v priebehu posledných troch mesiacov účtovného obdobia, pričom sa preukáže stav majetku ku dňu účtovnej závierky prírastkami a úbytkami. Pri peňažných prostriedkoch v hotovosti a ceninách sa vykonáva fyzická inventúra ku dňu, ku ktorému sa zostavuje účtovná závierka; pri bankových účtoch, pohľadávkach a záväzkoch dokladová inventúra.",
            "3. Výsledkom je Inventúrny súpis a záverečná Inventarizačná správa, pričom zistené inventarizačné rozdiely (manko, schodok alebo prebytok) sa zaúčtujú do účtovného obdobia, za ktoré sa inventarizáciou overuje stav majetku a záväzkov.",
          ],
        },
        {
          heading: "Článok 7 – Archivácia účtovných záznamov a záverečné ustanovenia",
          paragraphs: [
            "1. Účtovná závierka a výročná správa sa uchovávajú po dobu 10 rokov nasledujúcich po roku, ktorého sa týkajú; účtovné doklady, účtovné knihy, odpisový plán a inventúrne súpisy po dobu 10 rokov (§ 35 ods. 3 zákona č. 431/2002 Z. z.).",
            `2. Touto smernicou sa ruší ${p.repealedRegulation}. Smernica nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Zodpovedný za vedenie účtovníctva: ${p.accountantName}`,
        `Vydal dňa ${p.approvalDate} s účinnosťou od ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA Č. 1 K SMERNICI Č. " + p.docNumber,
          title: "PODPISOVÉ VZORY A VYMEDZENIE OPRÁVNENÍ V OBEHU DOKLADOV",
          sections: [
            {
              heading: "Prehľad oprávnených osôb a podpisových vzorov",
              paragraphs: [
                `Účtovná jednotka: ${p.municipalityName}, IČO: ${p.ico}`,
              ],
              table: {
                headers: ["Meno, priezvisko a funkcia", "Rozsah oprávnenia v obehu dokladov", "Podpisový vzor"],
                rows: [
                  [
                    `${p.mayorName} – ${t.mayorTitle}`,
                    "Schvaľovanie objednávok, zmlúv, platobných príkazov a ZFK (2. stupeň)",
                    ".......................................",
                  ],
                  [
                    p.accountantName,
                    " Zaúčtovanie dokladov, rozpočtová klasifikácia, ZFK (1. stupeň)",
                    ".......................................",
                  ],
                ],
              },
            },
          ],
        },
        {
          label: "PRÍLOHA Č. 2 K SMERNICI Č. " + p.docNumber,
          title: "KRYCÍ LIST ÚČTOVNÉHO DOKLADU A ZÁKLADNEJ FINANČNEJ KONTROLY",
          sections: [buildZfkCoverSheetSection(p)],
        },
      ],
    };
  }

  // =========================================================================
  // 4. SMERNICA O OZNAMOVANÍ PROTISPOLOČENSKEJ ČINNOSTI (WHISTLEBLOWING)
  // =========================================================================
  if (p.docType === "smernica-whistleblowing") {
    return {
      docType: p.docType,
      category: "smernica",
      fileNameBase: slugifySk(`${p.municipalityName}-Smernica-Whistleblowing-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: zákon č. 54/2019 Z. z. o ochrane oznamovateľov protispoločenskej činnosti v znení novely č. 189/2023 Z. z.",
      regulationKindLabel: `INTERNÁ SMERNICA Č. ${p.docNumber}`,
      mainTitle: `O VNÚTORNOM SYSTÉME PREVEROVANIA OZNÁMENÍ PROTISPOLOČENSKEJ ČINNOSTI A OCHRANE OZNAMOVATEĽOV V PODMIENKACH ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${p.mayorName}, ${t.mayorTitle} ${p.municipalityGenitive}, v súlade s § 10 ods. 8 a 9 zákona č. 54/2019 Z. z. o ochrane oznamovateľov protispoločenskej činnosti a o zmene a doplnení niektorých zákonov v znení zákona č. 189/2023 Z. z. vydáva túto internú smernicu:`,
      sections: [
        {
          heading: "Článok 1 – Predmet úpravy a určenie zodpovednej osoby (§ 10 ods. 1 a 2)",
          paragraphs: [
            `1. Táto smernica upravuje podrobnosti o podávaní, prijímaní, evidovaní a preverovaní oznámení o kriminalite alebo inej protispoločenskej činnosti, zachovávaní mlčanlivosti o totožnosti oznamovateľa a ochrane oznamovateľov pred odvetnými opatreniami v podmienkach orgánu verejnej moci – ${p.municipalityName}, IČO: ${p.ico}.`,
            `2. Zodpovednou osobou, ktorá plní úlohy zamestnávateľa podľa § 10 ods. 1 zákona č. 54/2019 Z. z. v podmienkach ${p.municipalityGenitive}, je hlavný kontrolór: ${p.controllerName} (ďalej len „zodpovedná osoba“).`,
          ],
        },
        {
          heading: "Článok 2 – Spôsoby podávania oznámení (§ 10 ods. 5)",
          paragraphs: [
            `Označenie zodpovednej osoby a spôsoby podávania oznámení sú trvalo a prístupne zverejnené na webovom sídle ${p.websiteUrl}. Oznámenie možno podať:`,
          ],
          bullets: [
            `elektronicky na nepretržite dostupnú (24/7) e-mailovú adresu zodpovednej osoby: ${p.whistleblowingEmail}, do ktorej má prístup výlučne zodpovedná osoba,`,
            `písomne v uzatvorenej obálke doručenej poštou alebo do schránky na adresu ${t.officeName}, ${p.seatAddress} s viditeľným označením na obálke: „NEOTVÁRAŤ – DO RÚK HLAVNÉHO KONTROLÓRA (OZNÁMENIE PODĽA ZÁKONA Č. 54/2019 Z. Z.)“ – zamestnanci podateľne nie sú oprávnení takúto zásielku otvárať,`,
            "ústne do zápisnice priamo u zodpovednej osoby po dohode termínu osobného stretnutia.",
          ],
        },
        {
          heading: "Článok 3 – Lehoty na potvrdenie prijatia a preverenie oznámenia (§ 10 ods. 6)",
          paragraphs: [
            "1. Zodpovedná osoba je povinná potvrdiť prijatie oznámenia oznamovateľovi písomne alebo elektronicky najneskôr do 7 dní odo dňa jeho prijatia.",
            "2. Zodpovedná osoba je povinná preveriť oznámenie a oboznámiť oznamovateľa s výsledkom jeho preverenia a s prijatými opatreniami najneskôr do 90 dní od potvrdenia prijatia oznámenia (ak sa prijatie nepotvrdilo, do 90 dní od uplynutia lehoty 7 dní od prijatia).",
          ],
        },
        {
          heading: "Článok 4 – Zachovávanie mlčanlivosti, zákaz odvetných opatrení a evidencia",
          paragraphs: [
            "1. Zodpovedná osoba a každá osoba prizvaná k preverovaniu oznámenia je povinná zachovávať prísnu mlčanlivosť o totožnosti oznamovateľa a o totožnosti dotknutej osoby. Na poskytnutie údajov o totožnosti oznamovateľa sa vyžaduje jeho písomný súhlas.",
            "2. Voči oznamovateľovi konajúcemu v dobrej viere je zakázané uplatniť akýkoľvek pracovnoprávny úkon alebo odvetné opatrenie bez súhlasu Úradu na ochranu oznamovateľov (§ 7 a § 12 zákona č. 54/2019 Z. z.).",
            "3. Evidencia oznámení sa vedie v rozsahu podľa § 11 ods. 1 zákona č. 54/2019 Z. z. po dobu 3 rokov odo dňa doručenia oznámenia oddelene od bežnej registratúry úradu.",
          ],
        },
        {
          heading: "Článok 5 – Záverečné ustanovenia",
          paragraphs: [
            `Touto smernicou sa ruší ${p.repealedRegulation}. Smernica nadobúda platnosť dňom ${p.approvalDate} a účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Zodpovedná osoba podľa § 10 zákona č. 54/2019 Z. z.: ${p.controllerName}`,
        `Zverejnené na webovom sídle: ${p.websiteUrl}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: [
        {
          label: "PRÍLOHA Č. 1 K SMERNICI Č. " + p.docNumber,
          title: "EVIDENČNÝ LIST PRIJATÝCH OZNÁMENÍ PROTISPOLOČENSKEJ ČINNOSTI (§ 11)",
          sections: [
            {
              heading: "Evidencia vedená zodpovednou osobou po dobu 3 rokov",
              paragraphs: [
                `Orgán verejnej moci: ${p.municipalityName} • Zodpovedná osoba: ${p.controllerName}`,
              ],
              table: {
                headers: [
                  "Dátum doručenia a potvrdenia (do 7 dní)",
                  "Meno, priezvisko a pobyt oznamovateľa (resp. anonym)",
                  "Predmet oznámenia a označenie dotknutej osoby",
                  "Výsledok preverenia a dátum skončenia (do 90 dní)",
                ],
                rows: [
                  [".........................", ".........................", "......................................", "......................................"],
                ],
              },
            },
          ],
        },
      ],
    };
  }

  // =========================================================================
  // 5. VZN O PRIDEĽOVANÍ NÁJOMNÝCH BYTOV (ŠFRB & ZÁKON Č. 443/2010 Z. Z.)
  // =========================================================================
  if (p.docType === "vzn-byty") {
    return {
      docType: p.docType,
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Najomne-Byty-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: § 6 ods. 1 zákona č. 369/1990 Zb., zákon č. 443/2010 Z. z. (§ 12 a § 22), zákon č. 150/2013 Z. z. o ŠFRB a § 685 a nasl. Občianskeho zákonníka",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `O PODMIENKACH PRIDEĽOVANIA A NÁJMU NÁJOMNÝCH BYTOV VO VLASTNÍCTVE ${p.municipalityGenitive.toUpperCase()} OBSTARANÝCH Z VEREJNÝCH PROSTRIEDKOV A S PODPOROU ŠFRB`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 a § 11 ods. 4 písm. g) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov, v nadväznosti na § 12 a § 22 zákona č. 443/2010 Z. z. o dotáciách na rozvoj bývania a o sociálnom bývaní v znení neskorších predpisov a zákon č. 150/2013 Z. z. o Štátnom fonde rozvoja bývania uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Úvodné ustanovenia a predmet úpravy",
          paragraphs: [
            `1. Toto všeobecne záväzné nariadenie (ďalej len „VZN“) upravuje podmienky prijímania žiadostí, posudzovania oprávnenosti žiadateľov, postup pri výbere nájomcov, uzatváraní nájomných zmlúv, výške a zúčtovaní finančnej zábezpeky pri nájomných bytoch vo výlučnom vlastníctve ${p.municipalityGenitive}, nachádzajúcich sa v objekte: ${p.apartmentsAddress}.`,
            `2. Nájomné byty podľa odseku 1 sú bytmi bežného štandardu obstaranými s využitím dotácie Ministerstva dopravy SR a úveru zo Štátneho fondu rozvoja bývania (ŠFRB), ktoré slúžia na sociálne bývanie oprávnených fyzických osôb počas zachovania nájomného charakteru bytov.`,
          ],
        },
        {
          heading: "§ 2 – Oprávnený žiadateľ a príjmové limity domácnosti (§ 22 ods. 3 zákona č. 443/2010 Z. z.)",
          paragraphs: [
            "1. Oprávnenou fyzickou osobou na pridelenie nájomného bytu je plnoletá fyzická osoba spôsobilá na právne úkony, ktorá ku dňu podania žiadosti aj ku dňu uzavretia nájomnej zmluvy spĺňa zákonné podmienky príjmu domácnosti posudzovaných osôb za predchádzajúci kalendárny rok:",
          ],
          bullets: [
            "mesačný čistý príjem domácnosti je najviac vo výške trojnásobku životného minima (§ 22 ods. 3 písm. a) zákona č. 443/2010 Z. z.),",
            "mesačný čistý príjem domácnosti je najviac vo výške štvornásobku životného minima (§ 22 ods. 3 písm. b) zákona č. 443/2010 Z. z.), ak je členom domácnosti osoba s ťažkým zdravotným postihnutím (ŤZP), ak ide o osamelého rodiča s nezaopatreným dieťaťom alebo ak aspoň jeden člen domácnosti zabezpečuje zdravotnícku starostlivosť, sociálne a všeobecne prospešné spoločenské služby, vzdelávanie, kultúru alebo ochranu pre obyvateľov obce,",
            "mesačný príjem domácnosti zároveň dosahuje minimálnu úroveň preukazujúcu schopnosť riadne a včas uhrádzať mesačné nájomné a plnenia spojené s užívaním bytu (najmenej 1,2-násobok životného minima domácnosti po odpočítaní predpísaného nájomného),",
            `žiadateľ ani spoločne posudzované osoby nemajú voči ${p.municipalityName} žiadne evidované nedoplatky na miestnych daniach, poplatku za komunálne odpady, nájomnom alebo iných záväzkoch.`,
          ],
        },
        {
          heading: "§ 3 – Evidencia žiadostí a transparentný výber nájomcov",
          paragraphs: [
            `1. Písomná žiadosť o pridelenie nájomného bytu spolu s dokladmi o príjme všetkých spoločne posudzovaných osôb za predchádzajúci kalendárny rok sa podáva na predpísanom tlačive do podateľne ${t.officeGen}, ${p.seatAddress}.`,
            `2. Kompletné žiadosti zaraďuje ${t.officeName} do poradovníka oprávnených žiadateľov. Žiadateľ je povinný každoročne k 31. máju aktualizovať údaje o príjme domácnosti, inak bude zo zoznamu po písomnej výzve vyradený.`,
            `3. Pridelenie uvoľneného nájomného bytu odporúča príslušná komisia a schvaľuje, resp. nájomnú zmluvu v mene ${p.municipalityGenitive} uzatvára ${t.mayorTitle}.`,
          ],
        },
        {
          heading: "§ 4 – Nájomná zmluva a doba nájmu (§ 12 ods. 2 a 4 zákona č. 443/2010 Z. z.)",
          paragraphs: [
            "1. Nájomná zmluva sa uzatvára písomne vždy na dobu určitú, ktorá neprevýši tri roky; ak je nájomcom alebo členom domácnosti osoba so zdravotným postihnutím uvedeným v prílohe č. 2 zákona č. 443/2010 Z. z., doba nájmu neprevýši desať rokov.",
            "2. V nájomnej zmluve sa upraví právo nájomcu na opakované uzavretie nájomnej zmluvy pri dodržaní podmienok uvedených v nájomnej zmluve a v § 12 ods. 4 zákona č. 443/2010 Z. z. (vrátane miernejšieho príjmového limitu 3,5-násobku, resp. 4,5-násobku životného minima pri opakovanom nájme), ak nájomca písomne požiada o opakované uzavretie nájmu najmenej tri mesiace pred uplynutím dohodnutej doby nájmu a nemá žiadne nedoplatky.",
          ],
        },
        {
          heading: "§ 5 – Finančná zábezpeka a osobitný účet (§ 12 ods. 7 a 8 zákona č. 443/2010 Z. z.)",
          paragraphs: [
            `1. Pred podpisom nájomnej zmluvy je budúci nájomca povinný zložiť bezhotovostne finančnú zábezpeku vo výške ${p.depositMonths}-mesačného nájomného (zákonné maximum je šesťmesačné nájomné). Lehota na zloženie finančnej zábezpeky nájomcom nesmie byť dlhšia ako 30 kalendárnych dní pred podpísaním nájomnej zmluvy.`,
            `2. Finančná zábezpeka sa vedie na osobitnom bankovom účte zriadenom výlučne na tento účel v banke (IBAN: ${p.depositBankIban}) a slúži na zabezpečenie platenia dohodnutého nájomného, dohodnutých úhrad spojených s užívaním nájomného bytu a nepoškodzovania užívaného nájomného bytu.`,
            `3. Ak nedôjde k uzavretiu nájomnej zmluvy, je ${p.municipalityName} povinná už zloženú finančnú zábezpeku bezodkladne vrátiť. V súvislosti s uzavretím nájomnej zmluvy sa nesmie požadovať od nájomcu iné finančné plnenie, ktoré priamo nesúvisí s užívaním nájomného bytu.`,
          ],
        },
        {
          heading: "§ 6 – Nájomné, úhrady za služby a ročné vyúčtovanie",
          paragraphs: [
            "1. Maximálna výška ročného nájomného sa určuje v súlade s opatrením Ministerstva financií SR o regulácii cien nájmu bytov (najviac 5 % z obstarávacej ceny bytu ročne).",
            `2. Spolu s mesačným nájomným uhrádza nájomca mesačné preddavky na plnenia spojené s užívaním bytu vždy do 15. dňa príslušného kalendárneho mesiaca. Skutočné náklady za služby spojené s užívaním bytu vyúčtuje ${t.officeName} nájomcom písomne raz ročne najneskôr do 31. mája nasledujúceho roka.`,
          ],
        },
        {
          heading: "§ 7 – Zrušovacie a záverečné ustanovenia",
          paragraphs: [
            `1. Nadobudnutím účinnosti tohto VZN sa ruší ${p.repealedRegulation}.`,
            `2. Na tomto VZN sa uznieslo ${t.councilName} ${p.municipalityGenitive} dňa ${p.approvalDate} uznesením č. ${p.resolutionNumber} a nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený na úradnej tabuli a webe (${p.websiteUrl}) dňa: ${p.draftPostedDate}`,
        `VZN schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Schválené VZN vyhlásené vyvesením na úradnej tabuli a webe dňa: ${p.finalPostedDate}`,
        `VZN nadobúda účinnosť dňom: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznCommonAppendices(
        p,
        "o podmienkach prideľovania a nájmu nájomných bytov",
        `Prijatie VZN má pozitívny vplyv na rozpočet ${p.municipalityGenitive} – zabezpečuje zákonný výber regulovaného nájomného na splácanie úveru ŠFRB a tvorbu fondu prevádzky, údržby a opráv bez zaťaženia bežného rozpočtu.`
      ),
    };
  }

  // =========================================================================
  // 6. VZN O NAKLADANÍ S KOMUNÁLNYMI ODPADMI A DSO (VRÁTANE TEXTILU OD 1. 1. 2025)
  // =========================================================================
  if (p.docType === "vzn-odpady") {
    return {
      docType: p.docType,
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Komunalne-Odpady-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: § 81 ods. 7 písm. c) (zber textilu od 1. 1. 2025) a § 81 ods. 8 zákona č. 79/2015 Z. z. o odpadoch & § 6 ods. 1 zákona č. 369/1990 Zb.",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `O NAKLADANÍ S KOMUNÁLNYMI ODPADMI A DROBNÝMI STAVEBNÝMI ODPADMI NA ÚZEMÍ ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa podľa § 6 ods. 1 a § 4 ods. 3 písm. g) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov a v súlade s § 81 ods. 8 zákona č. 79/2015 Z. z. o odpadoch a o zmene a doplnení niektorých zákonov v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Predmet úpravy",
          paragraphs: [
            `1. Toto VZN podrobne upravuje systém zberu a prepravy zmesového komunálneho odpadu, spôsob triedeného zberu jednotlivých zložiek komunálnych odpadov (papier, plasty, kovy, sklo, viacvrstvové kombinované materiály, biologicky rozložiteľné odpady, jedlé oleje a tuky, elektroodpady, použité batérie a akumulátory, objemný odpad, odpad z domácností s obsahom škodlivých látok a povinný triedený zber textilu) a spôsob zberu drobných stavebných odpadov na území ${p.municipalityGenitive}.`,
            `2. Odvoz a zhodnotenie/zneškodnenie odpadov na území ${p.municipalityGenitive} vykonáva zmluvne oprávnená zberová spoločnosť: ${p.wasteCollectionCompany}, resp. príslušná organizácia zodpovednosti výrobcov (OZV).`,
          ],
        },
        {
          heading: "§ 2 – Zber zmesového komunálneho odpadu",
          paragraphs: [
            `1. Pôvodcovia komunálnych odpadov sú povinní ukladať zmesový komunálny odpad (katalógové číslo 20 03 01), ktorý zostáva po vytriedení zložiek triedeného zberu, výlučne do typizovaných zberných nádob (110 l / 120 l / 240 l / 1100 l).`,
            `2. Pravidelný interval vývozu zmesového komunálneho odpadu v obci je stanovený na: ${p.mixedWasteInterval} podľa ročného harmonogramu zverejneného na webovom sídle ${p.websiteUrl}.`,
          ],
        },
        {
          heading: "§ 3 – Triedený zber obalov, neobalových výrobkov a povinný zber textilu (§ 81 ods. 7 písm. c))",
          paragraphs: [
            `1. Na území ${p.municipalityGenitive} je zavedený bezplatný triedený zber zložiek komunálneho odpadu financovaný v systéme rozšírenej zodpovednosti výrobcov pre: papier (modré nádoby/vrecia), plasty, kovy a viacvrstvové kombinované materiály – VKM (žlté nádoby/vrecia) a sklo (zelené kontajnery).`,
            `2. V súlade so zákonnou povinnosťou účinnou od 1. januára 2025 podľa § 81 ods. 7 písm. c) zákona č. 79/2015 Z. z. o odpadoch zabezpečuje ${p.municipalityName} triedený zber komunálnych odpadov pre textil a šatstvo (katalógové čísla 20 01 10 Šatstvo a 20 01 11 Textílie) nasledovným spôsobom: ${p.textileCollectionMethod}. Zakazuje sa vhadzovať textil znečistený ropnými látkami, chemikáliami, plesňami alebo mokrý textil do kontajnerov na opätovné použitie.`,
          ],
        },
        {
          heading: "§ 4 – Biologicky rozložiteľný komunálny odpad (BRKO, záhradný odpad, jedlé oleje a tuky)",
          paragraphs: [
            "1. Biologicky rozložiteľný odpad zo záhrad a parkov (tráva, lístie, konáre) pôvodcovia prednostne kompostujú v domácich kompostéroch alebo odovzdávajú v zbernom dvore obce. Spaľovanie lístia, konárov a biologického odpadu je podľa § 13 písm. h) zákona o odpadoch a § 40 Občianskeho zákonníka prísne zakázané.",
            "2. Použité jedlé oleje a tuky z domácností (20 01 25) sa zbierajú v čistých uzatvorených plastových fľašiach (PET) do označených zberných nádob na jedlé oleje umiestnených v obci alebo na zbernom dvore. Vylievanie olejov a tukov do verejnej kanalizácie je zakázané.",
          ],
        },
        {
          heading: "§ 5 – Drobný stavebný odpad (DSO), objemný odpad, elektroodpad a zberný dvor",
          paragraphs: [
            `1. Drobný stavebný odpad (20 03 08) bez obsahu nebezpečných látok (azbestu) z bežných udržiavacích prác odovzdávajú obyvatelia v režime množstvového zberu za poplatok určený platným VZN o miestnom poplatku na mieste: ${p.collectionYardAddress}.`,
            "2. Objemný odpad, elektroodpad z domácností, žiarivky, batérie a odpady s obsahom škodlivých látok sa odoberajú na zbernom dvore a počas vyhlásených mobilných zberov minimálne dvakrát ročne.",
          ],
        },
        {
          heading: "§ 6 – Priestupky, kontrola a záverečné ustanovenia",
          paragraphs: [
            `1. Kontrolu dodržiavania tohto VZN vykonáva ${t.mayorTitle}, poverení zamestnanci ${t.officeGen} a ${p.controllerName}. Priestupky na úseku odpadového hospodárstva prejednáva ${t.orgNoun} podľa § 115 ods. 1 a 3 zákona č. 79/2015 Z. z. (pokuta do 1 500 EUR).`,
            `2. Nadobudnutím účinnosti tohto VZN sa ruší ${p.repealedRegulation}. Toto VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený na úradnej tabuli a webe (${p.websiteUrl}) dňa: ${p.draftPostedDate}`,
        `VZN schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Schválené VZN vyhlásené vyvesením na úradnej tabuli a webe dňa: ${p.finalPostedDate}`,
        `VZN nadobúda účinnosť dňom: ${p.effectiveDate}`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznCommonAppendices(
        p,
        "o nakladaní s komunálnymi odpadmi a drobnými stavebnými odpadmi",
        `Prijatie VZN zosúlaďuje odpadové hospodárstvo ${p.municipalityGenitive} so zákonnou povinnosťou triedeného zberu textilu od 1. 1. 2025 (§ 81 ods. 7 písm. c) zákona č. 79/2015 Z. z.) a znižuje skládkovanie zmesového KO, čo priaznivo vplýva na sadzbu zákonného poplatku za uloženie odpadu na skládku.`
      ),
    };
  }

  // =========================================================================
  // 7. VZN O MIESTNYCH DANIACH A MIESTNOM POPLATKU ZA KO A DSO
  // =========================================================================
  if (p.docType === "vzn-dane-poplatky") {
    const annualPerPerson = (parseFloat(p.koRatePerPersonDay.replace(",", ".")) * 365).toFixed(2).replace(".", ",");
    return {
      docType: p.docType,
      category: "vzn",
      fileNameBase: slugifySk(`${p.municipalityName}-VZN-Miestne-Dane-Poplatok-KO-${p.docNumber}`),
      headerOrgTitle,
      headerSubTitle,
      lawComplianceBadge:
        "Súlad: zákon č. 582/2004 Z. z. o miestnych daniach a miestnom poplatku za KO a DSO (§ 2, § 7–17, § 22–29, § 77–83) & zákon č. 563/2009 Z. z. (daňový poriadok)",
      regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
      mainTitle: `O MIESTNYCH DANIACH A MIESTNOM POPLATKU ZA KOMUNÁLNE ODPADY A DROBNÉ STAVEBNÉ ODPADY NA ÚZEMÍ ${p.municipalityGenitive.toUpperCase()}`,
      preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 a § 11 ods. 4 písm. d) a g) zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov a podľa príslušných splnomocňovacích ustanovení zákona č. 582/2004 Z. z. o miestnych daniach a miestnom poplatku za komunálne odpady a drobné stavebné odpady v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení:`,
      sections: [
        {
          heading: "§ 1 – Úvodné ustanovenia a druh zavádzaných miestnych daní a poplatku",
          paragraphs: [
            `1. Správcom miestnych daní a miestneho poplatku na území ${p.municipalityGenitive} je ${p.municipalityName} (ďalej len „správca dane“).`,
            `2. Týmto VZN sa s účinnosťou k 1. januáru zdaňovacieho obdobia ustanovujú sadzby, oslobodenia, zníženia a podmienky výberu pre: a) daň z nehnuteľností (daň z pozemkov, daň zo stavieb, daň z bytov), b) daň za psa, c) daň za užívanie verejného priestranstva a d) miestny poplatok za komunálne odpady a drobné stavebné odpady.`,
          ],
        },
        {
          heading: "§ 2 – Daň z nehnuteľností (§ 4 až § 17 zákona č. 582/2004 Z. z.)",
          paragraphs: [
            `1. Ročná sadzba dane zo stavieb na bývanie a drobných stavieb, ktoré majú doplnkovú funkciu pre hlavnú stavbu (§ 12 ods. 2), sa určuje vo výške ${p.buildingLandTaxRate} EUR za každý aj začatý m2 zastavanej plochy. Pri viacpodlažných stavbách sa určuje príplatok za podlažie vo výške 0,03 EUR za každé ďalšie podlažie okrem prvého nadzemného podlažia.`,
            "2. Ročná sadzba dane z pozemkov (§ 8 ods. 2) zo základu dane pre záhrady, zastavané plochy a nádvoria a ostatné plochy sa určuje vo výške 0,45 % a pre stavebné pozemky vo výške 0,60 %.",
            "3. Daňové priznanie k dani z nehnuteľností je daňovník, u ktorého nastala v predchádzajúcom roku zmena vlastníctva, povinný podať správcovi dane do 31. januára bežného zdaňovacieho obdobia.",
          ],
        },
        {
          heading: "§ 3 – Daň za psa (§ 22 až § 29 zákona č. 582/2004 Z. z.)",
          paragraphs: [
            `1. Predmetom dane za psa je pes starší ako 6 mesiacov chovaný fyzickou osobou alebo právnickou osobou na území ${p.municipalityGenitive}.`,
            `2. Sadzba dane za jedného psa a kalendárny rok sa určuje vo výške ${p.dogTaxRate} EUR.`,
          ],
        },
        {
          heading: "§ 4 – Miestny poplatok za komunálne odpady a drobné stavebné odpady (§ 77 až § 83)",
          paragraphs: [
            "Prehľad sadzieb miestneho poplatku za komunálne odpady a drobné stavebné odpady:",
          ],
          table: {
            headers: ["Druh odpadu", "Zákonné ustanovenie", "Sadzba poplatku", "Prepočet / poznámka"],
            rows: [
              [
                "Komunálne odpady (paušálny zber)",
                "§ 78 ods. 1 písm. a) zákona č. 582/2004 Z. z.",
                `${p.koRatePerPersonDay} EUR / osoba / kalendárny deň`,
                `Orient. ${annualPerPerson} EUR / osoba / 365 dní`,
              ],
              [
                "Drobný stavebný odpad (DSO bez škodlivín)",
                "§ 78 ods. 1 písm. b) zákona č. 582/2004 Z. z.",
                `${p.dsoRatePerKg} EUR / 1 kg odpadu`,
                "Množstvový zber vážením na zbernom dvore (zák. rozpätie 0,015 – 0,078 €/kg)",
              ],
            ],
          },
        },
        {
          heading: "§ 5 – Vrátenie, zníženie a odpustenie poplatku (§ 82 zákona č. 582/2004 Z. z.)",
          paragraphs: [
            "1. Správca dane poplatok zníži alebo odpustí za obdobie, za ktoré poplatník preukáže dokladmi predloženými do 90 dní po skončení zdaňovacieho obdobia (resp. do 31. januára bežného roka pri nárokoch vopred), že sa viac ako 90 dní v zdaňovacom období nezdržiaval na území obce (potvrdenie o pobyte/práci v zahraničí, potvrdenie o ubytovaní na internáte, výkon väzby, pobyt v zariadení sociálnych služieb).",
            "2. Správca dane poskytne zníženie poplatku vo výške 25 % fyzickým osobám – držiteľom preukazu ŤZP a občanom starším ako 70 rokov.",
          ],
        },
        {
          heading: "§ 6 – Vyrubenie, splatnosť a záverečné ustanovenia",
          paragraphs: [
            `1. Miestne dane a miestny poplatok vyrubuje správca dane rozhodnutím. Vyrubená daň a poplatok sú splatné do 15 dní odo dňa nadobudnutia právoplatnosti rozhodnutia (alebo v dvoch rovnakých splátkach určených v rozhodnutí) na bankový účet ${p.bankIban} alebo do pokladnice ${t.officeGen}.`,
            `2. Týmto VZN sa ruší ${p.repealedRegulation}. Toto VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
          ],
        },
      ],
      closingClauseLines: [
        `Návrh VZN vyvesený na úradnej tabuli a webe (${p.websiteUrl}) dňa: ${p.draftPostedDate}`,
        `VZN schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
        `Schválené VZN vyhlásené vyvesením na úradnej tabuli a webe dňa: ${p.finalPostedDate}`,
        `VZN nadobúda účinnosť dňom: ${p.effectiveDate} (k 1. januáru zdaňovacieho obdobia)`,
      ],
      signatureBlock: {
        placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
        signerName: p.mayorName,
        signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
      },
      appendices: buildVznCommonAppendices(
        p,
        "o miestnych daniach a miestnom poplatku za komunálne odpady a drobné stavebné odpady",
        `Úprava sadzieb miestnych daní a poplatku za KO (${p.koRatePerPersonDay} €/osoba/deň) zabezpečuje vyrovnané financovanie skutočných nákladov obce na zber, prepravu a zneškodňovanie odpadov v zmysle § 77 ods. 1 zákona č. 582/2004 Z. z. a stabilné vlastné daňové príjmy rozpočtu.`
      ),
    };
  }

  // =========================================================================
  // 8. VZN – PREVÁDZKOVÝ PORIADOK POHREBISKA (CINTORÍNA)
  // =========================================================================
  return {
    docType: "vzn-pohrebisko",
    category: "vzn",
    fileNameBase: slugifySk(`${p.municipalityName}-VZN-Pohrebisko-${p.docNumber}`),
    headerOrgTitle,
    headerSubTitle,
    lawComplianceBadge:
      "Súlad: § 18 ods. 2 a § 19 ods. 3 zákona č. 131/2010 Z. z. o pohrebníctve & § 6 ods. 1 zákona č. 369/1990 Zb.",
    regulationKindLabel: `VŠEOBECNE ZÁVÄZNÉ NARIADENIE Č. ${p.docNumber}`,
    mainTitle: `PREVÁDZKOVÝ PORIADOK POHREBISKA A CENNÍK SLUŽIEB NA POHREBISKU NA ÚZEMÍ ${p.municipalityGenitive.toUpperCase()}`,
    preamble: `${t.councilName} ${p.municipalityGenitive} sa v súlade s § 6 ods. 1 zákona SNR č. 369/1990 Zb. o obecnom zriadení v znení neskorších predpisov a podľa § 18 ods. 2 zákona č. 131/2010 Z. z. o pohrebníctve v znení neskorších predpisov uznieslo na tomto všeobecne záväznom nariadení – Prevádzkovom poriadku pohrebiska:`,
    sections: [
      {
        heading: "§ 1 – Identifikácia prevádzkovateľa a rozsah pôsobnosti (§ 18 ods. 1 písm. a))",
        paragraphs: [
          `1. Toto VZN je prevádzkovým poriadkom verejného pohrebiska (cintorína) a domu smútku vo vlastníctve ${p.municipalityGenitive}.`,
          `2. Prevádzkovateľom pohrebiska je: ${p.cemeteryOperator}, sídlo ${p.seatAddress}, IČO: ${p.ico}.`,
        ],
      },
      {
        heading: "§ 2 – Povinnosti prevádzkovateľa pohrebiska a evidencia hrobových miest",
        paragraphs: [
          "Prevádzkovateľ pohrebiska je v súlade s § 17 zákona č. 131/2010 Z. z. povinný najmä:",
        ],
        bullets: [
          "viesť evidenciu pohrebiska rozdelenú na evidenciu hrobových miest a evidenciu prevádzkovania pohrebiska,",
          "zabezpečovať údržbu komunikácií, oplotenia, verejného osvetlenia, zdroja vody, zelene a odvoz cintorínskeho odpadu,",
          "zdržať sa v styku s pozostalými necitlivého správania a umožniť prítomnosť cirkví a občianskych obradov pri pochovávaní.",
        ],
      },
      {
        heading: "§ 3 – Užívanie hrobového miesta, nájomná zmluva a tlecia doba (§ 19 a § 21)",
        paragraphs: [
          "1. Právo užívať hrobové miesto vzniká uzavretím písomnej nájomnej zmluvy medzi prevádzkovateľom pohrebiska a nájomcom na dobu neurčitú; nájomné a cena za služby spojené s nájmom sa uhrádzajú na obdobie 10 rokov.",
          `2. Dĺžka tlecej doby na pohrebisku je na základe hydrogeologického posudku stanovená na ${p.cemeteryDecompositionYears} rokov od pochovania ľudských pozostatkov (zákonné minimum podľa § 19 ods. 3 zákona č. 131/2010 Z. z. je 10 rokov). Pred uplynutím tlecej doby možno do toho istého hrobu uložiť ďalšie ľudské pozostatky len do prehĺbeného hrobu, ak to pôdne podmienky umožňujú.`,
          "3. Stavebné úpravy hrobového miesta (osadenie obruby, pomníka, krycej dosky) je nájomca oprávnený vykonať len po predchádzajúcom písomnom súhlase prevádzkovateľa pohrebiska.",
        ],
      },
      {
        heading: "§ 4 – Prístupnosť pohrebiska verejnosti a správanie sa návštevníkov",
        paragraphs: [
          "1. Pohrebisko je verejnosti prístupné denne: v období od 1. apríla do 15. novembra v čase od 07:00 do 21:00 hod. a v období od 16. novembra do 31. marca v čase od 08:00 do 18:00 hod. (počas Pamiatky zosnulých 30. 10. – 3. 11. do 22:00 hod.).",
          "2. Návštevníci pohrebiska sú povinní zachovávať dôstojnosť pietneho miesta, triediť cintorínsky odpad (biologický odpad z kvetov oddelene od plastových kahancov a skla) a nevodiť na pohrebisko zvieratá (okrem vodiaceho psa osoby so ZŤP).",
        ],
      },
      {
        heading: "§ 5 – Cenník nájomného za hrobové miesta a služieb na pohrebisku (§ 18 ods. 1 písm. i))",
        paragraphs: [
          `Ceny za prenájom hrobového miesta a služby na pohrebisku na obdobie 10 rokov:`,
        ],
        table: {
          headers: ["Druh hrobového miesta / služby", "Obdobie", "Sadzba v EUR"],
          rows: [
            ["Jednohrob (vrátane služieb spojených s nájmom)", "na 10 rokov", `${p.graveFeeSingle10Y} EUR`],
            ["Dvojhrob (vrátane služieb spojených s nájmom)", "na 10 rokov", `${p.graveFeeDouble10Y} EUR`],
            ["Urnové miesto / detský hrob", "na 10 rokov", `${(parseFloat(p.graveFeeSingle10Y.replace(",", ".")) * 0.5).toFixed(2).replace(".", ",")} EUR`],
            ["Prenájom domu smútku na pohrebný obrad (vrátane chladenia)", "za obrad", "20,00 EUR"],
          ],
        },
      },
      {
        heading: "§ 6 – Výpoveď nájomnej zmluvy a záverečné ustanovenia",
        paragraphs: [
          "1. Prevádzkovateľ pohrebiska vypovie nájomnú zmluvu v súlade s § 22 zákona č. 131/2010 Z. z., ak nájomca ani po písomnom upozornení nezaplatil nájomné za užívanie hrobového miesta (výpovedná lehota je 1 rok ak je nájomca známy, resp. 3 roky od vyvesenia výpovede na pohrebisku ak nájomca nie je známy).",
          `2. Týmto VZN sa ruší ${p.repealedRegulation}. Toto VZN nadobúda účinnosť dňom ${p.effectiveDate}.`,
        ],
      },
    ],
    closingClauseLines: [
      `Návrh VZN vyvesený na úradnej tabuli a webe (${p.websiteUrl}) dňa: ${p.draftPostedDate}`,
      `VZN schválené ${t.councilName} dňa: ${p.approvalDate}, uznesením č.: ${p.resolutionNumber}`,
      `Schválené VZN vyhlásené vyvesením na úradnej tabuli a webe dňa: ${p.finalPostedDate}`,
      `VZN nadobúda účinnosť dňom: ${p.effectiveDate}`,
    ],
    signatureBlock: {
      placeAndDate: `${p.issuePlace}, dňa ${p.approvalDate}`,
      signerName: p.mayorName,
      signerRole: `${t.mayorTitle} ${p.municipalityGenitive}`,
    },
    appendices: buildVznCommonAppendices(
      p,
      "Prevádzkový poriadok pohrebiska a cenník služieb na pohrebisku",
      `Prijatie Prevádzkového poriadku pohrebiska formou VZN plní kogentnú povinnosť podľa § 18 ods. 2 zákona č. 131/2010 Z. z. o pohrebníctve a zabezpečuje transparentný výber 10-ročného nájomného za hrobové miesta na údržbu cintorína.`
    ),
  };
}
