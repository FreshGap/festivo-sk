/**
 * Klientsky (browser-safe) detektor osobných údajov pre slovenské obce a mestá.
 * Zosúladený s logikou src/lib/gdprScanner.ts, ale bez Node.js závislostí (crypto/fs).
 * Vracia PRESNÉ pozície [start, end) citlivej hodnoty pre nenávratné začiernenie.
 */

export type RedactionCategory =
  | "rc"
  | "op"
  | "pas_vp"
  | "iban_fo"
  | "birth_date"
  | "address"
  | "email_fo"
  | "phone_fo"
  | "ecv"
  | "art9"
  | "maiden_name";

export type RedactionSeverity = "critical" | "high" | "medium";

export type RedactionStyle = "blackout" | "label";

export interface RedactionMatch {
  id: string;
  category: RedactionCategory;
  label: string;
  severity: RedactionSeverity;
  start: number;
  end: number;
  rawValue: string;
  maskedValue: string;
  contextSnippet: string;
  lawReference: string;
  defaultSelected: boolean;
}

const SEVERITY_RANK: Record<RedactionSeverity, number> = {
  critical: 3,
  high: 2,
  medium: 1,
};

export function maskSensitiveValue(val: string): string {
  const clean = String(val || "").trim();
  if (clean.length <= 4) return "****";
  return clean.slice(0, Math.min(6, Math.floor(clean.length / 2))) + "****";
}

