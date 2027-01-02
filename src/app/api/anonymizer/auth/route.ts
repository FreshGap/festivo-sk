import { NextRequest, NextResponse } from "next/server";
import {
  MUNI_SESSION_COOKIE,
  createMunicipalitySessionToken,
  getAuthenticatedMunicipalityId,
  getMuniSessionCookieOptions,
  verifyAccessCode,
} from "@/lib/anonymizerAuth";
import {
  activateTechnicalYearOnFirstLogin,
  findAccountByEmail,
  getAccountQuotaSummary,
} from "@/lib/anonymizerStore";
import { isValidEmail } from "@/lib/security";

export async function GET(req: NextRequest) {
  try {
    const accountId = getAuthenticatedMunicipalityId(req);
    if (!accountId) {
      return NextResponse.json({ authenticated: false });
    }

    const { account, quota, recentUsage, backend } = await getAccountQuotaSummary(accountId);

    if (!account || !account.is_active || !quota) {
      const res = NextResponse.json({ authenticated: false });
      res.cookies.delete(MUNI_SESSION_COOKIE);
      return res;
    }

    return NextResponse.json({
      authenticated: true,
      account,
      quota,
      recentUsage,
      backend,
    });
  } catch (err) {
    console.error("[AnonymizerAuth GET] error:", err);
    return NextResponse.json({ authenticated: false });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "").trim().toLowerCase();
    const accessCode = String(body?.accessCode || "").trim();

    if (!isValidEmail(email) || !accessCode) {
      return NextResponse.json(
        { ok: false, error: "Zadajte platný e-mail obce a prístupový kód." },
        { status: 400 }
      );
    }

    const { account } = await findAccountByEmail(email);
    if (!account || !verifyAccessCode(accessCode, account.access_code_hash)) {
      return NextResponse.json(
        { ok: false, error: "Nesprávny e-mail obce alebo prístupový kód." },
        { status: 401 }
      );
    }

    if (!account.is_active) {
      return NextResponse.json(
        {
          ok: false,
          error: "Účet pre vašu obec je momentálne pozastavený. Kontaktujte info@festivo.sk.",
        },
        { status: 403 }
      );
    }

    // Automatické spustenie technického roka (napr. 11. 03. -> 10. 03. nasledujúceho roka) pri 1. prihlásení
    if (account.awaiting_first_login || !account.subscription_started_at) {
      await activateTechnicalYearOnFirstLogin(account.id);
    }

    const { account: publicAccount, quota, recentUsage, backend } =
      await getAccountQuotaSummary(account.id);

    const token = createMunicipalitySessionToken(account.id);
    const cookieOpts = getMuniSessionCookieOptions();
    const res = NextResponse.json({
      ok: true,
      authenticated: true,
      account: publicAccount,
      quota,
      recentUsage,
      backend,
    });
    res.cookies.set(cookieOpts.name, token, cookieOpts);
    return res;
  } catch (err) {
    console.error("[AnonymizerAuth POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Prihlásenie sa nepodarilo. Skúste to znova." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.set(MUNI_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
