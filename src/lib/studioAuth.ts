import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { loadFestivoJsonObject, saveFestivoJsonObject } from "./festivoStorage";
import { hashRecoveryCode, verifyTotpCode } from "./totp";

export const STUDIO_SESSION_COOKIE = "festivo_studio_session";
const SECURITY_STORAGE_KEY = "festivo_studio_security.json";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface StudioSecurityConfig {
  passwordHash: string | null; // "scrypt:<saltHex>:<keyHex>"
  passwordUpdatedAt: string | null;
  totpEnabled: boolean;
  totpEncryptedSecret: string | null;
  totpPendingEncryptedSecret: string | null;
  totpEnabledAt: string | null;
  recoveryCodeHashes: string[];
}

const DEFAULT_SECURITY_CONFIG: StudioSecurityConfig = {
  passwordHash: null,
  passwordUpdatedAt: null,
  totpEnabled: false,
  totpEncryptedSecret: null,
  totpPendingEncryptedSecret: null,
  totpEnabledAt: null,
  recoveryCodeHashes: [],
};

function getAdminPassword(): string {
  return (process.env.FESTIVO_ADMIN_PASSWORD || "").trim();
}

function getSigningSecret(): string {
  return (
    (process.env.JWT_SECRET || "").trim() ||
    (process.env.FESTIVO_ADMIN_PASSWORD || "").trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim()
  );
}

function getAuthCipherKey(): Buffer {
  const seed =
    (process.env.SMTP_CREDENTIALS_KEY || "").trim() ||
    getSigningSecret() ||
    "festivo-auth-fallback-key";
  return crypto.createHash("sha256").update(seed, "utf8").digest();
}