function makeSnippet(text: string, start: number, end: number, rawValue: string): string {
  const ctxStart = Math.max(0, start - 32);
  const ctxEnd = Math.min(text.length, end + 32);
  const prefix = text.slice(ctxStart, start);
  const suffix = text.slice(end, ctxEnd);
  return `${ctxStart > 0 ? "..." : ""}${prefix}${maskSensitiveValue(rawValue)}${suffix}${ctxEnd < text.length ? "..." : ""}`
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Matematická validácia slovenského rodného čísla (modulo 11 + historická výnimka 1954-1985).
 */
export function isValidSlovakBirthNumber(rawRc: string): boolean {
  const cleaned = rawRc.replace(/\s+/g, "");
  const m = cleaned.match(/^(\d{2})(\d{2})(\d{2})\/(\d{3,4})$/);
  if (!m) return false;

  const yy = parseInt(m[1], 10);
  let mm = parseInt(m[2], 10);
  const dd = parseInt(m[3], 10);
  const ext = m[4];

  if (mm > 70) mm -= 70;
  else if (mm > 50) mm -= 50;
  else if (mm > 20) mm -= 20;

  if (mm < 1 || mm > 12) return false;
  if (dd < 1 || dd > 31) return false;

  // 9-miestne RČ boli len do 31. 12. 1953
  if (ext.length === 3) {
    return yy <= 53 && ext !== "000";
  }

  const fullDigits = `${m[1]}${m[2]}${m[3]}${ext}`;
  const num = parseInt(fullDigits, 10);
  if (num % 11 === 0) return true;

  if (yy >= 54 && yy <= 85 && ext.endsWith("0")) {
    const first9 = parseInt(fullDigits.slice(0, 9), 10);
    if (first9 % 11 === 10) return true;
  }

  return false;
}

/**
 * Overenie, či okolie (Recitál 14 GDPR) jednoznačne označuje obec, štát alebo právnickú osobu.
 */
export function isLegalEntityOrInstitutionalContext(contextText: string): boolean {
  return /(?<![\p{L}\p{N}])(s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|v\.\s*o\.\s*s\.|k\.\s*s\.|j\.\s*s\.\s*a\.|štátna\s+pokladnica|statna\s+pokladnica|obecný\s+úrad|obecny\s+urad|mestský\s+úrad|mestsky\s+urad|účet\s+obce|ucet\s+obce|účet\s+mesta|ucet\s+mesta|i[čc]o\s*[:.]?\s*\d{6,8}|di[čc]\s*[:.]?\s*\d{8,10}|i[čc]\s*dph\s*[:.]?\s*sk\d{10}|obchodn[ýy]\s+register|vložk[ay]\s+č|zhotoviteľ|zhotovitel|banka\s+obce|farnosť|farnost|zš\s+s\s+mš|materská\s+škola|základná\s+škola|dobrovoľný\s+hasičský)(?![\p{L}\p{N}])/iu.test(
    contextText
  );
}

function isMunicipalityOrCompanyIban(
  fullText: string,
  matchIndex: number,
  matchLen: number
): boolean {
  const before = fullText.slice(Math.max(0, matchIndex - 220), matchIndex);
  const after = fullText.slice(
    matchIndex + matchLen,
    Math.min(fullText.length, matchIndex + matchLen + 120)
  );
  const local = `${before} ${after}`;

  // Najprv skontroluj úzke okolie priamo pred IBAN-om pre jasné znaky FO (nájomca/občan/RČ/bytom)
  const tightBefore = fullText.slice(Math.max(0, matchIndex - 140), matchIndex);
  const hasTightCitizenCue =
    /(?<![\p{L}\p{N}])(r\.\s*č\.|r\.\s*c\.|rodné\s+číslo|rodne\s+cislo|nar\.|naroden[ýá]|trvale\s+bytom|bytom|nájomc[au]|najomc[au]|zamestnanc[au]|kupujúc[ei]|kupujuc[ei]|žiadateľ|ziadatel|občan|obcan|občiansk|obciansk)(?![\p{L}\p{N}])/iu.test(
      tightBefore
    );

  // Ak je úzko pred IBAN-om firma / obec / Štátna pokladnica a nie je tam znak FO
  const hasTightEntityCue =
    /(?<![\p{L}\p{N}])(štátna\s+pokladnica|statna\s+pokladnica|spsrs[a-z]{3}|s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|v\.\s*o\.\s*s\.|k\.\s*s\.|i[čc]o\s*[:.]?\s*\d{6,8}|di[čc]\s*[:.]?\s*\d{8,10}|i[čc]\s*dph\s*[:.]?\s*sk|účet\s+(?:obce|mesta|dodávateľa|dodavatela|zhotoviteľa|zhotovitela)|bankov[ée]\s+spojenie\s+(?:obce|mesta|dodávateľa|dodavatela|zhotoviteľa|zhotovitela|poskytovateľa|poskytovatela)|obec\s+[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][\wáäčďéíĺľňóôŕšťúýž-]+,?\s+s[ií]dlo|mesto\s+[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][\wáäčďéíĺľňóôŕšťúýž-]+,?\s+s[ií]dlo)/iu.test(
      tightBefore
    );

  if (hasTightEntityCue && !hasTightCitizenCue) return true;
  if (hasTightCitizenCue) return false;

  if (
    /(?<![\p{L}\p{N}])(štátna\s+pokladnica|statna\s+pokladnica|spsrs[a-z]{3}|s\.\s*r\.\s*o\.|spol\.\s*s\s*r\.\s*o\.|a\.\s*s\.|i[čc]o\s*[:.]?\s*\d{6,8}|di[čc]\s*[:.]?\s*\d{8,10}|i[čc]\s*dph\s*[:.]?\s*sk|účet\s+(?:obce|mesta|dodávateľa|dodavatela|zhotoviteľa|zhotovitela))(?![\p{L}\p{N}])/iu.test(
      local
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Zruší prekrývajúce sa intervaly — uprednostní vyššiu závažnosť a dlhšiu zhodu.
 */
function deduplicateOverlaps(matches: RedactionMatch[]): RedactionMatch[] {
  const sorted = [...matches].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const kept: RedactionMatch[] = [];
  for (const item of sorted) {
    const overlaps = kept.some((k) => item.start < k.end && item.end > k.start);
    if (!overlaps) kept.push(item);
  }

  return kept.sort((a, b) => a.start - b.start);
}

/**
 * Nájde VŠETKY výskyty citlivých osobných údajov FO v zadanom texte (vrátane bezdiakritických tvarov).
 * Chráni oficiálne údaje obce, štátnej pokladnice a dodávateľov s IČO (s.r.o. / a.s.).
 */
export function detectRedactionTargets(
  text: string,
  idPrefix = "hit"
): RedactionMatch[] {
  if (!text || text.trim().length < 3) return [];

  const matches: RedactionMatch[] = [];
  let seq = 0;

  const pushMatch = (item: Omit<RedactionMatch, "id" | "maskedValue" | "contextSnippet">) => {
    if (item.end <= item.start || !item.rawValue.trim()) return;
    seq++;
    matches.push({
      ...item,
      id: `${idPrefix}-${item.category}-${seq}-${item.start}`,
      maskedValue: maskSensitiveValue(item.rawValue),
      contextSnippet: makeSnippet(text, item.start, item.end, item.rawValue),
    });
  };

  let m: RegExpExecArray | null;

  // 1. RODNÉ ČÍSLO FO (modulo 11 validácia eliminuje čísla zmlúv a uznesení!)
  const rcRegex =
    /\b(\d{2}(?:0[1-9]|1[0-2]|2[1-9]|3[0-2]|5[1-9]|6[0-2]|7[1-9]|8[0-2])(?:0[1-9]|[12]\d|3[01])\s*\/\s*\d{3,4})\b/g;
  while ((m = rcRegex.exec(text)) !== null) {
    const candidate = m[1];
    if (!isValidSlovakBirthNumber(candidate)) continue;

    const before = text.slice(Math.max(0, m.index - 32), m.index).toLowerCase();
    if (
      /(zmluv[ay]?\s*[čc]|uzneseni[ea]\s*[čc]|fakt[úu]r[ay]?\s*[čc]|objedn[áa]vk[ay]?\s*[čc]|spis|[čc]\.\s*j\.|vzn\s*[čc])\s*[:.]?\s*$/.test(
        before
      )
    ) {
      continue;
    }

    pushMatch({
      category: "rc",
      label: "Rodné číslo (RČ)",
      severity: "critical",
      start: m.index,
      end: m.index + candidate.length,
      rawValue: candidate,
      lawReference: "Čl. 5 ods. 1 písm. c) a čl. 6 GDPR & § 5a ods. 13 zák. č. 211/2000 Z. z.",
      defaultSelected: true,
    });
  }

  // 2. ČÍSLO OBČIANSKEHO PREUKAZU (OP)
  const opRegex =
    /(?<![\p{L}\p{N}])(?:[čc](?:[íi]slo|\.)?\s*(?:OP|ob[čc]ianskeho\s+preukazu|dokladu\s+toto[žz]nosti)|ob[čc]iansk[yý]\s+preukaz\s*(?:[čc]\.|[čc][íi]slo)?|OP\s*[čc]\.?)\s*[:.]?\s*([A-Z]{2}\s*\d{6}|\d{6,8})(?![\p{L}\p{N}])/giu;
  while ((m = opRegex.exec(text)) !== null) {
    const val = m[1];
    const valOffset = m[0].lastIndexOf(val);
    const start = m.index + valOffset;
    pushMatch({
      category: "op",
      label: "Číslo občianskeho preukazu (OP)",
      severity: "critical",
      start,
      end: start + val.length,
      rawValue: val,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR & § 5a zák. č. 211/2000 Z. z.",
      defaultSelected: true,
    });
  }

  // 3. ČÍSLO CESTOVNÉHO PASU / VODIČSKÉHO PREUKAZU
  const passportVpRegex =
    /(?<![\p{L}\p{N}])(?:[čc](?:[íi]slo|\.)?\s*(?:cestovn[ée]ho\s+pasu|pasu|vodi[čc]sk[ée]ho\s+preukazu|VP)|cestovn[ýy]\s+pas\s*(?:[čc]\.|[čc][íi]slo)?|vodi[čc]sk[ýy]\s+preukaz\s*(?:[čc]\.|[čc][íi]slo)?|pas\s*[čc]\.?|VP\s*[čc]\.?)\s*[:.]?\s*([A-Z]{1,2}\s*\d{6,8}|\d{7,9})(?![\p{L}\p{N}])/giu;
  while ((m = passportVpRegex.exec(text)) !== null) {
    const val = m[1];
    const valOffset = m[0].lastIndexOf(val);
    const start = m.index + valOffset;
    pushMatch({
      category: "pas_vp",
      label: "Číslo pasu / vodičského preukazu",
      severity: "critical",
      start,
      end: start + val.length,
      rawValue: val,
      lawReference: "Čl. 5 ods. 1 písm. c) a čl. 6 GDPR",
      defaultSelected: true,
    });
  }

  // 4. SÚKROMNÝ BANKOVÝ ÚČET (IBAN) FYZICKEJ OSOBY – NEPODNIKATEĽA
  const ibanRegex = /\b(SK\d{2}(?:\s*\d{4}){5})\b/gi;
  while ((m = ibanRegex.exec(text)) !== null) {
    const ibanRaw = m[1];
    if (isMunicipalityOrCompanyIban(text, m.index, ibanRaw.length)) {
      continue;
    }
    const ctxWide = text.slice(
      Math.max(0, m.index - 260),
      Math.min(text.length, m.index + 160)
    );
    const hasCitizenCue =
      /(?<![\p{L}\p{N}])(r\.\s*[čc]\.|rodn[ée]\s+[čc][íi]slo|nar\.|naroden[ýá]|trvale\s+bytom|bytom|n[áa]jomc[au]|kupuj[úu]c[ei]|zamestnanc[au]|[žz]iadate[ľl]|ob[čc]an|pr[íi]spevok|dot[áa]ci|vr[áa]tenie|[úu]hrada\s+na\s+[úu][čc]et|[čc]\.\s*[úu][čc]tu|iban|fyzick[áa]\s+osoba)(?![\p{L}\p{N}])/iu.test(
        ctxWide
      );
    if (!hasCitizenCue) continue;

    pushMatch({
      category: "iban_fo",
      label: "Súkromný bankový účet (IBAN FO)",
      severity: "critical",
      start: m.index,
      end: m.index + ibanRaw.length,
      rawValue: ibanRaw,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (účty obcí a s.r.o. sú vyňaté)",
      defaultSelected: true,
    });
  }

  // 5. DÁTUM NARODENIA FYZICKEJ OSOBY
  const birthRegex =
    /(?<![\p{L}\p{N}])(nar\.|naroden[ýáé]|d[áa]tum\s+narodenia)\s*[:.]?\s*(\d{1,2}\.\s*\d{1,2}\.\s*(?:19[2-9]\d|20[0-2]\d))(?![\p{L}\p{N}])/giu;
  while ((m = birthRegex.exec(text)) !== null) {
    const val = m[2];
    const valOffset = m[0].lastIndexOf(val);
    const start = m.index + valOffset;
    pushMatch({
      category: "birth_date",
      label: "Dátum narodenia FO",
      severity: "high",
      start,
      end: start + val.length,
      rawValue: val,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (minimalizácia údajov)",
      defaultSelected: true,
    });
  }

  // 6. PRESNÁ ADRESA TRVALÉHO POBYTU OBČANA (len hodnota adresy, štítok "bytom:" ostáva!)
  const addressRegex =
    /(?<![\p{L}\p{N}])(trvale\s+bytom|bytom|trval[ýy]\s+pobyt|adresa\s+trval[ée]ho\s+pobytu)\s*[:.]?\s*([A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][^\n;()]{4,80}?\d{1,4}(?:\/\d{1,4})?(?:,\s*\d{3}\s?\d{2}\s+[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽa-záäčďéíĺľňóôŕšťúýž.\s-]{2,30})?)/gu;
  while ((m = addressRegex.exec(text)) !== null) {
    const val = m[2].trim();
    if (!val) continue;
    const valOffset = m[0].lastIndexOf(val);
    const start = m.index + valOffset;
    // Neprekrývame s "sídlo" firmy/obce
    const beforeCtx = text.slice(Math.max(0, start - 25), start).toLowerCase();
    if (/s[ií]dlom?/.test(beforeCtx)) continue;
    pushMatch({
      category: "address",
      label: "Adresa trvalého pobytu FO",
      severity: "high",
      start,
      end: start + val.length,
      rawValue: val,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (odporúčanie ÚOOÚ SR)",
      defaultSelected: true,
    });
  }

  // 7. SÚKROMNÝ E-MAIL FYZICKEJ OSOBY (freemail domény)
  const freemailRegex =
    /\b([a-zA-Z0-9._%+-]+@(?:gmail\.com|azet\.sk|centrum\.sk|zoznam\.sk|pobox\.sk|post\.sk|seznam\.cz|outlook\.com|hotmail\.com|icloud\.com|yahoo\.com|orangemail\.sk|inmail\.sk|stonline\.sk))\b/gi;
  while ((m = freemailRegex.exec(text)) !== null) {
    const mail = m[1];
    const isInstitutionalPrefix =
      /^(obec|ou|urad|podatelna|starosta|starostka|kulturnydom|kniznica|matrika|skola|zs|ms|dhz|farnost|info|obchod|objednavky|faktury|servis|predaj|office|kontakt)/i.test(
        mail
      );
    if (isInstitutionalPrefix) continue;

    const tightCtx = text.slice(
      Math.max(0, m.index - 110),
      Math.min(text.length, m.index + mail.length + 60)
    );
    const hasCitizenCue =
      /(?<![\p{L}\p{N}])(r\.\s*[čc]\.|nar\.|bytom|trvale\s+bytom|n[áa]jomc[au]|kupuj[úu]c[ei]|[žz]iadate[ľl]|ob[čc]an|e-?mail|kontakt)(?![\p{L}\p{N}])/iu.test(
        tightCtx
      );
    if (isLegalEntityOrInstitutionalContext(tightCtx) && !hasCitizenCue) continue;

    pushMatch({
      category: "email_fo",
      label: "Súkromný e-mail FO",
      severity: "medium",
      start: m.index,
      end: m.index + mail.length,
      rawValue: mail,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (kontakty firiem s IČO sú vyňaté)",
      defaultSelected: true,
    });
  }

  // 8. SÚKROMNÉ TELEFÓNNE ČÍSLO FO (slovenské mobily 09xx / +421 9xx)
  const phoneRegex = /\b((?:\+421|00421|0)\s*9\d{2}[\s.\-/]?\d{3}[\s.\-/]?\d{3})\b/g;
  while ((m = phoneRegex.exec(text)) !== null) {
    const phone = m[1];
    const localCtx = text.slice(
      Math.max(0, m.index - 140),
      Math.min(text.length, m.index + phone.length + 80)
    );
    const isOfficialOrCompany =
      /\b(starost[ayk]|prednost|kontrol[óo]r|referent|matrik|stavebn[ýy]|hasi[čc]|dpo|zodpovedn[áa]\s+osoba|kontakt\s+na\s+[úu]rad|sekretari[áa]t|[úu]radn[ée]\s+hodiny|poruch|havarijn|pohotovos|dispe[čc]ing|zber\s+odpadu|kancel[áa]ri)\b/iu.test(
        localCtx
      );
    if (isOfficialOrCompany) continue;

    const hasCitizenCue =
      /(?<![\p{L}\p{N}])(tel\.?|mobil|telefon|[čc]\.\s*t\.|n[áa]jomc[au]|[žz]iadate[ľl]|s[ťt]a[žz]ovate[ľl]|ob[čc]an|kupuj[úu]c[ei]|pred[áa]vaj[úu]c[ei]|r\.\s*[čc]\.|bytom)(?![\p{L}\p{N}])/iu.test(
        localCtx
      );
    if (!hasCitizenCue) continue;

    // Ak je úzko pred číslom firma bez občianskeho kontextu
    const tightBefore = text.slice(Math.max(0, m.index - 110), m.index);
    if (
      isLegalEntityOrInstitutionalContext(tightBefore) &&
      !/(r\.\s*[čc]\.|bytom|nar\.|n[áa]jomc|kupuj[úu]c|[žz]iadate[ľl])/iu.test(tightBefore)
    ) {
      continue;
    }

    pushMatch({
      category: "phone_fo",
      label: "Súkromné telefónne číslo FO",
      severity: "medium",
      start: m.index,
      end: m.index + phone.length,
      rawValue: phone,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (oficiálne čísla úradu sú vyňaté)",
      defaultSelected: true,
    });
  }

  // 9. EČV / ŠPZ VOZIDLA FYZICKEJ OSOBY
  const ecvRegex =
    /(?<![\p{L}\p{N}])(?:E[ČC]V|ECV|[ŠS]PZ|SPZ)\s*[:.]?\s*([A-Z]{2}[-\s]?\d{3}[A-Z]{2})(?![\p{L}\p{N}])/giu;
  while ((m = ecvRegex.exec(text)) !== null) {
    const plate = m[1];
    const localCtx = text.slice(
      Math.max(0, m.index - 120),
      Math.min(text.length, m.index + m[0].length + 80)
    );
    if (/\b(hasi[čc]|dhz|obecn[ée]\s+vozidlo|traktor|komun[áa]ln|slu[žz]obn[ée]\s+vozidlo)\b/iu.test(localCtx)) {
      continue;
    }
    const valOffset = m[0].lastIndexOf(plate);
    const start = m.index + valOffset;
    pushMatch({
      category: "ecv",
      label: "EČV / ŠPZ vozidla FO",
      severity: "medium",
      start,
      end: start + plate.length,
      rawValue: plate,
      lawReference: "Čl. 4 ods. 1 a čl. 5 ods. 1 písm. c) GDPR",
      defaultSelected: true,
    });
  }

  // 10. OSOBITNÉ KATEGÓRIE ÚDAJOV (ČL. 9 GDPR)
  const healthRegex =
    /(?<![\p{L}\p{N}])(jednorazov[áaúu]\s+d[áa]vk[au]\s+v\s+hmotnej\s+n[úu]dzi|jednorazov[áaúu]\s+soci[áa]ln[au]\s+v[ýy]pomoc|[ťt]a[žz]k[éeym]+\s+zdravotn[ýym]+\s+postihnut[íiaéy]|preukaz\s+Z[ŤT]P|odpustenie\s+poplatku\s+zo\s+zdravotn[ýy]ch|lek[áa]rsk[aeéy]\s+(?:spr[áa]v[ay]|potvrdeni[ea]|n[áa]lez)|diagn[óo]z[auy]|invalidn[ýy]\s+d[ôo]chodc|onkologick[éeýáa]|psychiatrick[éeýáa])/giu;
  while ((m = healthRegex.exec(text)) !== null) {
    const val = m[1];
    pushMatch({
      category: "art9",
      label: "Osobitná kategória údajov (Čl. 9 GDPR)",
      severity: "critical",
      start: m.index,
      end: m.index + val.length,
      rawValue: val,
      lawReference: "Čl. 9 ods. 1 GDPR (zdravotný stav / hmotná núdza)",
      defaultSelected: true,
    });
  }

  // 11. RODNÉ PRIEZVISKO FO
  const maidenRegex =
    /(?<![\p{L}\p{N}])rodn[ée]\s+priezvisko\s*[:.]?\s*([A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ][a-záäčďéíĺľňóôŕšťúýž-]{2,})/giu;
  while ((m = maidenRegex.exec(text)) !== null) {
    const val = m[1];
    const valOffset = m[0].lastIndexOf(val);
    const start = m.index + valOffset;
    pushMatch({
      category: "maiden_name",
      label: "Rodné priezvisko FO",
      severity: "high",
      start,
      end: start + val.length,
      rawValue: val,
      lawReference: "Čl. 5 ods. 1 písm. c) GDPR (minimalizácia údajov)",
      defaultSelected: true,
    });
  }

  return deduplicateOverlaps(matches);
}

/**
 * Vygeneruje realistickú 2-stranovú ukážkovú obecnú zmluvu (syntetické falošné údaje!)
 * na okamžité otestovanie GDPR Anonymizátora bez nahrávania vlastného súboru.
 * Používa znaky plne podporované štandardným WinAnsi fontom (pdf-lib Helvetica).
 */
export async function createDemoPdfBytes(): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const page1 = doc.addPage([595.28, 841.89]);
  const page2 = doc.addPage([595.28, 841.89]);

  const drawText = (
    page: typeof page1,
    text: string,
    x: number,
    y: number,
    size = 10.5,
    isBold = false,
    color = rgb(0.08, 0.12, 0.2)
  ) => {
    page.drawText(text, { x, y, size, font: isBold ? bold : font, color });
  };

  // --- Strana 1 ---
  drawText(page1, "UKAZKOVY DOKUMENT - DEMO PRE FESTIVO GDPR ANONYMIZATOR", 50, 800, 8.5, true, rgb(0.05, 0.58, 0.53));
  drawText(page1, "NAJOMNA ZMLUVA c. 2026/0148", 50, 765, 16, true, rgb(0.07, 0.15, 0.35));
  drawText(page1, "uzavreta podla § 663 a nasl. Obcianskeho zakonnika (SYNTETICKE UDAJE)", 50, 745, 9.5, false, rgb(0.35, 0.4, 0.48));

  page1.drawLine({
    start: { x: 50, y: 732 },
    end: { x: 545, y: 732 },
    thickness: 1,
    color: rgb(0.8, 0.84, 0.89),
  });

  let y = 706;
  drawText(page1, "I. ZMLUVNE STRANY", 50, y, 11.5, true);
  y -= 24;
  drawText(page1, "1.1 Prenajimatel (obec - udaje obce sa NEANONYMIZUJU):", 50, y, 10.5, true);
  y -= 17;
  drawText(page1, "Obec Horna Ukazka, sidlo: Hlavna 12, 900 01 Horna Ukazka", 60, y, 10);
  y -= 15;
  drawText(page1, "ICO: 00304812 | DIC: 2021098765 | Statna pokladnica", 60, y, 10);
  y -= 15;
  drawText(page1, "Ucet obce IBAN: SK89 8180 0000 0070 0012 3456", 60, y, 10);
  y -= 15;
  drawText(page1, "Zastupena starostom obce | Tel: +421 905 111 222 | info@hornaukazka.sk", 60, y, 10);

  y -= 28;
  drawText(page1, "1.2 Najomca (fyzicka osoba - obcan, udaje sa MUSIA ANONYMIZOVAT):", 50, y, 10.5, true);
  y -= 17;
  drawText(page1, "Meno a priezvisko: Jozef Testovaci (rodne priezvisko: Novak)", 60, y, 10);
  y -= 15;
  drawText(page1, "Datum narodenia: 12. 05. 1982 | Rodne cislo: 820512/1232", 60, y, 10);
  y -= 15;
  drawText(page1, "OP c.: EA 482910 | Trvale bytom: Lipova 45/2, 900 01 Horna Ukazka", 60, y, 10);
  y -= 15;
  drawText(page1, "Sukromny ucet najomcu IBAN: SK12 0900 0000 0050 9876 5432", 60, y, 10);
  y -= 15;
  drawText(page1, "Mobil: 0911 234 567 | E-mail: jozef.testovaci@gmail.com", 60, y, 10);
  y -= 15;
  drawText(page1, "Vyhradene parkovacie miesto pre vozidlo ECV: BA 123XY", 60, y, 10);

  y -= 30;
  drawText(page1, "II. PREDMET NAJMU A ZDRAVOTNA/SOCIALNA POZNAMKA", 50, y, 11.5, true);
  y -= 20;
  drawText(page1, "Predmetom tejto zmluvy je prenajom obecneho bytu c. 4 na ulici Lipova.", 50, y, 10);
  y -= 15;
  drawText(page1, "Najomca poziadal o zlavu na zaklade dokladu: preukaz ZTP a lekarska sprava.", 50, y, 10);
  y -= 15;
  drawText(page1, "Poznamka: vsetky osobne udaje v tomto dokumente su vymyslene na testovanie.", 50, y, 10, false, rgb(0.35, 0.4, 0.48));

  y -= 30;
  drawText(page1, "III. TECHNICKY DODAVATEL (pravnicka osoba - NEANONYMIZUJE SA)", 50, y, 11.5, true);
  y -= 20;
  drawText(page1, "Zhotovitel udrzby: STAVBY UKAZKA s.r.o., ICO: 46789123, DIC: 2023456789", 60, y, 10);
  y -= 15;
  drawText(page1, "Bankove spojenie dodavatela IBAN: SK44 1100 0000 0029 4567 8901", 60, y, 10);

  drawText(page1, "Strana 1 / 2 - FESTIVO.SK GDPR Anonymizator DEMO", 50, 42, 8.5, false, rgb(0.45, 0.5, 0.58));

  // --- Strana 2 ---
  drawText(page2, "NAJOMNA ZMLUVA c. 2026/0148 - POKRACOVANIE", 50, 795, 11, true, rgb(0.07, 0.15, 0.35));
  drawText(page2, "IV. ZAVARECNE USTANOVENIA A PODPISY", 50, 755, 11.5, true);
  drawText(page2, "Zmluva nadobuda ucinnost dnom nasledujucim po dni jej zverejnenia.", 50, 730, 10);
  drawText(page2, "Tip: Pouzite nastroj 'Cierny stetec' v hornej liste a potiahnutim mysi", 50, 705, 10, true, rgb(0.05, 0.58, 0.53));
  drawText(page2, "zakryte vlastnorucny podpis obcana nizsie (napr. pri skenovanych zmluvach).", 50, 690, 10, false, rgb(0.05, 0.58, 0.53));

  drawText(page2, "V Hornej Ukazke, dna 01. 01. 2027", 50, 640, 10);

  // Rámčeky pre podpisy
  page2.drawRectangle({
    x: 50,
    y: 520,
    width: 220,
    height: 85,
    borderColor: rgb(0.75, 0.8, 0.86),
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  });
  drawText(page2, "Za prenajimatela (Obec):", 62, 588, 9.5, true);
  drawText(page2, "[Peciatka a podpis starostu]", 62, 545, 9, false, rgb(0.45, 0.5, 0.58));

  page2.drawRectangle({
    x: 310,
    y: 520,
    width: 235,
    height: 85,
    borderColor: rgb(0.75, 0.8, 0.86),
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  });
  drawText(page2, "Za najomcu (fyzicka osoba):", 322, 588, 9.5, true);
  // Simulovaný vlastnoručný podpis čiarami
  page2.drawLine({ start: { x: 335, y: 552 }, end: { x: 380, y: 568 }, thickness: 1.8, color: rgb(0.1, 0.2, 0.65) });
  page2.drawLine({ start: { x: 380, y: 568 }, end: { x: 405, y: 546 }, thickness: 1.8, color: rgb(0.1, 0.2, 0.65) });
  page2.drawLine({ start: { x: 405, y: 546 }, end: { x: 475, y: 562 }, thickness: 1.8, color: rgb(0.1, 0.2, 0.65) });
  drawText(page2, "Jozef Testovaci (zakryte stetcom)", 322, 528, 8.2, false, rgb(0.75, 0.15, 0.15));

  drawText(page2, "Strana 2 / 2 - FESTIVO.SK GDPR Anonymizator DEMO", 50, 42, 8.5, false, rgb(0.45, 0.5, 0.58));

  return await doc.save();
}
