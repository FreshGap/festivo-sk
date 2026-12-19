export type GdprSeverity = "critical" | "high" | "medium";

export type GdprSourceType =
  | "HTML stránka"
  | "PDF dokument"
  | "Word dokument (DOCX/DOC/RTF)"
  | "Skenované PDF (obrázkový sken)";

export interface GdprIncident {
  id: string;
  severity: GdprSeverity;
  incidentType: string;
  documentDateLabel: string; // napr. "13. 10. 2026" alebo "Rok 2015 (pred 25. 5. 2018 – trvajúce zverejnenie)"
  pageUrl: string;           // Na ktorej podstránke sa dokument alebo údaj našiel
  documentUrl: string;       // Priamy link na súbor alebo HTML podstránku
  documentName: string;      // Názov súboru alebo podstránky
  sourceType: GdprSourceType;
  maskedSnippet: string;     // Ukážka nálezu (s maskovaním citlivých čísel)
  lawReference: string;      // Porušený článok GDPR / osobitný zákon + dátum účinnosti
  remediation: string;       // Konkrétny krok na odstránenie incidentu
}

export interface RemainingGdprDocTarget {
  docUrl: string;
  label: string;
  contextText: string;
  foundOnPage: string;
  inferredDateIso: string | null;
  inferredYear: number | null;
  pre2018CriticalOnly: boolean;
}

export interface GdprScanSummary {
  municipalityName: string;
  websiteUrl: string;
  scannedAt: string;
  gdprEffectiveCutoff: string; // "25. 05. 2018 (Nariadenie EÚ 2016/679 & zákon č. 18/2018 Z. z.)"
  gdprScopeStatement: string;
  pagesScanned: number;
  totalDocsFound: number;
  eligibleDocsCount: number;
  pdfsScanned: number;
  officeDocsScanned: number;
  preGdprCriticalDocsChecked: number;
  skippedPreGdprCount: number;
  remainingDocsCount: number;
  remainingDocTargets: RemainingGdprDocTarget[];
  remainingPageUrls?: string[];
  remainingPagesCount?: number;
  knownDocUrls?: string[];
  throttledByTargetServer?: boolean;
  crawledUrls: string[];
  hasDpoContact: boolean;
  dpoEvidenceUrl: string;
  hasGdprPage: boolean;
  riskLevel: "VYSOKÉ RIZIKO" | "STREDNÉ RIZIKO" | "NÍZKE RIZIKO";
  incidents: GdprIncident[];
}

/**
 * Dátum začiatku priameho uplatňovania Nariadenia (EÚ) 2016/679 (GDPR) a zákona č. 18/2018 Z. z.
 */
export const GDPR_EFFECTIVE_DATE_UTC = new Date(Date.UTC(2018, 4, 25)); // 25. 5. 2018

export const GDPR_SCOPE_STATEMENT =
  "Posudzované obdobie: Úplná kontrola všetkých podstránok, článkov a dokumentov (PDF, DOCX, DOC, RTF) zverejnených od 25. 05. 2018 (účinnosť Nariadenia EÚ 2016/679 – GDPR a zákona č. 18/2018 Z. z.). Archívne články a oznamy spred 25. 05. 2018 sa z kontroly vynechávajú. Pri starších zmluvách, zápisniciach a uzneseniach spred 25. 05. 2018, ktoré sú na webe stále verejne prístupné dodnes (po uplynutí 5-ročnej lehoty zverejnenia podľa § 5a ods. 7 zákona č. 211/2000 Z. z.), systém kontroluje výhradne trvajúce kritické porušenia GDPR (rodné číslo, číslo OP/pasu/VP, súkromný IBAN FO a osobitné kategórie údajov podľa čl. 9 GDPR).";

export function isBeforeGdprEffectiveDate(date: Date | null, year: number | null): boolean {
  if (date) {
    return date.getTime() < GDPR_EFFECTIVE_DATE_UTC.getTime();
  }
  if (year !== null) {
    return year < 2018;
  }
  return false;
}

export function formatDocDateLabel(
  date: Date | null,
  year: number | null,
  pre2018CriticalOnly = false
): string {
  const suffix = pre2018CriticalOnly
    ? " (pred 25. 5. 2018 – stále verejne prístupné)"
    : "";
  if (date) {
    return `${date.toLocaleDateString("sk-SK", { timeZone: "UTC" })}${suffix}`;
  }
  if (year !== null) {
    return `Rok ${year}${suffix}`;
  }
  return "Aktuálne zverejnené (bez staršieho dátumu)";
}

