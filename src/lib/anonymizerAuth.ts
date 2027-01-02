import crypto from "crypto";
import { NextRequest } from "next/server";

export const MUNI_SESSION_COOKIE = "festivo_muni_session";
const MUNI_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function getMuniSigningSecret(): string {
  return (
    (process.env.JWT_SECRET || "").trim() ||
    (process.env.FESTIVO_ADMIN_PASSWORD || "").trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim() ||
    "festivo-muni-dev-secret-change-in-prod"
  );
}

/**
 * Vygeneruje čitateľný prístupový kód pre obec (bez mätúcich znakov 0/O, 1/I/L).
 * Formát: FST-XXXX-XXXX
 */
export function generateReadableAccessCode(): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    chars += alphabet[bytes[i] % alphabet.length];
  }
  return `FST-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function normalizeAccessCode(raw: string): string {
  return String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
}

export function hashAccessCode(plainCode: string): string {
  const normalized = normalizeAccessCode(plainCode);
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(normalized, salt, 64).toString("hex");
  return `scrypt:${salt}:${key}`;
}

export function verifyAccessCode(plainCode: string, storedHash: string): boolean {
  const normalized = normalizeAccessCode(plainCode);
  const parts = String(storedHash || "").split(":");
  if (!normalized || parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(normalized, salt, 64);
    const storedBuf = Buffer.from(keyHex, "hex");
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function createMunicipalitySessionToken(accountId: string): string {
  const secret = getMuniSigningSecret();
  const expiresAt = String(Date.now() + MUNI_SESSION_TTL_MS);
  const payload = `muni.${accountId}.${expiresAt}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifyMunicipalitySessionToken(
  token: string | undefined
): { valid: boolean; accountId: string | null } {
  if (!token) return { valid: false, accountId: null };
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "muni") {
    return { valid: false, accountId: null };
  }
  const [, accountId, expiresAt, sigHex] = parts;
  if (!accountId || !expiresAt || !sigHex) return { valid: false, accountId: null };

  const expNum = Number(expiresAt);
  if (!Number.isFinite(expNum) || expNum <= Date.now()) {
    return { valid: false, accountId: null };
  }

  const secret = getMuniSigningSecret();
  const payload = `muni.${accountId}.${expiresAt}`;
  const expectedHex = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  if (sigHex.length !== expectedHex.length) {
    return { valid: false, accountId: null };
  }

  try {
    const ok = crypto.timingSafeEqual(
      Buffer.from(sigHex, "hex"),
      Buffer.from(expectedHex, "hex")
    );
    return { valid: ok, accountId: ok ? accountId : null };
  } catch {
    return { valid: false, accountId: null };
  }
}

export function getAuthenticatedMunicipalityId(req: NextRequest): string | null {
  const token = req.cookies.get(MUNI_SESSION_COOKIE)?.value;
  const res = verifyMunicipalitySessionToken(token);
  return res.valid ? res.accountId : null;
}

export function getMuniSessionCookieOptions() {
  return {
    name: MUNI_SESSION_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(MUNI_SESSION_TTL_MS / 1000),
  };
}
