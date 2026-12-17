export type GdprSeverity = "critical" | "high" | "medium";

export interface GdprIncident {
  id: string;
  severity: GdprSeverity;
  incidentType: string;
  documentDateLabel: string; // napr. "13. 10. 2026" alebo "Rok 2024 (po 25. 5. 2018)"
  pageUrl: string;           // Na ktorej podstránke sa dokument alebo údaj našiel
  documentUrl: string;       // Priamy link na PDF dokument alebo HTML podstránku
  documentName: string;      // Názov súboru alebo podstránky
  sourceType: "HTML stránka" | "PDF dokument" | "Skenované PDF (obrázkový sken)";
  maskedSnippet: string;     // Ukážka nálezu (s maskovaním citlivých čísel)
  lawReference: string;      // Porušený článok GDPR / zákon č. 211/2000 Z. z. + dátum účinnosti
  remediation: string;       // Konkrétny krok na odstránenie incidentu
}

export interface GdprScanSummary {
  municipalityName: string;
  websiteUrl: string;
  scannedAt: string;
  gdprEffectiveCutoff: string; // "25. 05. 2018"
  pagesScanned: number;
  totalDocsFound: number;
  pdfsScanned: number;
  skippedPreGdprCount: number;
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

export function isBeforeGdprEffectiveDate(date: Date | null, year: number | null): boolean {
  if (date) {
    return date.getTime() < GDPR_EFFECTIVE_DATE_UTC.getTime();
  }
  if (year !== null) {
    return year < 2018;
  }
  return false;
}

export function formatDocDateLabel(date: Date | null, year: number | null): string {
  if (date) {
    return date.toLocaleDateString("sk-SK", { timeZone: "UTC" });
  }
  if (year !== null) {
    return `Rok ${year}`;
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
 * Analyzuje text dokumentu (zverejneného od 25. 5. 2018) a vyhľadáva skutočné porušenia GDPR
 */
export function detectGdprIncidentsInText(params: {
  text: string;
  pageUrl: string;
  documentUrl: string;
  documentName: string;
  documentDateLabel: string;
  sourceType: "HTML stránka" | "PDF dokument";
  hasFilledRectanglesOverText?: boolean;
}): GdprIncident[] {
  const {
    text,
    pageUrl,
    documentUrl,
    documentName,
    documentDateLabel,
    sourceType,
    hasFilledRectanglesOverText = false,
  } = params;

  const incidents: GdprIncident[] = [];
  const cleanText = text.replace(/\s+/g, " ").trim();
  if (cleanText.length < 15) return incidents;

  const seenTypesInDoc = new Set<string>();

  // 1. RODNÉ ČÍSLO FYZICKEJ OSOBY (overené cez modulo 11!)
  const rcRegex = /\b(\d{2}(?:0[1-9]|1[0-2]|2[1-9]|3[0-2]|5[1-9]|6[0-2]|7[1-9]|8[0-2])(?:0[1-9]|[12]\d|3[01])\s*\/\s*\d{3,4})\b/g;
  let m: RegExpExecArray | null;
  while ((m = rcRegex.exec(cleanText)) !== null) {
    const candidate = m[1];
    if (!isValidSlovakBirthNumber(candidate)) continue;

    // Dodatočná ochrana: ak je tesne pred tým "Zmluva č.", "Uznesenie č.", "VZN č.", "Spis č.", "Č. j."
    const before = cleanText.slice(Math.max(0, m.index - 25), m.index).toLowerCase();
    if (/(zmluv[ay]?\s*č|uzneseni[ea]\s*č|faktúr[ay]?\s*č|objednávk[ay]?\s*č|spis|č\.\s*j\.)\s*[:.]?\s*$/.test(before)) {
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
        : "Zverejnené rodné číslo fyzickej osoby",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `„...${snippet}...“ (RČ: ${maskSensitiveValue(candidate)})`,
      lawReference:
        "Čl. 5 ods. 1 písm. c) a čl. 6 GDPR (účinné od 25. 5. 2018) & § 5a ods. 13 zákona č. 211/2000 Z. z.",
      remediation:
        "Okamžite stiahnuť dokument z webu, trvalo odstrániť (vymazať, nie len graficky prekryť obdĺžnikom!) rodné číslo zo zdrojového dokumentu a zverejniť čisté PDF.",
    });
    seenTypesInDoc.add("rc");
    if (incidents.length >= 15) return incidents;
  }

  // 2. DÁTUM NARODENIA FYZICKEJ OSOBY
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
        "Čl. 5 ods. 1 písm. c) GDPR (zásada minimalizácie údajov, uplatňovaná od 25. 5. 2018)",
      remediation:
        "V zverejnených zmluvách, uzneseniach a zápisniciach OZ odstrániť dátum narodenia fyzickej osoby (zákon č. 211/2000 Z. z. pri zmluvách vyžaduje len meno, priezvisko a adresu trvalého pobytu, nie dátum narodenia).",
    });
  }

  // 3. ČÍSLO OBČIANSKEHO PREUKAZU (OP) ALEBO DOKLADU TOTOŽNOSTI
  const opRegex =
    /\b(č\.\s*OP|číslo\s*OP|občiansk[yý]\s*preukaz\s*(?:č\.|číslo)?)\s*[:.]?\s*([A-Z]{2}\s*\d{6})\b/gi;
  while ((m = opRegex.exec(cleanText)) !== null) {
    if (seenTypesInDoc.has("op")) break;
    seenTypesInDoc.add("op");
    incidents.push({
      id: crypto.randomUUID(),
      severity: "critical",
      incidentType: "Zverejnené číslo občianskeho preukazu (OP)",
      documentDateLabel,
      pageUrl,
      documentUrl,
      documentName,
      sourceType,
      maskedSnippet: `Nájdený identifikátor dokladu: „${m[1]} ${maskSensitiveValue(m[2])}“`,
      lawReference:
        "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018) & § 5a zákona č. 211/2000 Z. z.",
      remediation:
        "Číslo občianskeho preukazu nepatrí medzi povinne zverejňované údaje – dokument stiahnuť a údaj trvalo anonymizovať.",
    });
  }

  // 4. SÚKROMNÝ KONTAKT ALEBO SÚKROMNÝ IBAN OBČANA V ZMLUVÁCH / ZÁPISNICIACH / UZNESENIACH
  const isOfficialDoc =
    sourceType === "PDF dokument" ||
    /(zmluv|uznesen|zapisnic|zápisnic|žiados|ziados|byty|dlžní|dlzni|hrobov)/i.test(
      `${documentName} ${documentUrl}`
    );

  if (isOfficialDoc) {
    const freemailRegex =
      /\b([a-zA-Z0-9._%+-]+@(?:gmail\.com|azet\.sk|centrum\.sk|zoznam\.sk|pobox\.sk|post\.sk))\b/gi;
    while ((m = freemailRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("freemail")) {
      const mail = m[1];
      const localCtx = cleanText.slice(
        Math.max(0, m.index - 220),
        Math.min(cleanText.length, m.index + 220)
      );
      // Ignorovať oficiálne obecné/školské schránky a firemné e-maily právnických osôb / dodávateľov s IČO (Recitál 14 GDPR)
      const isInstitutionalOrSupplierPrefix =
        /^(obec|ou|urad|podatelna|starosta|kulturnydom|kniznica|matrika|skola|zs|ms|dhz|farnost|info|obchod|objednavky|faktury|servis|predaj)/i.test(
          mail
        );
      const isLegalEntityOrSupplierCtx =
        /\b(s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|iČo|ičo\s*[:.]?\s*\d{6,8}|dič\s*[:.]?\s*\d|ič\s*dph|dodávateľ|zhotoviteľ)\b/i.test(
          localCtx
        );

      if (!isInstitutionalOrSupplierPrefix && !isLegalEntityOrSupplierCtx) {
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
            "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – minimalizácia kontaktných údajov FO; kontaktné údaje firiem s IČO podľa Recitálu 14 GDPR sem nepatria)",
          remediation:
            "V zverejnenej zmluve, žiadosti alebo zápisnici OZ anonymizovať súkromný e-mail fyzickej osoby – nepodnikateľa.",
        });
      }
    }

    // 5. ÚPLNÁ ADRESA TRVALÉHO POBYTU OBČANA V ZÁPISNICIACH / UZNESENIACH OZ
    const isMinutesOrResolution = /(zapisnic|zápisnic|uznesen)/i.test(
      `${documentName} ${documentUrl} ${pageUrl}`
    );
    if (isMinutesOrResolution && !seenTypesInDoc.has("address_in_minutes")) {
      const bytomMatch = cleanText.match(
        /\b(trvale\s+bytom|bytom)\s+([A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž.\-\s]{2,30}\s+(?:č\.\s*)?\d{1,4}(?:\/\d{1,4})?)/
      );
      if (bytomMatch) {
        seenTypesInDoc.add("address_in_minutes");
        incidents.push({
          id: crypto.randomUUID(),
          severity: "high",
          incidentType:
            "Zverejnená presná adresa trvalého pobytu fyzickej osoby v zápisnici / uznesení OZ",
          documentDateLabel,
          pageUrl,
          documentUrl,
          documentName,
          sourceType,
          maskedSnippet: `Nájdené v zápisnici/uznesení: „${bytomMatch[1]} ${maskSensitiveValue(
            bytomMatch[2]
          )}“`,
          lawReference:
            "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018 – metodika ÚOOÚ SR k zverejňovaniu zápisníc OZ)",
          remediation:
            "V zverejnených zápisniciach a uzneseniach OZ neuvádzať plnú adresu trvalého pobytu s číslom domu fyzickej osoby (ak to výslovne nevyžaduje osobitný zákon pri prevode majetku obce).",
        });
      }
    }

    // 6. OSOBITNÉ KATEGÓRIE ÚDAJOV (ČL. 9 GDPR – ZDRAVIE, ZŤP, HMOTNÁ NÚDZA) V ZÁPISNICIACH / UZNESENIACH
    const healthSocialRegex =
      /\b(jednorazov[áú]\s+dávk[au]\s+v\s+hmotnej\s+núdzi|jednorazov[áú]\s+sociáln[au]\s+výpomoc|ťažk[éým]\s+zdravotn[ýým]\s+postihnut|preukaz\s+ZŤP|odpustenie\s+poplatku\s+zo\s+zdravotných)\b/gi;
    if ((m = healthSocialRegex.exec(cleanText)) !== null && !seenTypesInDoc.has("art9")) {
      seenTypesInDoc.add("art9");
      const ctxStart = Math.max(0, m.index - 35);
      const ctxEnd = Math.min(cleanText.length, m.index + 75);
      incidents.push({
        id: crypto.randomUUID(),
        severity: "critical",
        incidentType:
          "Údaje o zdravotnom stave / hmotnej núdzi v zverejnenom dokumente (Čl. 9 GDPR)",
        documentDateLabel,
        pageUrl,
        documentUrl,
        documentName,
        sourceType,
        maskedSnippet: `Kontext v dokumente: „...${cleanText.slice(ctxStart, ctxEnd)}...“`,
        lawReference:
          "Čl. 9 ods. 1 Nariadenia GDPR (zákaz zverejňovania osobitných kategórií osobných údajov, účinné od 25. 5. 2018)",
        remediation:
          "Overiť, či pri bode o sociálnej výpomoci / zdravotnom stave v zápisnici OZ nie je uvedené celé meno a adresa občana – nahradiť len iniciálami alebo číslom spisu.",
      });
    }
  }

  return incidents;
}
