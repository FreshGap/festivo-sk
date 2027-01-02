import { NextRequest, NextResponse } from "next/server";
import { requireStudioAuth } from "@/lib/studioAuth";
import {
  addExtraDocumentPack,
  checkAndNotifyExpiringAnonymizerAccounts,
  createMunicipalityAccount,
  deleteMunicipalityAccount,
  listAccountsWithUsage,
  renewAnnualSubscription,
  updateMunicipalityAccount,
} from "@/lib/anonymizerStore";
import { DEFAULT_ANONYMIZER_PLAN, formatEur } from "@/lib/anonymizerConfig";
import { sendOutboundFestivoEmail } from "@/lib/festivoOutreach";
import { escapeHtml, isValidEmail } from "@/lib/security";

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { items, backend, backendReason } = await listAccountsWithUsage();

    const activeAccountsCount = items.filter((i) => i.account.is_active).length;
    const expiringSoonCount = items.filter(
      (i) => i.account.is_active && (i.quota.isExpiringSoon || i.quota.isExpired)
    ).length;
    const totalDocsInCycles = items.reduce((sum, i) => sum + i.quota.totalUsedInCycle, 0);
    const totalExtraPacksSold = items.reduce(
      (sum, i) => sum + i.quota.extraPacksCountCycle,
      0
    );
    const totalAnnualRevenueEur = Number(
      items
        .filter((i) => i.account.is_active)
        .reduce((sum, i) => sum + i.quota.annualPriceEur, 0)
        .toFixed(2)
    );
    const totalExtraPacksRevenueEur = Number(
      items
        .reduce((sum, i) => sum + i.quota.extraPacksCountCycle * i.quota.extraPackPriceEur, 0)
        .toFixed(2)
    );
    const totalRevenueEur = Number(
      (totalAnnualRevenueEur + totalExtraPacksRevenueEur).toFixed(2)
    );

    return NextResponse.json({
      ok: true,
      backend,
      backendReason,
      summary: {
        totalAccountsCount: items.length,
        activeAccountsCount,
        expiringSoonCount,
        totalDocsInCycles,
        totalExtraPacksSold,
        totalAnnualRevenueEur,
        totalExtraPacksRevenueEur,
        totalRevenueEur,
      },
      items,
      defaultPlan: DEFAULT_ANONYMIZER_PLAN,
    });
  } catch (err) {
    console.error("[AnonymizerAdmin GET] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nepodarilo sa načítať účty obcí." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await req.json().catch(() => ({}));
    const municipalityName = String(body?.municipalityName || "").trim();
    const ico = String(body?.ico || "").trim();
    const contactEmail = String(body?.contactEmail || "").trim().toLowerCase();
    const accessCode = String(body?.accessCode || "").trim();
    const sendWelcomeEmail = Boolean(body?.sendWelcomeEmail);

    if (!municipalityName || !isValidEmail(contactEmail)) {
      return NextResponse.json(
        { ok: false, error: "Zadajte názov obce a platnú e-mailovú adresu." },
        { status: 400 }
      );
    }

    const created = await createMunicipalityAccount({
      municipalityName,
      ico,
      contactEmail,
      accessCode: accessCode || undefined,
      planName: String(body?.planName || DEFAULT_ANONYMIZER_PLAN.planName),
      annualPriceEur:
        body?.annualPriceEur !== undefined
          ? Number(body.annualPriceEur)
          : DEFAULT_ANONYMIZER_PLAN.annualPriceEur,
      annualLimit:
        body?.annualLimit !== undefined
          ? Number(body.annualLimit)
          : DEFAULT_ANONYMIZER_PLAN.annualLimit,
      extraPackDocs:
        body?.extraPackDocs !== undefined
          ? Number(body.extraPackDocs)
          : DEFAULT_ANONYMIZER_PLAN.extraPackDocs,
      extraPackPriceEur:
        body?.extraPackPriceEur !== undefined
          ? Number(body.extraPackPriceEur)
          : DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur,
      allowOverage:
        body?.allowOverage !== undefined
          ? Boolean(body.allowOverage)
          : DEFAULT_ANONYMIZER_PLAN.allowOverage,
      purchasedExtraCredits: Number(body?.purchasedExtraCredits || 0),
      notes: String(body?.notes || ""),
    });

    if (!created.ok || !created.account || !created.plainAccessCode) {
      return NextResponse.json(
        { ok: false, error: created.error || "Účet sa nepodarilo vytvoriť." },
        { status: 400 }
      );
    }

    let welcomeEmailSent = false;
    let welcomeEmailError: string | undefined;

    if (sendWelcomeEmail) {
      try {
        const loginUrl = "https://festivo.sk/anonymizator";
        const safeName = escapeHtml(created.account.municipality_name);
        const safeEmail = escapeHtml(created.account.contact_email);
        const safeCode = escapeHtml(created.plainAccessCode);
        const planText = `${formatEur(created.account.annual_price_eur)} / technický rok za ${created.account.annual_limit} dokumentov (+${formatEur(created.account.extra_pack_price_eur)} za každých ďalších ${created.account.extra_pack_docs} dokumentov)`;

        const text = [
          `Dobrý deň,`,
          `aktivovali sme prístup pre ${created.account.municipality_name} do služby FESTIVO GDPR Anonymizátor (PDF & DOCX).`,
          ``,
          `Prihlasovací odkaz: ${loginUrl}`,
          `E-mail obce: ${created.account.contact_email}`,
          `Prístupový kód: ${created.plainAccessCode}`,
          ``,
          `Balík: ${planText}.`,
          `Technický rok (365 dní) sa automaticky spustí v deň vášho prvého prihlásenia.`,
          `Bezpečnosť (Zero Retention / Zero-PII): Dokumenty, ich obsah ani názvy súborov sa nikdy neodosielajú na server – celé spracovanie prebieha výhradne vo vašom prehliadači.`,
          ``,
          `V prípade otázok nás kontaktujte na info@festivo.sk.`,
          `Tím FESTIVO.SK`,
        ].join("\n");

        const html = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
            <h2 style="margin-top: 0; color: #1e3a8a;">Prístup do FESTIVO GDPR Anonymizátora je pripravený</h2>
            <p style="line-height: 1.6; color: #334155;">
              Dobrý deň,<br/>
              vytvorili sme samostatný účet pre <strong>${safeName}</strong> na bezpečnú anonymizáciu zmlúv, uznesení a zápisníc (PDF & DOCX) pred zverejnením.
            </p>
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; margin: 18px 0; font-size: 14px; line-height: 1.7;">
              <div><strong>Odkaz na nástroj:</strong> <a href="${loginUrl}" style="color: #0d9488; font-weight: bold;">${loginUrl}</a></div>
              <div><strong>E-mail obce:</strong> ${safeEmail}</div>
              <div><strong>Prístupový kód:</strong> <code style="background: #e2e8f0; padding: 3px 8px; border-radius: 6px; font-weight: bold; font-size: 15px;">${safeCode}</code></div>
              <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 12px 0;" />
              <div><strong>Balík:</strong> ${escapeHtml(planText)}</div>
              <div style="color: #475569; font-size: 13px;">Ročné obdobie (technický rok) sa začne počítať automaticky od vášho prvého prihlásenia.</div>
            </div>
            <p style="font-size: 13px; color: #475569; line-height: 1.5;">
              <strong>Prísne Zero-PII & Zero Retention:</strong> Vaše dokumenty, osobné údaje ani názvy súborov sa nikdy neodosielajú ani neukladajú na naše servery – celé spracovanie prebieha priamo vo vašom prehliadači.
            </p>
          </div>
        `;

        await sendOutboundFestivoEmail({
          to: created.account.contact_email,
          subject: `Prístup do FESTIVO GDPR Anonymizátora – ${created.account.municipality_name}`,
          text,
          html,
          replyToOverride: "info@festivo.sk",
        });
        welcomeEmailSent = true;
      } catch (mailErr) {
        welcomeEmailError = mailErr instanceof Error ? mailErr.message : String(mailErr);
      }
    }

    return NextResponse.json({
      ok: true,
      account: created.account,
      plainAccessCode: created.plainAccessCode,
      backend: created.backend,
      welcomeEmailSent,
      welcomeEmailError,
    });
  } catch (err) {
    console.error("[AnonymizerAdmin POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nastala chyba pri vytváraní účtu obce." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await req.json().catch(() => ({}));

    if (body?.action === "check_expiring") {
      const checkRes = await checkAndNotifyExpiringAnonymizerAccounts(true);
      return NextResponse.json({ ok: true, ...checkRes });
    }

    const id = String(body?.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Chýba ID účtu obce." }, { status: 400 });
    }

    if (body?.action === "add_pack") {
      const res = await addExtraDocumentPack(id);
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      return NextResponse.json({ ok: true, account: res.account });
    }

    if (body?.action === "renew_year") {
      const res = await renewAnnualSubscription(id);
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
      }
      return NextResponse.json({ ok: true, account: res.account });
    }

    const updated = await updateMunicipalityAccount(id, {
      municipalityName: body?.municipalityName,
      ico: body?.ico,
      planName: body?.planName,
      annualPriceEur: body?.annualPriceEur,
      annualLimit: body?.annualLimit,
      extraPackDocs: body?.extraPackDocs,
      extraPackPriceEur: body?.extraPackPriceEur,
      purchasedExtraCredits: body?.purchasedExtraCredits,
      allowOverage: body?.allowOverage,
      isActive: body?.isActive,
      notes: body?.notes,
      resetAccessCode: Boolean(body?.resetAccessCode),
    });

    if (!updated.ok) {
      return NextResponse.json(
        { ok: false, error: updated.error || "Účet sa nepodarilo upraviť." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      account: updated.account,
      newPlainAccessCode: updated.newPlainAccessCode,
      backend: updated.backend,
    });
  } catch (err) {
    console.error("[AnonymizerAdmin PATCH] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nastala chyba pri úprave účtu obce." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const id = String(req.nextUrl.searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Chýba ID účtu obce." }, { status: 400 });
    }

    const res = await deleteMunicipalityAccount(id);
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error || "Účet sa nepodarilo vymazať." },
        { status: 400 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[AnonymizerAdmin DELETE] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nastala chyba pri mazaní účtu obce." },
      { status: 500 }
    );
  }
}
