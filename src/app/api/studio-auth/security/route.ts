import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import {
  decryptAuthSecret,
  encryptAuthSecret,
  hashAdminPassword,
  loadStudioSecurityConfig,
  requireStudioAuth,
  saveStudioSecurityConfig,
  verifyStudioPasswordAsync,
  verifyTwoFactorCodeAndConsume,
} from "@/lib/studioAuth";
import {
  buildOtpAuthUri,
  generateBase32Secret,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyTotpCode,
} from "@/lib/totp";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  const cfg = await loadStudioSecurityConfig();
  return NextResponse.json({
    ok: true,
    passwordSource: cfg.passwordHash ? "studio" : "env",
    passwordUpdatedAt: cfg.passwordUpdatedAt,
    totpEnabled: Boolean(cfg.totpEnabled),
    totpEnabledAt: cfg.totpEnabledAt,
    remainingRecoveryCodes: cfg.recoveryCodeHashes.length,
  });
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "CHANGE_PASSWORD") {
      const currentPassword = String(body?.currentPassword || "");
      const newPassword = String(body?.newPassword || "").trim();

      if (newPassword.length < 8) {
        return NextResponse.json(
          { ok: false, error: "Nové heslo musí mať aspoň 8 znakov." },
          { status: 400 }
        );
      }

      const { valid, config } = await verifyStudioPasswordAsync(currentPassword);
      if (!valid) {
        return NextResponse.json(
          { ok: false, error: "Súčasné heslo nie je správne." },
          { status: 400 }
        );
      }

      config.passwordHash = hashAdminPassword(newPassword);
      config.passwordUpdatedAt = new Date().toISOString();
      await saveStudioSecurityConfig(config);

      return NextResponse.json({
        ok: true,
        message: "Heslo do Interného AI Štúdia bolo úspešne zmenené.",
        passwordSource: "studio",
        passwordUpdatedAt: config.passwordUpdatedAt,
      });
    }

    if (action === "START_2FA_SETUP") {
      const config = await loadStudioSecurityConfig();
      const secret = generateBase32Secret(20);
      config.totpPendingEncryptedSecret = encryptAuthSecret(secret);
      await saveStudioSecurityConfig(config);

      const otpauthUri = buildOtpAuthUri({
        issuer: "Festivo.sk",
        account: "Admin Studio",
        secret,
      });
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 2,
      });

      return NextResponse.json({
        ok: true,
        qrDataUrl,
        manualSecret: secret,
      });
    }

    if (action === "CONFIRM_2FA_SETUP") {
      const code = String(body?.code || "");
      const config = await loadStudioSecurityConfig();
      const pendingSecret = decryptAuthSecret(config.totpPendingEncryptedSecret);

      if (!pendingSecret) {
        return NextResponse.json(
          { ok: false, error: "Najprv vygenerujte QR kód pre nastavenie 2FA." },
          { status: 400 }
        );
      }

      if (!verifyTotpCode(pendingSecret, code, 1)) {
        return NextResponse.json(
          {
            ok: false,
            error: "Zadaný 6-miestny kód nesedí. Skontrolujte čas v telefóne a skúste znova.",
          },
          { status: 400 }
        );
      }

      const recoveryCodes = generateRecoveryCodes(8);
      config.totpEncryptedSecret = encryptAuthSecret(pendingSecret);
      config.totpPendingEncryptedSecret = null;
      config.totpEnabled = true;
      config.totpEnabledAt = new Date().toISOString();
      config.recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode).filter(Boolean);
      await saveStudioSecurityConfig(config);

      return NextResponse.json({
        ok: true,
        recoveryCodes,
        totpEnabled: true,
        totpEnabledAt: config.totpEnabledAt,
        remainingRecoveryCodes: recoveryCodes.length,
        message: "2FA bolo úspešne aktivované! Odložte si jednorazové záložné kódy.",
      });
    }

    if (action === "DISABLE_2FA") {
      const currentPassword = String(body?.currentPassword || "");
      const code = String(body?.code || "");

      const { valid, config } = await verifyStudioPasswordAsync(currentPassword);
      if (!valid) {
        return NextResponse.json(
          { ok: false, error: "Súčasné heslo nie je správne." },
          { status: 400 }
        );
      }

      if (config.totpEnabled && config.totpEncryptedSecret) {
        const totpRes = await verifyTwoFactorCodeAndConsume(code, config);
        if (!totpRes.valid) {
          return NextResponse.json(
            { ok: false, error: "Neplatný 6-miestny 2FA kód alebo záložný kód." },
            { status: 400 }
          );
        }
      }

      config.totpEnabled = false;
      config.totpEncryptedSecret = null;
      config.totpPendingEncryptedSecret = null;
      config.totpEnabledAt = null;
      config.recoveryCodeHashes = [];
      await saveStudioSecurityConfig(config);

      return NextResponse.json({
        ok: true,
        totpEnabled: false,
        message: "2FA overenie bolo vypnuté.",
      });
    }

    return NextResponse.json({ ok: false, error: "Neznáma akcia." }, { status: 400 });
  } catch {
    return NextResponse.json({ ok: false, error: "Chyba pri spracovaní požiadavky." }, { status: 400 });
  }
}
