import { NextRequest, NextResponse } from "next/server";
import { saveFestivoJsonItem, loadFestivoJsonList } from "@/lib/festivoStorage";
import { sendOutboundFestivoEmail } from "@/lib/festivoOutreach";
import { escapeHtml, isValidEmail } from "@/lib/security";
import { requireStudioAuth } from "@/lib/studioAuth";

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

    // Odoslanie potvrdenia zákazníkovi a notifikácie na info@festivo.sk cez Zoho Mail SMTP
    try {
      const safeOrg = escapeHtml(record.organization_name);
      const safeContact = escapeHtml(record.contact_name);
      const safeDomain = escapeHtml(record.domain_or_ico || "neuvedené");
      const safeNotes = escapeHtml(record.notes);

      const priceText =
        numericPrice > 0
          ? `${numericPrice} € (konečná cena – nie sme platcom DPH)`
          : "Podľa individuálnej špecifikácie";
      const modeText =
        procurementMode === "priama_objednavka"
          ? "Priama objednávka / Zákazka malého rozsahu (§ 1 ods. 14 ZVO)"
          : "Zákazka malého rozsahu do 50 000 € bez DPH (§ 1 ods. 14 ZVO)";

      const confirmText = [
        `Dobrý deň${record.contact_name ? ` (${record.contact_name})` : ""},`,
        `zaevidovali sme požiadavku pre ${record.organization_name} (${record.domain_or_ico || "neuvedené"}).`,
        "",
        `Hodnota objednávky / konfigurácie: ${priceText}`,
        `Režim obstarávania: ${modeText}`,
        record.notes ? `\nŠpecifikácia:\n${record.notes}` : "",
        "",
        "Náš tím so skúsenosťami z obecnej samosprávy a účtovníctva verejnej správy spracuje Vašu požiadavku a ozve sa Vám v krátkom čase.",
        "",
        "S úctou,\nTím FESTIVO.SK\ninfo@festivo.sk • https://festivo.sk",
      ]
        .filter((line) => line !== undefined)
        .join("\n");

      const confirmHtml = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="color: #0f172a; margin-top: 0;">Ďakujeme za Vašu požiadavku na FESTIVO.SK</h2>
          <p style="color: #334155; line-height: 1.6;">
            Dobrý deň${safeContact ? ` (${safeContact})` : ""},<br/>
            zaevidovali sme požiadavku pre <strong>${safeOrg}</strong> (${safeDomain}).
          </p>
          <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0; font-size: 14px; line-height: 1.6;">
            <strong>Hodnota objednávky / konfigurácie:</strong> ${priceText}<br/>
            <strong>Režim obstarávania:</strong> ${modeText}
            ${safeNotes ? `<br/><br/><strong>Špecifikácia:</strong><br/><pre style="white-space:pre-wrap;font-family:sans-serif;margin:4px 0 0 0;">${safeNotes}</pre>` : ""}
          </div>
          <p style="color: #475569; font-size: 13px;">
            Náš tím so skúsenosťami z obecnej samosprávy a účtovníctva verejnej správy spracuje Vašu požiadavku a ozve sa Vám v krátkom čase.
          </p>
        </div>
      `;

      await sendOutboundFestivoEmail({
        to: cleanEmail,
        subject: `Potvrdenie prijatia objednávky / dopytu – FESTIVO.SK (${record.organization_name})`,
        text: confirmText,
        html: confirmHtml,
        replyToOverride: "info@festivo.sk",
      });

      if (cleanEmail.toLowerCase() !== "info@festivo.sk") {
        const notifyText = [
          `Nový dopyt / objednávka z webu FESTIVO.SK`,
          `Obec / Subjekt: ${record.organization_name}`,
          `Doména / IČO: ${record.domain_or_ico || "neuvedené"}`,
          `Kontakt: ${record.contact_name || "neuvedené"}`,
          `E-mail: ${cleanEmail}`,
          `Telefón: ${record.contact_phone || "neuvedené"}`,
          `Typ dopytu: ${record.inquiry_type}`,
          `Odhadovaná suma: ${priceText}`,
          `Režim obstarávania: ${modeText}`,
          record.notes ? `\nPoznámky / Špecifikácia:\n${record.notes}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        await sendOutboundFestivoEmail({
          to: "info@festivo.sk",
          subject: `[Nový dopyt z webu] ${record.organization_name} (${priceText})`,
          text: notifyText,
          replyToOverride: cleanEmail,
        });
      }
    } catch (emailErr) {
      console.warn("Zoho SMTP confirmation warning:", emailErr);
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
