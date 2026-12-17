import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { saveFestivoJsonItem, loadFestivoJsonList } from "@/lib/festivoStorage";
import { escapeHtml, isValidEmail } from "@/lib/security";
import { requireStudioAuth } from "@/lib/studioAuth";

const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      audienceType = "obec",
      organizationName,
      domainOrIco = "",
      contactName = "",
      contactEmail,
      contactPhone = "",
      inquiryType = "ai_control",
      selectedServices = [],
      estimatedPriceEur = 0,
      procurementMode = "priama_objednavka",
      notes = "",
      honeypot = "",
    } = body;

    // Antispam honeypot
    if (honeypot) {
      return NextResponse.json({ success: true, dbSaved: false });
    }

    const cleanOrg = String(organizationName || "").trim().slice(0, 200);
    const cleanEmail = String(contactEmail || "").trim().slice(0, 200);

    if (!cleanOrg || !isValidEmail(cleanEmail)) {
      return NextResponse.json(
        { error: "Vyplňte názov obce a platný kontaktný e-mail." },
        { status: 400 }
      );
    }

    const numericPrice = Math.max(0, Number(estimatedPriceEur) || 0);

    const record = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      audience_type: audienceType === "firma" ? "firma" : "obec",
      organization_name: cleanOrg,
      domain_or_ico: String(domainOrIco || "").trim().slice(0, 200),
      contact_name: String(contactName || "").trim().slice(0, 200),
      contact_email: cleanEmail,
      contact_phone: String(contactPhone || "").trim().slice(0, 60),
      inquiry_type: String(inquiryType || "ai_control").slice(0, 60),
      selected_services: Array.isArray(selectedServices)
        ? selectedServices.slice(0, 20).map((s) => String(s).slice(0, 200))
        : [],
      estimated_price_eur: numericPrice,
      procurement_mode: procurementMode,
      notes: String(notes || "").trim().slice(0, 3000),
      status: "novy",
    };

    const { savedToSupabase } = await saveFestivoJsonItem("festivo_leads.json", record);

    if (resend) {
      try {
        const safeOrg = escapeHtml(record.organization_name);
        const safeContact = escapeHtml(record.contact_name);
        const safeDomain = escapeHtml(record.domain_or_ico || "neuvedené");
        const safeNotes = escapeHtml(record.notes);

        await resend.emails.send({
          from:
            (process.env.FESTIVO_RESEND_FROM || "").trim() ||
            "Festivo.sk Systém <onboarding@resend.dev>",
          to: [cleanEmail],
          replyTo: "info@festivo.sk",
          subject: `Potvrdenie prijatia objednávky / dopytu – FESTIVO.SK (${record.organization_name})`,
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
              <h2 style="color: #0f172a; margin-top: 0;">Ďakujeme za Vašu požiadavku na FESTIVO.SK</h2>
              <p style="color: #334155; line-height: 1.6;">
                Dobrý deň${safeContact ? ` (${safeContact})` : ""},<br/>
                zaevidovali sme požiadavku pre <strong>${safeOrg}</strong> (${safeDomain}).
              </p>
              <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0; font-size: 14px; line-height: 1.6;">
                <strong>Hodnota objednávky / konfigurácie:</strong> ${
                  numericPrice > 0
                    ? `${numericPrice} € (konečná cena – nie sme platcom DPH)`
                    : "Podľa individuálnej špecifikácie"
                }<br/>
                <strong>Režim obstarávania:</strong> ${
                  procurementMode === "priama_objednavka"
                    ? "Priama objednávka / Zákazka malého rozsahu (§ 1 ods. 14 ZVO)"
                    : "Zákazka malého rozsahu do 50 000 € bez DPH (§ 1 ods. 14 ZVO)"
                }
                ${safeNotes ? `<br/><br/><strong>Špecifikácia:</strong><br/><pre style="white-space:pre-wrap;font-family:sans-serif;margin:4px 0 0 0;">${safeNotes}</pre>` : ""}
              </div>
              <p style="color: #475569; font-size: 13px;">
                Náš tím so skúsenosťami z obecnej samosprávy a účtovníctva verejnej správy spracuje Vašu požiadavku v dohodnutej lehote.
              </p>
            </div>
          `,
        });
      } catch (emailErr) {
        console.warn("Resend email warning:", emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      dbSaved: savedToSupabase,
      message: "Požiadavka bola úspešne uložená do systému Festivo.sk.",
    });
  } catch (err: unknown) {
    console.error("Lead API error:", err);
    return NextResponse.json(
      { error: "Nastala chyba pri spracovaní požiadavky." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  const { items, source } = await loadFestivoJsonList("festivo_leads.json");
  return NextResponse.json({ leads: items, source });
}
