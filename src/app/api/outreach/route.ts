import { NextRequest, NextResponse } from "next/server";
import {
  loadOutreachState,
  saveOutreachState,
  toSafeClientState,
  encryptSecret,
  verifyAndTestMailbox,
  importContactsIntoState,
  harvestMunicipalContactsFromUrls,
  runCampaignSendBatch,
  type MunicipalContact,
  type OutreachCampaign,
} from "@/lib/festivoOutreach";
import { isValidEmail } from "@/lib/security";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const state = await loadOutreachState();
    return NextResponse.json({ ok: true, state: toSafeClientState(state) });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chyba načítania kampaní." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "TEST_MAILBOX") {
      const res = await verifyAndTestMailbox({ testRecipient: body.testRecipient });
      return NextResponse.json(res);
    }

    if (action === "HARVEST_URLS") {
      const res = await harvestMunicipalContactsFromUrls(String(body.urlsText || ""));
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "SEND_BATCH") {
      const res = await runCampaignSendBatch({
        campaignId: body.campaignId,
        maxBatchSize: body.maxBatchSize ? Number(body.maxBatchSize) : undefined,
        forceIgnoreSchedule: Boolean(body.forceIgnoreSchedule),
      });
      return NextResponse.json(res);
    }

    const state = await loadOutreachState();

    if (action === "SAVE_SETTINGS") {
      const patch = body.settings || {};
      if (patch.activeCampaignId !== undefined) {
        state.settings.activeCampaignId = String(patch.activeCampaignId);
      }
      if (patch.dailyLimit !== undefined) {
        state.settings.dailyLimit = Math.max(1, Math.min(100, Number(patch.dailyLimit) || 18));
      }
      if (patch.sendingPaused !== undefined) {
        state.settings.sendingPaused = Boolean(patch.sendingPaused);
      }
      if (patch.autopilotEnabled !== undefined) {
        state.settings.autopilotEnabled = Boolean(patch.autopilotEnabled);
      }
      if (patch.activeHoursStart !== undefined) {
        state.settings.activeHoursStart = Math.max(
          5,
          Math.min(21, Number(patch.activeHoursStart) || 8)
        );
      }
      if (patch.activeHoursEnd !== undefined) {
        state.settings.activeHoursEnd = Math.max(
          state.settings.activeHoursStart + 1,
          Math.min(23, Number(patch.activeHoursEnd) || 16)
        );
      }
      if (patch.onlyWorkingDays !== undefined) {
        state.settings.onlyWorkingDays = Boolean(patch.onlyWorkingDays);
      }
      if (typeof patch.blockPartnerTrstin === "boolean") {
        state.settings.blockPartnerTrstin = patch.blockPartnerTrstin;
      } else if (typeof body.blockPartnerTrstin === "boolean") {
        state.settings.blockPartnerTrstin = body.blockPartnerTrstin;
      }
      if (typeof patch.blockPartnerSmolenice === "boolean") {
        state.settings.blockPartnerSmolenice = patch.blockPartnerSmolenice;
      } else if (typeof body.blockPartnerSmolenice === "boolean") {
        state.settings.blockPartnerSmolenice = body.blockPartnerSmolenice;
      }
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: "Nastavenia odosielania boli uložené.",
        state: toSafeClientState(state),
      });
    }

    if (action === "SAVE_MAILBOX") {
      const mb = body.mailbox || {};
      state.mailbox.provider = mb.provider === "resend" ? "resend" : "smtp";
      state.mailbox.fromEmail = String(mb.fromEmail || "").trim();
      state.mailbox.displayName = String(mb.displayName || "Festivo.sk pre Samosprávy").trim();
      state.mailbox.replyTo = String(mb.replyTo || "").trim();
      state.mailbox.smtpHost = String(mb.smtpHost || "smtp.zoho.eu").trim();
      state.mailbox.smtpPort = Number(mb.smtpPort || 465);
      state.mailbox.smtpSecure =
        state.mailbox.smtpPort === 465 ? true : Boolean(mb.smtpSecure ?? true);
      state.mailbox.smtpUser = String(mb.smtpUser || mb.fromEmail || "").trim();
      if (mb.smtpPass && String(mb.smtpPass).trim().length > 0) {
        state.mailbox.encryptedPass = encryptSecret(String(mb.smtpPass).trim());
      }
      state.mailbox.lastError = null;
      const saveRes = await saveOutreachState(state);
      if (process.env.VERCEL && !saveRes.savedToSupabase) {
        return NextResponse.json(
          {
            ok: false,
            error: `Schránka sa neuložila do Supabase Storage (${saveRes.supabaseError || "neznáma chyba"}). Skontrolujte SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY a bucket 'admin-private'.`,
            state: toSafeClientState(state),
          },
          { status: 500 }
        );
      }
      return NextResponse.json({
        ok: true,
        message: "Nastavenia odosielacej schránky boli bezpečne uložené.",
        state: toSafeClientState(state),
      });
    }

    if (action === "SAVE_CAMPAIGN") {
      const c = body.campaign || {};
      const nowIso = new Date().toISOString();
      const name = String(c.name || "Nová kampaň pre obce").trim();
      const subjectSpintax = String(c.subjectSpintax || "").trim();
      const bodySpintax = String(c.bodySpintax || "").trim();

      if (!subjectSpintax || !bodySpintax) {
        return NextResponse.json(
          { ok: false, error: "Vyplň predmet aj text e-mailu kampane." },
          { status: 400 }
        );
      }

      if (c.id) {
        const idx = state.campaigns.findIndex((item) => item.id === c.id);
        if (idx >= 0) {
          state.campaigns[idx] = {
            ...state.campaigns[idx],
            name,
            subjectSpintax,
            bodySpintax,
            updatedAt: nowIso,
          };
        }
      } else {
        const newCamp: OutreachCampaign = {
          id: `camp-${crypto.randomUUID().slice(0, 8)}`,
          name,
          subjectSpintax,
          bodySpintax,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        state.campaigns.unshift(newCamp);
        state.settings.activeCampaignId = newCamp.id;
      }

      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: "Kampaň a šablóna e-mailu boli uložené.",
        state: toSafeClientState(state),
      });
    }

    if (action === "DELETE_CAMPAIGN") {
      const id = String(body.campaignId || "");
      if (state.campaigns.length <= 1) {
        return NextResponse.json(
          { ok: false, error: "V systéme musí zostať aspoň jedna kampaň." },
          { status: 400 }
        );
      }
      state.campaigns = state.campaigns.filter((c) => c.id !== id);
      if (state.settings.activeCampaignId === id) {
        state.settings.activeCampaignId = state.campaigns[0].id;
      }
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: "Kampaň bola odstránená (databáza kontaktov obcí zostala zachovaná).",
        state: toSafeClientState(state),
      });
    }

    if (action === "IMPORT_CONTACTS") {
      const stats = importContactsIntoState(state, String(body.rawText || ""));
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: `Import hotový: pridaných ${stats.addedCount} nových obcí, aktualizovaných ${stats.updatedCount}, preskočených ${stats.skippedCount}.`,
        ...stats,
        state: toSafeClientState(state),
      });
    }

    if (action === "ADD_CONTACT") {
      const email = String(body.email || "").trim().toLowerCase();
      const municipalityName = String(body.municipalityName || "").trim();
      if (!municipalityName || !isValidEmail(email)) {
        return NextResponse.json(
          { ok: false, error: "Zadaj názov obce a platný e-mail." },
          { status: 400 }
        );
      }

      const existing = state.contacts.find((c) => c.email.toLowerCase() === email);
      if (existing) {
        existing.municipalityName = municipalityName;
        existing.salutation =
          String(body.salutation || "").trim() || existing.salutation;
        existing.websiteUrl = String(body.websiteUrl || "").trim() || existing.websiteUrl;
        existing.phone = String(body.phone || "").trim() || existing.phone;
      } else {
        const contact: MunicipalContact = {
          id: crypto.randomUUID(),
          municipalityName,
          email,
          salutation:
            String(body.salutation || "").trim() ||
            "Vážený pán starosta / pani starostka",
          websiteUrl: String(body.websiteUrl || "").trim(),
          phone: String(body.phone || "").trim(),
          notes: String(body.notes || "").trim(),
          unsubscribed: false,
          createdAt: new Date().toISOString(),
        };
        state.contacts.unshift(contact);
      }

      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: `Kontakt ${municipalityName} (${email}) uložený do databázy.`,
        state: toSafeClientState(state),
      });
    }

    if (action === "TOGGLE_UNSUBSCRIBE") {
      const id = String(body.contactId || "");
      const target = state.contacts.find((c) => c.id === id);
      if (target) {
        target.unsubscribed = !target.unsubscribed;
        await saveOutreachState(state);
      }
      return NextResponse.json({ ok: true, state: toSafeClientState(state) });
    }

    if (action === "DELETE_CONTACT") {
      const id = String(body.contactId || "");
      state.contacts = state.contacts.filter((c) => c.id !== id);
      await saveOutreachState(state);
      return NextResponse.json({ ok: true, state: toSafeClientState(state) });
    }

    return NextResponse.json({ ok: false, error: "Neznáma akcia." }, { status: 400 });
  } catch (e: unknown) {
    console.error("Outreach API error:", e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chyba servera." },
      { status: 500 }
    );
  }
}
