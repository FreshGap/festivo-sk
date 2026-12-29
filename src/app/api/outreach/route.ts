import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import {
  loadOutreachState,
  saveOutreachState,
  toSafeClientState,
  encryptSecret,
  getEffectiveReoonApiKey,
  verifyAndTestMailbox,
  importContactsIntoState,
  importRowsIntoState,
  harvestMunicipalContactsFromUrls,
  harvestMissingAndBrokenMunicipalitiesBatch,
  buildMunicipalitiesNeedingLookupReport,
  startFestivoBulkReoonVerification,
  pollFestivoBulkReoonVerification,
  runCampaignSendBatch,
  runFullDeliverabilityAudit,
  sanitizeSubjectSpintaxAgainstSpam,
  buildDefaultOutreachCampaigns,
  type MunicipalContact,
  type OutreachCampaign,
} from "@/lib/festivoOutreach";
import { checkReoonBalance, readActiveReoonBulkTask } from "@/lib/reoonVerifier";
import { parseSpreadsheetBuffer, buildStyledXlsxBuffer } from "@/lib/spreadsheetParser";
import { isValidEmail } from "@/lib/security";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function escapeSemicolonCsvCell(val: string): string {
  const s = String(val ?? "");
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const format = req.nextUrl.searchParams.get("format") || "";
    const includeCatchAll = req.nextUrl.searchParams.get("includeCatchAll") === "1";

    if (format === "needs_lookup_xlsx" || format === "needs_lookup_csv") {
      const report = await buildMunicipalitiesNeedingLookupReport({ includeCatchAll });
      const dateStr = new Date().toISOString().slice(0, 10);

      if (format === "needs_lookup_xlsx") {
        const xlsxBuf = buildStyledXlsxBuffer({
          title: "Obce na dohľadanie – Festivo.sk",
          sheetName: "Obce na dohladanie",
          headers: report.headers,
          rows: report.rows,
          colWidths: [34, 20, 38, 18, 36, 36, 46],
        });
        return new NextResponse(new Uint8Array(xlsxBuf), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="festivo_obce_na_dohladanie_${dateStr}.xlsx"`,
            "Cache-Control": "no-store",
          },
        });
      }

      const csvLines = [
        report.headers.map(escapeSemicolonCsvCell).join(";"),
        ...report.rows.map((r) => r.map(escapeSemicolonCsvCell).join(";")),
      ];
      return new NextResponse("\uFEFF" + csvLines.join("\r\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="festivo_obce_na_dohladanie_${dateStr}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const state = await loadOutreachState();
    const reoonKey = getEffectiveReoonApiKey(state);
    const [reoonBalance, activeTask] = await Promise.all([
      reoonKey ? checkReoonBalance(reoonKey) : Promise.resolve(null),
      readActiveReoonBulkTask(),
    ]);
    return NextResponse.json({
      ok: true,
      state: toSafeClientState(state),
      reoonBalance,
      activeReoonBulkTask: activeTask
        ? {
            taskId: activeTask.taskId,
            submittedCount: activeTask.submittedCount,
            createdAt: activeTask.createdAt,
          }
        : null,
    });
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

    if (action === "HARVEST_MISSING_BATCH") {
      const res = await harvestMissingAndBrokenMunicipalitiesBatch({
        batchSize: Number(body.batchSize || 18),
        resetAttempted: Boolean(body.resetAttempted),
      });
      return NextResponse.json(res);
    }

    if (action === "START_BULK_REOON") {
      const res = await startFestivoBulkReoonVerification({
        retryUnknown: Boolean(body.retryUnknown),
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (action === "POLL_BULK_REOON") {
      const res = await pollFestivoBulkReoonVerification(String(body.taskId || ""));
      return NextResponse.json(res, { status: res.ok ? 200 : 502 });
    }

    if (action === "CLEANUP_DELIVERABILITY") {
      const res = await runFullDeliverabilityAudit();
      return NextResponse.json(res);
    }

    if (action === "SEND_BATCH") {
      const res = await runCampaignSendBatch({
        campaignId: body.campaignId,
        maxBatchSize: 1,
        forceIgnoreSchedule: Boolean(body.forceIgnoreSchedule),
        enforceDripSpacing: true,
      });
      return NextResponse.json(res);
    }

    const state = await loadOutreachState();

    if (action === "CHECK_REOON_BALANCE") {
      const reoonKey = getEffectiveReoonApiKey(state);
      const reoonBalance = await checkReoonBalance(reoonKey);
      return NextResponse.json({
        ok: true,
        reoonBalance,
        state: toSafeClientState(state),
      });
    }

    if (action === "SAVE_REOON_SETTINGS") {
      if (typeof body.reoonAllowCatchAll === "boolean") {
        state.settings.reoonAllowCatchAll = body.reoonAllowCatchAll;
      }
      if (typeof body.reoonPreSendGuard === "boolean") {
        state.settings.reoonPreSendGuard = body.reoonPreSendGuard;
      }
      if (body.clearReoonKey === true) {
        state.settings.encryptedReoonApiKey = "";
      } else if (typeof body.reoonApiKey === "string" && body.reoonApiKey.trim().length > 0) {
        state.settings.encryptedReoonApiKey = encryptSecret(body.reoonApiKey.trim());
      }
      await saveOutreachState(state);
      const reoonKey = getEffectiveReoonApiKey(state);
      const reoonBalance = reoonKey ? await checkReoonBalance(reoonKey) : null;
      return NextResponse.json({
        ok: true,
        message: "Nastavenia Reoon ochrany boli uložené.",
        reoonBalance,
        state: toSafeClientState(state),
      });
    }

    if (action === "SAVE_SETTINGS") {
      const patch = body.settings || {};
      if (patch.activeCampaignId !== undefined) {
        state.settings.activeCampaignId = String(patch.activeCampaignId);
      }
      if (patch.dailyLimit !== undefined) {
        state.settings.dailyLimit = Math.max(1, Math.min(100, Number(patch.dailyLimit) || 20));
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
      if (typeof patch.allowSaturday === "boolean") {
        state.settings.allowSaturday = patch.allowSaturday;
      }
      if (typeof patch.deferLargeMunicipalitiesOver5000 === "boolean") {
        state.settings.deferLargeMunicipalitiesOver5000 = patch.deferLargeMunicipalitiesOver5000;
      }
      if (patch.minMinutesBetweenEmails !== undefined) {
        state.settings.minMinutesBetweenEmails = Math.max(
          5,
          Math.min(120, Number(patch.minMinutesBetweenEmails) || 5)
        );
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

    if (action === "SAVE_CAMPAIGN" || action === "SAVE_AND_ACTIVATE_CAMPAIGN") {
      const c = body.campaign || {};
      const nowIso = new Date().toISOString();
      const name = String(c.name || "Nová kampaň pre obce").trim();
      const subjectSpintax = sanitizeSubjectSpintaxAgainstSpam(String(c.subjectSpintax || "").trim());
      const bodySpintax = String(c.bodySpintax || "").trim();
      const activateNow = action === "SAVE_AND_ACTIVATE_CAMPAIGN" || Boolean(body.activateNow);

      if (!subjectSpintax || !bodySpintax) {
        return NextResponse.json(
          { ok: false, error: "Vyplň predmet aj text e-mailu kampane." },
          { status: 400 }
        );
      }

      let savedCampaignId = String(c.id || "");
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
          savedCampaignId = state.campaigns[idx].id;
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
        savedCampaignId = newCamp.id;
      }

      if (activateNow && savedCampaignId) {
        state.settings.activeCampaignId = savedCampaignId;
        state.settings.autopilotEnabled = true;
        state.settings.sendingPaused = false;
        if (body.dailyLimit !== undefined) {
          state.settings.dailyLimit = Math.max(1, Math.min(100, Number(body.dailyLimit) || 20));
        }
        if (body.minMinutesBetweenEmails !== undefined) {
          state.settings.minMinutesBetweenEmails = Math.max(
            5,
            Math.min(120, Number(body.minMinutesBetweenEmails) || 5)
          );
        }
      }

      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: activateNow
          ? `Kampaň bola uložená a drip automat bol SPUSTENÝ (režim ${
              state.settings.allowSaturday ? "Po–So" : "Po–Pi"
            }, po 1 e-maile s rozostupom min. ${
              state.settings.minMinutesBetweenEmails
            } minút, max. ${state.settings.dailyLimit}/deň, sviatky 24.–26. 12. a 1. 1. blokované).`
          : "Kampaň a šablóna e-mailu boli uložené.",
        state: toSafeClientState(state),
      });
    }

    if (action === "RESET_CAMPAIGN_DEFAULT_TEXT") {
      const targetId = String(body.campaignId || state.settings.activeCampaignId);
      const defaults = buildDefaultOutreachCampaigns();
      const idx = state.campaigns.findIndex((item) => item.id === targetId);
      if (idx < 0) {
        return NextResponse.json({ ok: false, error: "Kampaň nebola nájdená." }, { status: 404 });
      }
      const isPhsr = /phsr|pro\b/i.test(targetId) || /phsr/i.test(state.campaigns[idx].name);
      const template = isPhsr ? defaults[1] : defaults[0];
      state.campaigns[idx] = {
        ...state.campaigns[idx],
        name: template.name,
        subjectSpintax: template.subjectSpintax,
        bodySpintax: template.bodySpintax,
        updatedAt: new Date().toISOString(),
      };
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: "Text kampane bol obnovený na aktuálny predvolený cenník FESTIVO.SK.",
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

    if (action === "IMPORT_PROJECT_XLSX") {
      const candidates = [
        path.join(process.cwd(), "src", "data", "zoznam_obci_sr_a_z.xlsx"),
        path.join(process.cwd(), "zoznam_obci_sr_a_z.xlsx"),
      ];
      const filePath = candidates.find((p) => fs.existsSync(p));
      if (!filePath) {
        return NextResponse.json(
          {
            ok: false,
            error: "Súbor zoznam_obci_sr_a_z.xlsx sa v projekte nenašiel.",
          },
          { status: 404 }
        );
      }
      const buf = fs.readFileSync(filePath);
      const rows = parseSpreadsheetBuffer(buf, "zoznam_obci_sr_a_z.xlsx");
      if (rows.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            error: "V projektovom Excel súbore sa nenašli žiadne riadky s údajmi.",
          },
          { status: 400 }
        );
      }
      const stats = importRowsIntoState(state, rows);
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        rowsParsed: rows.length,
        ...stats,
        message: `Projektový zoznam obcí SR naimportovaný: pridaných ${stats.addedCount} nových obcí, aktualizovaných ${stats.updatedCount}${stats.repairedCount ? ` (opravených ${stats.repairedCount} zlých/unknown)` : ""}, preskočených ${stats.skippedCount} (bez e-mailu).`,
        state: toSafeClientState(state),
      });
    }

    if (action === "IMPORT_CONTACTS") {
      const stats = importContactsIntoState(state, String(body.rawText || ""));
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: `Import hotový: pridaných ${stats.addedCount} nových obcí, aktualizovaných ${stats.updatedCount}${stats.repairedCount ? ` (opravených ${stats.repairedCount} zlých/unknown)` : ""}, preskočených ${stats.skippedCount}.`,
        ...stats,
        state: toSafeClientState(state),
      });
    }

    if (action === "UPDATE_CONTACT_EMAIL") {
      const contactId = String(body.contactId || "").trim();
      const newEmail = String(body.newEmail || "").trim().toLowerCase();
      if (!contactId || !isValidEmail(newEmail)) {
        return NextResponse.json(
          { ok: false, error: "Zadaj platnú novú e-mailovú adresu." },
          { status: 400 }
        );
      }
      const target = state.contacts.find((c) => c.id === contactId);
      if (!target) {
        return NextResponse.json(
          { ok: false, error: "Kontakt sa nenašiel." },
          { status: 404 }
        );
      }
      const dup = state.contacts.find(
        (c) => c.id !== target.id && c.email.toLowerCase() === newEmail
      );
      if (dup) {
        return NextResponse.json(
          { ok: false, error: `E-mail ${newEmail} už existuje pri obci ${dup.municipalityName}.` },
          { status: 409 }
        );
      }
      const oldEmail = target.email;
      target.email = newEmail;
      if (typeof body.websiteUrl === "string" && body.websiteUrl.trim()) {
        target.websiteUrl = body.websiteUrl.trim();
      }
      target.unsubscribed = false;
      target.bounced = false;
      target.bouncedAt = null;
      target.bounceReason = undefined;
      target.reoonStatus = "pending";
      target.reoonSafeToSend = undefined;
      target.reoonCheckedAt = null;
      const note = `✏️ Upravený e-mail (${oldEmail} -> ${newEmail})`;
      if (!target.notes.includes(note)) {
        target.notes = target.notes ? `${target.notes} | ${note}` : note;
      }
      await saveOutreachState(state);
      return NextResponse.json({
        ok: true,
        message: `Kontakt ${target.municipalityName} opravený: ${oldEmail} → ${newEmail} (pripravený na Reoon overenie).`,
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
          reoonStatus: "pending",
          reoonCheckedAt: null,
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