function maskSensitiveValue(val: string): string {
  const clean = val.trim();
  if (clean.length <= 4) return "****";
  return clean.slice(0, Math.min(6, Math.floor(clean.length / 2))) + "****";
}

/**
 * Matematická validácia slovenského rodného čísla (eliminuje falošné nálezy čísel zmlúv a uznesení!)
 */
export function isValidSlovakBirthNumber(rawRc: string): boolean {
  const cleaned = rawRc.replace(/\s+/g, "");
  const m = cleaned.match(/^(\d{2})(\d{2})(\d{2})\/(\d{3,4})$/);
  if (!m) return false;

  const yy = parseInt(m[1], 10);
  let mm = parseInt(m[2], 10);
  const dd = parseInt(m[3], 10);
  const ext = m[4];

  // Ženy majú mesiac +50 (príp. +20 / +70), muži 01-12 (príp. +20)
  if (mm > 70) mm -= 70;
  else if (mm > 50) mm -= 50;
  else if (mm > 20) mm -= 20;

  if (mm < 1 || mm > 12) return false;
  if (dd < 1 || dd > 31) return false;

  // 9-miestne RČ boli len do 31. 12. 1953
  if (ext.length === 3) {
    return yy <= 53 && ext !== "000";
  }

  // 10-miestne RČ musia byť deliteľné 11
  const fullDigits = `${m[1]}${m[2]}${m[3]}${ext}`;
  const num = parseInt(fullDigits, 10);
  if (num % 11 === 0) return true;

  // Historická výnimka 1954-1985: zvyšok 10 a posledná číslica 0
  if (yy >= 54 && yy <= 85 && ext.endsWith("0")) {
    const first9 = parseInt(fullDigits.slice(0, 9), 10);
    if (first9 % 11 === 10) return true;
  }

  return false;
}

/**
 * Kontrola, či okolie (Recitál 14 GDPR) jednoznačne patrí právnickej osobe / obci / štátu.
 */
function isLegalEntityOrInstitutionalContext(contextText: string): boolean {
  return /(?<![\p{L}\p{N}])(s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|v\.\s*o\.\s*s\.|k\.\s*s\.|j\.\s*s\.\s*a\.|štátna\s+pokladnica|obecný\s+úrad|mestský\s+úrad|účet\s+obce|účet\s+mesta|i[čc]o\s*[:.]?\s*\d{6,8}|di[čc]\s*[:.]?\s*\d{8,10}|i[čc]\s*dph\s*[:.]?\s*sk\d{10}|obchodn[ýy]\s+register|vložk[ay]\s+č|dodávateľ|zhotoviteľ|poskytovateľ\s*:\s*.*(?:s\.\s*r\.\s*o|a\.\s*s\.|obec|mesto)|banka\s+obce|farnosť|zš\s+s\s+mš|materská\s+škola|základná\s+škola|dobrovoľný\s+hasičský|sz[čc]o)(?![\p{L}\p{N}])/iu.test(
    contextText
  );
}

/**
 * Kontrola, či bezprostredné okolie IBAN-u označuje súkromnú fyzickú osobu (nie obec ani firmu).
 */
function isMunicipalityOrCompanyIban(fullText: string, matchIndex: number, matchLen: number): boolean {
  const before = fullText.slice(Math.max(0, matchIndex - 220), matchIndex);
  const after = fullText.slice(matchIndex + matchLen, Math.min(fullText.length, matchIndex + matchLen + 120));
  const local = `${before} ${after}`;

  // Ak je priamo pred IBAN-om údaj o obci, štátnej pokladnici alebo firme s IČO / s.r.o. / a.s.
  if (
    /(?<![\p{L}\p{N}])(štátna\s+pokladnica|spsrs[a-z]{3}|s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|v\.\s*o\.\s*s\.|k\.\s*s\.|i[čc]o\s*[:.]?\s*\d{6,8}|di[čc]\s*[:.]?\s*\d{8,10}|i[čc]\s*dph\s*[:.]?\s*sk|účet\s+(?:obce|mesta|dodávateľa|zhotoviteľa|prenajímateľa\s*[-–:]\s*(?:obec|mesto))|bankov[ée]\s+spojenie\s+(?:obce|mesta|dodávateľa|zhotoviteľa|poskytovateľa|predávajúceho\s*:\s*obec)|obec\s+[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][\wáäčďéíĺľňóôŕšťúýž-]+,?\s+sídlo|mesto\s+[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][\wáäčďéíĺľňóôŕšťúýž-]+,?\s+sídlo)/iu.test(
      local
    )
  ) {
    // Výnimka: ak je hneď bližšie k IBAN-u jasná značka fyzickej osoby (napr. kupujúci/nájomca s RČ/nar./bytom)
    const tightBefore = fullText.slice(Math.max(0, matchIndex - 130), matchIndex);
    const hasTightCitizenCue =
      /(?<![\p{L}\p{N}])(r\.\s*č\.|rodné\s+číslo|nar\.|naroden[ýá]|trvale\s+bytom|bytom|nájomc[au]|zamestnanc[au]|kupujúc[ei]|žiadateľ|občan)/iu.test(
        tightBefore
      );
    if (!hasTightCitizenCue) return true;
  }

  return false;
}