export function encryptAuthSecret(plain: string): string {
  const clean = String(plain || "").trim();
  if (!clean) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAuthCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptAuthSecret(payload: string | null | undefined): string {
  const raw = String(payload || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("v1:")) return raw;
  const parts = raw.split(":");
  if (parts.length !== 4) return "";
  try {
    const [, ivHex, tagHex, encHex] = parts;
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getAuthCipherKey(),
      Buffer.from(ivHex, "hex")
    );
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(encHex, "hex")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

export function hashAdminPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(String(plain), salt, 64).toString("hex");
  return `scrypt:${salt}:${key}`;
}

export function verifyPasswordHash(plain: string, stored: string): boolean {
  const parts = String(stored || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(String(plain), salt, 64);
    const storedBuf = Buffer.from(keyHex, "hex");
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export async function loadStudioSecurityConfig(): Promise<StudioSecurityConfig> {
  const { data } = await loadFestivoJsonObject<StudioSecurityConfig>(
    SECURITY_STORAGE_KEY,
    DEFAULT_SECURITY_CONFIG
  );
  return {
    ...DEFAULT_SECURITY_CONFIG,
    ...(data || {}),
    recoveryCodeHashes: Array.isArray(data?.recoveryCodeHashes)
      ? data.recoveryCodeHashes
      : [],
  };
}

export async function saveStudioSecurityConfig(cfg: StudioSecurityConfig): Promise<void> {
  await saveFestivoJsonObject(SECURITY_STORAGE_KEY, cfg);
}

export function isStudioAuthConfigured(): boolean {
  return getAdminPassword().length >= 4 && getSigningSecret().length >= 8;
}

export function verifyAdminPassword(input: string): boolean {
  const configured = getAdminPassword();
  const candidate = String(input || "").trim();
  if (!configured || !candidate) return false;

  const hashA = crypto.createHash("sha256").update(configured, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(candidate, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function verifyStudioPasswordAsync(input: string): Promise<{
  valid: boolean;
  config: StudioSecurityConfig;
}> {
  const candidate = String(input || "").trim();
  const config = await loadStudioSecurityConfig();
  if (!candidate) return { valid: false, config };

  if (config.passwordHash) {
    return {
      valid: verifyPasswordHash(candidate, config.passwordHash),
      config,
    };
  }

  return {
    valid: verifyAdminPassword(candidate),
    config,
  };
}

export function createTwoFactorChallengeToken(): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("FESTIVO_ADMIN_PASSWORD alebo JWT_SECRET nie je nastavený.");
  }
  const expiresAt = String(Date.now() + CHALLENGE_TTL_MS);
  const sig = crypto.createHmac("sha256", secret).update(`2fa:${expiresAt}`).digest("hex");
  return `2fa.${expiresAt}.${sig}`;
}

export function verifyTwoFactorChallengeToken(token: string | undefined): boolean {
  const secret = getSigningSecret();
  if (!token || !secret) return false;

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "2fa") return false;

  const [, expiresAt, sigHex] = parts;
  const expNum = Number(expiresAt);
  if (!Number.isFinite(expNum) || expNum <= Date.now()) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(`2fa:${expiresAt}`)
    .digest("hex");
  if (sigHex.length !== expectedHex.length) return false;

  try {
    return crypto.timingSafeEqual(Buffer.from(sigHex, "hex"), Buffer.from(expectedHex, "hex"));
  } catch {
    return false;
  }
}

export async function verifyTwoFactorCodeAndConsume(
  code: string,
  config: StudioSecurityConfig
): Promise<{
  valid: boolean;
  usedRecoveryCode?: boolean;
  remainingRecoveryCodes?: number;
}> {
  const secret = decryptAuthSecret(config.totpEncryptedSecret);
  if (!secret) return { valid: false };

  if (verifyTotpCode(secret, code, 1)) {
    return {
      valid: true,
      usedRecoveryCode: false,
      remainingRecoveryCodes: config.recoveryCodeHashes.length,
    };
  }

  const candidateHash = hashRecoveryCode(code);
  if (candidateHash && config.recoveryCodeHashes.includes(candidateHash)) {
    config.recoveryCodeHashes = config.recoveryCodeHashes.filter((h) => h !== candidateHash);
    await saveStudioSecurityConfig(config);
    return {
      valid: true,
      usedRecoveryCode: true,
      remainingRecoveryCodes: config.recoveryCodeHashes.length,
    };
  }

  return { valid: false };
}

export function createStudioSessionToken(): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("FESTIVO_ADMIN_PASSWORD alebo JWT_SECRET nie je nastavený.");
  }
  const expiresAt = String(Date.now() + SESSION_TTL_MS);
  const sig = crypto.createHmac("sha256", secret).update(expiresAt).digest("hex");
  return `${expiresAt}.${sig}`;
}

export function verifyStudioSessionToken(token: string | undefined): boolean {
  const secret = getSigningSecret();
  if (!token || !secret) return false;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;

  const expiresAt = token.slice(0, dotIdx);
  const sigHex = token.slice(dotIdx + 1);
  const expNum = Number(expiresAt);
  if (!Number.isFinite(expNum) || expNum <= Date.now()) return false;

  const expectedHex = crypto.createHmac("sha256", secret).update(expiresAt).digest("hex");
  if (sigHex.length !== expectedHex.length) return false;

  try {
    return crypto.timingSafeEqual(Buffer.from(sigHex, "hex"), Buffer.from(expectedHex, "hex"));
  } catch {
    return false;
  }
}

export function isStudioAuthenticated(req: NextRequest): boolean {
  if (!isStudioAuthConfigured()) return false;
  const token = req.cookies.get(STUDIO_SESSION_COOKIE)?.value;
  return verifyStudioSessionToken(token);
}

export function requireStudioAuth(req: NextRequest): NextResponse | null {
  if (isStudioAuthenticated(req)) return null;
  return NextResponse.json(
    {
      ok: false,
      error: "Neautorizovaný prístup. Prihláste sa do Interného AI Štúdia.",
    },
    { status: 401 }
  );
}
