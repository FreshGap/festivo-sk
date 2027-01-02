/**
 * Centralizovaná konfigurácia cenníka a pravidiel pre FESTIVO GDPR Anonymizátor.
 * Model: Ročný technický rok (spúšťa sa od 1. prihlásenia obce, napr. 11. 3. -> 10. 3. nasledujúceho roka).
 * Bez ukladania dokumentov aj názvov súborov (strict Zero-PII / Zero-Retention).
 */

export interface AnonymizerPlanConfig {
  planName: string;
  annualPriceEur: number;
  annualLimit: number;
  extraPackDocs: number;
  extraPackPriceEur: number;
  allowOverage: boolean;
  expiryNoticeDaysBefore: number;
  maxUploadSizeMb: number;
  maxPdfPages: number;
}

export const DEFAULT_ANONYMIZER_PLAN: AnonymizerPlanConfig = {
  planName: "Ročný balík (60 € / rok)",
  annualPriceEur: 60,
  annualLimit: 100,
  extraPackDocs: 20,
  extraPackPriceEur: 12,
  allowOverage: false,
  expiryNoticeDaysBefore: 31, // upozornenie 1 mesiac pred koncom technického roka
  maxUploadSizeMb: 25,
  maxPdfPages: 60,
};

export function formatEur(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${num.toFixed(num % 1 === 0 ? 0 : 2).replace(".", ",")} €`;
}

export function formatDateSkShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("sk-SK", {
      timeZone: "Europe/Bratislava",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

/**
 * Vypočíta koniec technického roka: štart + 1 kalendárny rok - 1 deň (21:59:59.999 UTC).
 * V pásme Europe/Bratislava (CET UTC+1 / CEST UTC+2) to vždy zobrazí presne 10. 03. 2028
 * pri štarte 11. 03. 2027 a bezpečne zvláda aj prestupný rok (29. 02. 2028 -> 28. 02. 2029).
 */
export function computeTechnicalYearEndIso(startDate: Date): string {
  const year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth();
  const day = startDate.getUTCDate();

  // JS pre 29. 02. neprestupného roka samo posunie na 01. 03., takže deň predtým je presne 28. 02.
  const anniversaryUtcMidnight = Date.UTC(year + 1, month, day, 0, 0, 0, 0);
  // -2 hodiny - 1 ms = 21:59:59.999 UTC predchádzajúceho dňa (vždy rovnaký dátum v CET aj CEST!)
  return new Date(anniversaryUtcMidnight - 2 * 60 * 60 * 1000 - 1).toISOString();
}

export function formatPlanShortSummary(
  plan: Pick<
    AnonymizerPlanConfig,
    "annualPriceEur" | "annualLimit" | "extraPackDocs" | "extraPackPriceEur"
  > = DEFAULT_ANONYMIZER_PLAN
): string {
  return `${formatEur(plan.annualPriceEur)} / rok za ${plan.annualLimit} dokumentov (+${formatEur(plan.extraPackPriceEur)} za každých ďalších ${plan.extraPackDocs} dokumentov)`;
}