/**
 * Analyzuje text dokumentu alebo HTML stránky a vyhľadáva skutočné porušenia GDPR.
 * - Štandardný režim (`pre2018CriticalOnly = false`): všetky dokumenty a stránky od 25. 5. 2018.
 * - Kritický archívny režim (`pre2018CriticalOnly = true`): staršie zmluvy/uznesenia spred 25. 5. 2018,
 *   ktoré na webe dodnes verejne visia — kontroluje len trvajúce kritické porušenia (RČ, OP, Pas/VP, IBAN FO, čl. 9 GDPR).
 */
export function detectGdprIncidentsInText(params: {
  text: string;
  pageUrl: string;
  documentUrl: string;
  documentName: string;
  documentDateLabel: string;
  sourceType: Exclude<GdprSourceType, "Skenované PDF (obrázkový sken)">;
  hasFilledRectanglesOverText?: boolean;
  hasEmbeddedImages?: boolean;
  pre2018CriticalOnly?: boolean;
}): GdprIncident[] {
  const {
    text,
    pageUrl,
    documentUrl,
    documentName,
    documentDateLabel,
    sourceType,
    hasFilledRectanglesOverText = false,
    hasEmbeddedImages = false,
    pre2018CriticalOnly = false,
  } = params;

  const incidents: GdprIncident[] = [];
  const cleanText = text.replace(/\s+/g, " ").trim();
  if (cleanText.length < 15) return incidents;

  const seenTypesInDoc = new Set<string>();
  const ongoingLawSuffix = pre2018CriticalOnly
    ? " — trvajúce neoprávnené zverejnenie po 25. 5. 2018 & po uplynutí 5-ročnej lehoty podľa § 5a ods. 7 zákona č. 211/2000 Z. z."
    : " (účinné od 25. 5. 2018)";

  // =====================================================================
  // A. KRITICKÉ DETEKTORY (od 25. 5. 2018 + trvalo zverejnené staršie zmluvy/uznesenia)
  // =====================================================================

  // 1. RODNÉ ČÍSLO FYZICKEJ OSOBY (overené cez modulo 11!)
  const rcRegex =
    /\b(\d{2}(?:0[1-9]|1[0-2]|2[1-9]|3[0-2]|5[1-9]|6[0-2]|7[1-9]|8[0-2])(?:0[1-9]|[12]\d|3[01])\s*\/\s*\d{3,4})\b/g;
  let m: RegExpExecArray | null;
  while ((m = rcRegex.exec(cleanText)) !== null) {
    if (seenTypesInDoc.has("rc")) break;
    const candidate = m[1];
    if (!isValidSlovakBirthNumber(candidate)) continue;

    // Ochrana proti zámenám za čísla zmlúv / uznesení / faktúr
    const before = cleanText.slice(Math.max(0, m.index - 28), m.index).toLowerCase();
    if (
      /(zmluv[ay]?\s*č|uzneseni[ea]\s*č|faktúr[ay]?\s*č|objednávk[ay]?\s*č|spis|č\.\s*j\.|vzn\s*č)\s*[:.]?\s*$/.test(
        before
      )
    ) {
      continue;
    }

    const ctxStart = Math.max(0, m.index - 40);
    const ctxEnd = Math.min(cleanText.length, m.index + 55);
    const snippet = cleanText
      .slice(ctxStart, ctxEnd)
      .replace(candidate, maskSensitiveValue(candidate));

    incidents.push({
      id: crypto.randomUUID(),
      severity: "critical",
      incidentType: hasFilledRectanglesOverText
        ? "Neúspešná anonymizácia: Rodné číslo zostalo skopírovateľné pod čiernym prekrytím!"
        : pre2018CriticalOnly
        ? "Trvajúci únik v staršom dokumente: Zverejnené rodné číslo FO"
        : "Zverejnené rodné číslo fyzickej osoby",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `„...${snippet}...“ (RČ: ${maskSensitiveValue(candidate)})`,
      lawReference: `Čl. 5 ods. 1 písm. c), e) a čl. 6 GDPR${ongoingLawSuffix} & § 5a ods. 13 zákona č. 211/2000 Z. z.`,
      remediation:
        "Okamžite stiahnuť dokument z webu, trvalo odstrániť (vymazať zo zdrojového súboru, nie len prekryť čiernym obdĺžnikom!) rodné číslo a nahradiť anonymizovanou verziou (resp. po 5 rokoch zverejnenia z webu stiahnuť).",
    });
    seenTypesInDoc.add("rc");
  }

  // 2. ČÍSLO OBČIANSKEHO PREUKAZU (OP) ALEBO DOKLADU TOTOŽNOSTI
  const opRegex =
    /(?<![\p{L}\p{N}])(?:č(?:íslo|\.)?\s*(?:OP|občianskeho\s+preukazu|dokladu\s+totožnosti)|občiansk[yý]\s+preukaz\s*(?:č\.|číslo)?|OP\s*č\.?)\s*[:.]?\s*([A-Z]{2}\s*\d{6}|\d{6,8})(?![\p{L}\p{N}])/giu;
  while ((m = opRegex.exec(cleanText)) !== null) {
    if (seenTypesInDoc.has("op")) break;
    seenTypesInDoc.add("op");
    incidents.push({
      id: crypto.randomUUID(),
      severity: "critical",
      incidentType: pre2018CriticalOnly
        ? "Trvajúci únik v staršom dokumente: Zverejnené číslo OP"
        : "Zverejnené číslo občianskeho preukazu (OP)",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `Nájdený identifikátor dokladu: „${maskSensitiveValue(m[1])}“`,
      lawReference: `Čl. 5 ods. 1 písm. c), e) GDPR${ongoingLawSuffix} & § 5a zákona č. 211/2000 Z. z.`,
      remediation:
        "Číslo občianskeho preukazu nepatrí medzi povinne zverejňované údaje – dokument okamžite stiahnuť a údaj trvalo anonymizovať (alebo starú zmluvu po 5 rokoch z webu odstrániť).",
    });
  }

  // 3. ČÍSLO CESTOVNÉHO PASU (CP) A VODIČSKÉHO PREUKAZU (VP)
  const passportVpRegex =
    /(?<![\p{L}\p{N}])(?:č(?:íslo|\.)?\s*(?:cestovného\s+pasu|pasu|vodičského\s+preukazu|VP)|cestovn[ýy]\s+pas\s*(?:č\.|číslo)?|vodičsk[ýy]\s+preukaz\s*(?:č\.|číslo)?|pas\s*č\.?|VP\s*č\.?)\s*[:.]?\s*([A-Z]{1,2}\s*\d{6,8}|\d{7,9})(?![\p{L}\p{N}])/giu;
  while ((m = passportVpRegex.exec(cleanText)) !== null) {
    if (seenTypesInDoc.has("pas_vp")) break;
    seenTypesInDoc.add("pas_vp");
    incidents.push({
      id: crypto.randomUUID(),
      severity: "critical",
      incidentType: pre2018CriticalOnly
        ? "Trvajúci únik v staršom dokumente: Zverejnené číslo pasu / vodičského preukazu"
        : "Zverejnené číslo cestovného pasu alebo vodičského preukazu (VP)",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `Nájdený identifikátor dokladu totožnosti: „${maskSensitiveValue(m[1])}“`,
      lawReference: `Čl. 5 ods. 1 písm. c) a čl. 6 GDPR${ongoingLawSuffix} & § 5a zákona č. 211/2000 Z. z.`,
      remediation:
        "Číslo pasu ani vodičského preukazu nesmie byť verejne zverejnené – dokument bezodkladne stiahnuť a trvalo anonymizovať.",
    });
  }

  // 4. SÚKROMNÝ BANKOVÝ ÚČET (IBAN) FYZICKEJ OSOBY – NEPODNIKATEĽA
  const isDocOrFormal =
    sourceType !== "HTML stránka" ||
    /(zmluv|uznesen|zapisnic|zápisnic|žiados|ziados|byty|dlžní|dlzni|hrobov|faktúr|faktur|dotáci|dotaci)/i.test(
      `${documentName} ${documentUrl} ${pageUrl}`
    );

  if (isDocOrFormal) {
    const ibanRegex = /\b(SK\d{2}(?:\s*\d{4}){5})\b/gi;
    while ((m = ibanRegex.exec(cleanText)) !== null) {
      if (seenTypesInDoc.has("iban_fo")) break;
      const ibanRaw = m[1];
      if (isMunicipalityOrCompanyIban(cleanText, m.index, ibanRaw.length)) {
        continue;
      }
      // Vyžadujeme aj aspoň jeden náznak, že ide o osobný / nefiremný kontext
      const ctxWide = cleanText.slice(
        Math.max(0, m.index - 260),
        Math.min(cleanText.length, m.index + 160)
      );
      const isCitizenOrPrivateCtx =
        /\b(r\.\s*č\.|rodné\s+číslo|nar\.|naroden[ýá]|trvale\s+bytom|bytom|nájomc[au]|kupujúc[ei]|zamestnanc[au]|žiadateľ|občan|príspevok|dotáci|vrátenie|úhrada\s+na\s+účet|č\.\s*účtu|iban)\b/i.test(
          ctxWide
        );
      if (!isCitizenOrPrivateCtx) continue;
      if (isLegalEntityOrInstitutionalContext(ctxWide) && !/\b(r\.\s*č\.|rodné\s+číslo|bytom|trvale\s+bytom|nar\.)\b/i.test(ctxWide)) {
        continue;
      }

      seenTypesInDoc.add("iban_fo");
      const compactIban = ibanRaw.replace(/\s+/g, "");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "critical",
        incidentType: pre2018CriticalOnly
          ? "Trvajúci únik v staršom dokumente: Súkromný bankový účet (IBAN) FO"
          : "Zverejnený súkromný bankový účet (IBAN) fyzickej osoby – nepodnikateľa",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Nájdený osobný IBAN: ${compactIban.slice(0, 6)}************${compactIban.slice(-4)}`,
        lawReference: `Čl. 5 ods. 1 písm. c) GDPR${ongoingLawSuffix} (čísla účtov obcí a firiem s IČO sa anonymizovať nemusia, IBAN súkromnej FO áno)`,
        remediation:
          "Overiť, či ide o účet fyzickej osoby – nepodnikateľa (napr. zamestnanca, žiadateľa o príspevok alebo nájomcu). Ak áno, IBAN v zverejnenom dokumente trvalo anonymizovať.",
      });
    }
  }

  // 5. OSOBITNÉ KATEGÓRIE ÚDAJOV (ČL. 9 GDPR – ZDRAVIE, ZŤP, HMOTNÁ NÚDZA, DIAGNÓZY)
  const healthSocialRegex =
    /(?<![\p{L}\p{N}])(jednorazov[áú]\s+dávk[au]\s+v\s+hmotnej\s+núdzi|jednorazov[áú]\s+sociáln[au]\s+výpomoc|ťažk[éým]\s+zdravotn[ýým]\s+postihnut|preukaz\s+ZŤP|odpustenie\s+poplatku\s+zo\s+zdravotných|lekársk[aeéy]\s+(?:správ[ay]|potvrdeni[ea]|nález)|diagnóz[auy]|invalidn[ýy]\s+dôchodc|invalidit[ay]|onkologick[éeýá]|psychiatrick[éeýá])/giu;
  if ((m = healthSocialRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("art9")) {
    seenTypesInDoc.add("art9");
    const ctxStart = Math.max(0, m.index - 35);
    const ctxEnd = Math.min(cleanText.length, m.index + 85);
    incidents.push({
      id: crypto.randomUUID(),
      severity: "critical",
      incidentType:
        "Osobitná kategória údajov – zdravotný stav / hmotná núdza (Čl. 9 GDPR)",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `Kontext v dokumente: „...${cleanText.slice(ctxStart, ctxEnd)}...“`,
      lawReference: `Čl. 9 ods. 1 Nariadenia GDPR${ongoingLawSuffix} (prísny zákaz zverejňovania údajov o zdraví a sociálnej núdzi)`,
      remediation:
        "Skontrolovať, či pri bode o zdravotnom stave, ZŤP, invalidite alebo sociálnej výpomoci nie je uvedené meno a adresa občana – meno nahradiť len iniciálami alebo číslom spisu.",
    });
  }

  // Ak ide o dokument spred 25. 5. 2018 v kritickom archívnom režime, ostatné bežné kontroly sa preskakujú!
  if (pre2018CriticalOnly) {
    return incidents;
  }

  // =====================================================================
  // B. KOMPLETNÉ KONTROLY OD 25. 05. 2018 (Nariadenie GDPR + zákon č. 18/2018 Z. z.)
  // =====================================================================

  // 6. DÁTUM NARODENIA FYZICKEJ OSOBY
  const birthRegex =
    /\b(nar\.|naroden[ýáé]|dátum\s+narodenia)\s*[:.]?\s*(\d{1,2}\.\s*\d{1,2}\.\s*(?:19[2-9]\d|20[0-2]\d))\b/gi;
  while ((m = birthRegex.exec(cleanText)) !== null) {
    if (seenTypesInDoc.has("birth")) break;
    seenTypesInDoc.add("birth");
    incidents.push({
      id: crypto.randomUUID(),
      severity: "high",
      incidentType: "Zverejnený dátum narodenia fyzickej osoby",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `Nájdený osobný údaj v texte: „${m[1]} ${maskSensitiveValue(m[2])}“`,
      lawReference:
        "Čl. 5 ods. 1 písm. c) GDPR (zásada minimalizácie údajov, účinné od 25. 5. 2018)",
      remediation:
        "V zverejnených zmluvách, uzneseniach a zápisniciach OZ odstrániť dátum narodenia fyzickej osoby (zákon č. 211/2000 Z. z. nevyžaduje zverejnenie dátumu narodenia).",
    });
  }

  // 7. ÚPLNÁ ADRESA TRVALÉHO POBYTU OBČANA (mimo zmlúv podľa § 5a zákona č. 211/2000 Z. z.)
  const isProhibitedAddressDoc =
    /(zapisnic|zápisnic|uznesen|petíci|petici|sťažnos|staznos|žiados|ziados|dotáci|dotaci|prezenčn|prezencn|zoznam|štipendi|príspevok)/i.test(
      `${documentName} ${documentUrl} ${pageUrl}`
    ) ||
    (sourceType === "HTML stránka" &&
      !/(zmluv|kontakt|o-obci|obecny-urad|starost)/i.test(`${documentName} ${documentUrl}`));

  if (isProhibitedAddressDoc && !seenTypesInDoc.has("address_in_minutes")) {
    const bytomMatch = cleanText.match(
      /\b(trvale\s+bytom|bytom|trval[ýy]\s+pobyt)\s*[:.]?\s*([A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž.\-\s]{2,32}\s+(?:č\.\s*)?\d{1,4}(?:\/\d{1,4})?)/
    );
    if (bytomMatch) {
      seenTypesInDoc.add("address_in_minutes");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "high",
        incidentType:
          "Zverejnená presná adresa trvalého pobytu fyzickej osoby (mimo výnimky § 5a)",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Nájdené v dokumente: „${bytomMatch[1]} ${maskSensitiveValue(bytomMatch[2])}“`,
        lawReference:
          "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – metodika ÚOOÚ SR k zverejňovaniu zápisníc, uznesení OZ a žiadostí)",
        remediation:
          "V zverejnených zápisniciach, uzneseniach OZ, žiadostiach či petíciách neuvádzať plnú adresu trvalého pobytu s číslom domu fyzickej osoby (postačuje meno a priezvisko, príp. obec).",
      });
    }
  }

  // 8. SÚKROMNÝ E-MAIL FYZICKEJ OSOBY – NEPODNIKATEĽA (rozšírený zoznam freemailov)
  if (isDocOrFormal) {
    const freemailRegex =
      /\b([a-zA-Z0-9._%+-]+@(?:gmail\.com|azet\.sk|centrum\.sk|zoznam\.sk|pobox\.sk|post\.sk|seznam\.cz|outlook\.com|hotmail\.com|icloud\.com|yahoo\.com|orangemail\.sk|inmail\.sk|stonline\.sk))\b/gi;
    while ((m = freemailRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("freemail")) {
      const mail = m[1];
      const localCtx = cleanText.slice(
        Math.max(0, m.index - 220),
        Math.min(cleanText.length, m.index + 220)
      );
      const isInstitutionalOrSupplierPrefix =
        /^(obec|ou|urad|podatelna|starosta|starostka|kulturnydom|kniznica|matrika|skola|zs|ms|dhz|farnost|info|obchod|objednavky|faktury|servis|predaj|office|kontakt)/i.test(
          mail
        );
      if (isInstitutionalOrSupplierPrefix || isLegalEntityOrInstitutionalContext(localCtx)) {
        continue;
      }

      seenTypesInDoc.add("freemail");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "medium",
        incidentType: "Súkromný e-mail fyzickej osoby – nepodnikateľa v zverejnenom dokumente",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Zverejnený súkromný e-mail občana: ${maskSensitiveValue(
          mail.split("@")[0]
        )}@${mail.split("@")[1]}`,
        lawReference:
          "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – minimalizácia kontaktných údajov FO; kontaktné údaje firiem s IČO podľa Recitálu 14 GDPR sú vyňaté)",
        remediation:
          "V zverejnenej zmluve, žiadosti alebo zápisnici OZ anonymizovať súkromný e-mail fyzickej osoby – nepodnikateľa.",
      });
    }

    // 9. SÚKROMNÉ TELEFÓNNE ČÍSLO FO – NEPODNIKATEĽA (slovenské mobily 09xx / +421 9xx)
    const phoneRegex = /\b((?:\+421|00421|0)\s*9\d{2}[\s.\-/]?\d{3}[\s.\-/]?\d{3})\b/g;
    while ((m = phoneRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("phone_fo")) {
      const phone = m[1];
      const localCtx = cleanText.slice(
        Math.max(0, m.index - 180),
        Math.min(cleanText.length, m.index + 160)
      );
      const isOfficialOrCompany =
        isLegalEntityOrInstitutionalContext(localCtx) ||
        /\b(starost[ayk]|prednost|kontrol[óo]r|referent|matrik|stavebn[ýy]|hasič|dpo|zodpovedn[áa]\s+osoba|kontakt\s+na\s+úrad|sekretariát|úradné\s+hodiny|poruch|havarijn|pohotovos|dispečing|zber\s+odpadu|kancelári)\b/i.test(
          localCtx
        );
      if (isOfficialOrCompany) continue;

      const hasPrivateCitizenCue =
        /\b(tel\.?|mobil|telefon|č\.\s*t\.|nájomc[au]|žiadateľ|sťažovateľ|občan|kupujúc[ei]|predávajúc[ei]|r\.\s*č\.|bytom)\b/i.test(
          localCtx
        );
      if (!hasPrivateCitizenCue) continue;

      seenTypesInDoc.add("phone_fo");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "medium",
        incidentType: "Súkromné telefónne číslo fyzickej osoby v zverejnenom dokumente",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Zverejnené telefónne číslo FO: ${maskSensitiveValue(phone.replace(/\s+/g, ""))}`,
        lawReference:
          "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – ochrana súkromného kontaktu občana; oficiálne kontakty úradu a firiem s IČO sú vylúčené)",
        remediation:
          "Overiť, či ide o súkromný mobil občana (nie verejný kontakt obce/dodávateľa), a v zverejnenej zmluve, žiadosti alebo zápisnici ho trvalo anonymizovať.",
      });
    }

    // 10. EVIDENČNÉ ČÍSLO VOZIDLA (EČV / ŠPZ) FYZICKEJ OSOBY
    const ecvRegex = /(?<![\p{L}\p{N}])(?:EČV|ECV|ŠPZ|SPZ)\s*[:.]?\s*([A-Z]{2}[-\s]?\d{3}[A-Z]{2})(?![\p{L}\p{N}])/giu;
    while ((m = ecvRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("ecv")) {
      const plate = m[1];
      const localCtx = cleanText.slice(
        Math.max(0, m.index - 140),
        Math.min(cleanText.length, m.index + 140)
      );
      if (/\b(hasič|dhz|obecn[ée]\s+vozidlo|traktor|komunáln|služobn[ée]\s+vozidlo)\b/i.test(localCtx)) {
        continue;
      }
      seenTypesInDoc.add("ecv");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "medium",
        incidentType: "Zverejnené evidenčné číslo vozidla (EČV / ŠPZ) fyzickej osoby",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Nájdené EČV v dokumente: ${maskSensitiveValue(plate)}`,
        lawReference:
          "Čl. 4 ods. 1 a čl. 5 ods. 1 písm. c) GDPR (EČV je osobný údaj podľa stanoviska ÚOOÚ SR od 25. 5. 2018)",
        remediation:
          "Anonymizovať EČV/ŠPZ vozidla patriaceho fyzickej osobe v zverejnených zápisniciach, sťažnostiach alebo žiadostiach o parkovanie.",
      });
    }

    // 11. ZOZNAM DAŇOVÝCH DLŽNÍKOV FO POD ZÁKONNÝ LIMIT 160 € (§ 52 Daňového poriadku)
    const isDebtorDoc = /(daňov[ýy]\w*\s+dlžn|zoznam\s+dlžn|neplatič)/i.test(
      `${documentName} ${documentUrl} ${cleanText.slice(0, 800)}`
    );
    if (isDebtorDoc && !seenTypesInDoc.has("debtor_under_160")) {
      const amountRe = /(\d{1,3}(?:[.,]\d{2})?)\s*(?:€|EUR)/g;
      let underLimitCount = 0;
      let sampleAmt = "";
      let am: RegExpExecArray | null;
      while ((am = amountRe.exec(cleanText)) !== null) {
        const val = parseFloat(am[1].replace(",", "."));
        if (Number.isFinite(val) && val > 0 && val <= 160) {
          underLimitCount++;
          if (!sampleAmt) sampleAmt = `${val.toFixed(2).replace(".", ",")} €`;
        }
      }
      if (underLimitCount > 0) {
        seenTypesInDoc.add("debtor_under_160");
        incidents.push({
          id: crypto.randomUUID(),
          severity: "high",
          incidentType:
            "Zoznam daňových dlžníkov obsahuje nedoplatky FO pod zákonný limit 160 €",
          documentDateLabel,
          pageUrl,
          documentUrl,
          documentName,
          sourceType,
          maskedSnippet: `Nájdených ${underLimitCount} súm pod limitom 160 € (napr. ${sampleAmt}) v zozname dlžníkov.`,
          lawReference:
            "§ 52 ods. 1 a 2 zákona č. 563/2009 Z. z. (Daňový poriadok) & čl. 5 ods. 1 písm. a) GDPR (od 25. 5. 2018)",
          remediation:
            "Obec smie zverejniť daňového dlžníka – fyzickú osobu len vtedy, ak úhrnná výška nedoplatku presahuje 160 €. Všetky položky FO do 160 € okamžite odstrániť!",
        });
      }
    }

    // 12. RODNÉ PRIEZVISKO / ÚDAJE O MALOLETÝCH V CITLIVOM KONTEXTE
    const sensitiveFamilyRegex =
      /(?<![\p{L}\p{N}])(rodné\s+priezvisko\s*[:.]?\s*[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž]{2,}|malolet[ýáé][a-z]*\s+(?:dieťa|žiak|syn|dcéra|osoba))/giu;
    if ((m = sensitiveFamilyRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("minor_family")) {
      seenTypesInDoc.add("minor_family");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "high",
        incidentType:
          "Zverejnené rodné priezvisko alebo citlivý kontext maloletého dieťaťa",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Nájdený citlivý údaj: „${maskSensitiveValue(m[1])}“`,
        lawReference:
          "Čl. 5 ods. 1 písm. c) a čl. 8 GDPR (zvýšená ochrana maloletých a minimalizácia údajov od 25. 5. 2018)",
        remediation:
          "Skontrolovať a odstrániť rodné priezvisko alebo identifikačné údaje maloletého dieťaťa zo zverejneného dokumentu.",
      });
    }

    // 13. TEXTOVÉ PDF / WORD DOKUMENT S VLOŽENÝM OBRÁZKOM (RIZIKO SKENU VLASTNORUČNÉHO PODPISU)
    if (
      hasEmbeddedImages &&
      sourceType !== "HTML stránka" &&
      /(zmluv|dohod|uznesen|zapisnic|zápisnic|prezenčn|prezencn|splnomocn)/i.test(
        `${documentName} ${documentUrl}`
      ) &&
      /(podpis|vlastnoručn|zmluvn[ée]\s+stran|prenajímateľ|nájomca)/i.test(cleanText) &&
      !seenTypesInDoc.has("embedded_sig_img")
    ) {
      seenTypesInDoc.add("embedded_sig_img");
      incidents.push({
        id: crypto.randomUUID(),
        severity: "medium",
        incidentType:
          "Textový dokument obsahuje vložený obrázok (overiť anonymizáciu vlastnoručných podpisov FO)",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet:
          "Dokument má textovú vrstvu aj vložené obrázky (napr. pečiatka/podpis). Odporúčame vizuálne skontrolovať, či nie je zverejnený vlastnoručný podpis fyzickej osoby.",
        lawReference:
          "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – metodika ÚOOÚ SR k zákazu zverejňovania vlastnoručných podpisov občanov)",
        remediation:
          "Otvoriť poslednú stranu dokumentu a ak obsahuje vložený obrázok vlastnoručného podpisu občana (nie len štatutára), podpis pred zverejnením odstrániť.",
      });
    }
  }

  return incidents;
}
