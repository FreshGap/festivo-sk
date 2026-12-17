import { NextRequest, NextResponse } from "next/server";
import {
  STUDIO_SESSION_COOKIE,
  createStudioSessionToken,
  createTwoFactorChallengeToken,
  isStudioAuthConfigured,
  isStudioAuthenticated,
  loadStudioSecurityConfig,
  verifyStudioPasswordAsync,
  verifyTwoFactorChallengeToken,
  verifyTwoFactorCodeAndConsume,
} from "@/lib/studioAuth";

export const dynamic = "force-dynamic";

function setSessionCookie(res: NextResponse) {
  const token = createStudioSessionToken();
  res.cookies.set(STUDIO_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function GET(req: NextRequest) {
  const cfg = await loadStudioSecurityConfig();
  return NextResponse.json({
    authenticated: isStudioAuthenticated(req),
    configured: isStudioAuthConfigured(),
    totpEnabled: Boolean(cfg.totpEnabled),
  });
}

export async function POST(req: NextRequest) {
  if (!isStudioAuthConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "V prostredí servera chýba premenná FESTIVO_ADMIN_PASSWORD.",
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();

    // Krok 2: Overenie 2FA kódu (TOTP alebo záložný kód)
    if (body?.challengeToken) {
      const challengeOk = verifyTwoFactorChallengeToken(String(body.challengeToken));
      if (!challengeOk) {
        return NextResponse.json(
          {
            ok: false,
            error: "Platnosť prihlasovacieho kroku vypršala. Zadajte heslo znova.",
          },
          { status: 401 }
        );
      }

      const config = await loadStudioSecurityConfig();
      const totpRes = await verifyTwoFactorCodeAndConsume(
        String(body?.totpCode || ""),
        config
      );

      if (!totpRes.valid) {
        return NextResponse.json(
          { ok: false, error: "Neplatný 6-miestny 2FA kód (alebo záložný kód)." },
          { status: 401 }
        );
      }

      const res = NextResponse.json({
        ok: true,
        usedRecoveryCode: Boolean(totpRes.usedRecoveryCode),
        remainingRecoveryCodes: totpRes.remainingRecoveryCodes ?? 0,
      });
      setSessionCookie(res);
      return res;
    }

    // Krok 1: Overenie hesla
    const password = String(body?.password || "");
    const { valid, config } = await verifyStudioPasswordAsync(password);

    if (!valid) {
      return NextResponse.json(
        { ok: false, error: "Nesprávne heslo do Interného AI Štúdia." },
        { status: 401 }
      );
    }

    if (config.totpEnabled && config.totpEncryptedSecret) {
      return NextResponse.json({
        ok: false,
        requires2FA: true,
        challengeToken: createTwoFactorChallengeToken(),
      });
    }

    const res = NextResponse.json({ ok: true });
    setSessionCookie(res);
    return res;
  } catch {
    return NextResponse.json({ ok: false, error: "Neplatná požiadavka." }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(STUDIO_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
