/**
 * Bezpečnostné utility pre FESTIVO.SK (Ochrana proti XSS, SSRF a neplatným vstupom)
 */

export function escapeHtml(unsafe: string): string {
  return String(unsafe || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/**
 * Ochrana proti SSRF (Server-Side Request Forgery) pri skenovaní webov obcí.
 * Povoľuje výhradne verejné HTTP/HTTPS domény a blokuje lokálne/privátne IP adresy.
 */
export function validatePublicTargetUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
} {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { valid: false, normalizedUrl: "", error: "Zadajte platnú URL adresu webu obce." };
  }

  const trimmed = rawUrl.trim();
  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return { valid: false, normalizedUrl: "", error: "Neplatný formát URL adresy." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, normalizedUrl: "", error: "Povolené sú iba protokoly HTTP a HTTPS." };
  }

  const host = parsed.hostname.toLowerCase();

  // Blokovanie localhost, interných hostov a privátnych IP rozsahov (SSRF ochrana)
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    !host.includes(".")
  ) {
    return {
      valid: false,
      normalizedUrl: "",
      error: "Skenovanie lokálnych a interných adries je z bezpečnostných dôvodov blokované.",
    };
  }

  // Kontrola IPv4 privátnych rozsahov (127.x, 10.x, 192.168.x, 169.254.x, 172.16-31.x)
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return {
        valid: false,
        normalizedUrl: "",
        error: "Skenovanie privátnych IP adries je zakázané.",
      };
    }
  }

  return { valid: true, normalizedUrl: parsed.href };
}
