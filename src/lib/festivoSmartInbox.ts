import crypto from "crypto";
import { loadFestivoJsonObject, saveFestivoJsonObject } from "./festivoStorage";
import {
  findMunicipalityContactByEmail,
  getDecryptedMailboxCredentials,
  markMunicipalityBouncedByEmail,
  sendOutboundFestivoEmail,
  unsubscribeMunicipalityByEmail,
} from "./festivoOutreach";
import {
  fetchZohoInboxMessages,
  resolveImapHosts,
  stripHtmlBasic,
} from "./zohoImapClient";

const INBOX_STORAGE_KEY = "festivo_inbox_v1.json";

export type FestivoInboxCategory =
  | "HOT_MUNICIPAL_LEAD"
  | "AUTO_REPLY_FAQ"
  | "ESCALATE_TO_FOUNDER"
  | "UNSUBSCRIBE_STOP"
  | "IGNORE_NOISE";

export type FestivoInboxStatus =
  | "ESCALATED"
  | "AUTO_REPLIED"
  | "RESOLVED"
  | "UNSUBSCRIBED"
  | "IGNORED";

export interface FestivoInboxMessage {
  id: string;
  imapUid?: number;
  mailboxKey?: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  senderEmail: string;
  senderName: string;
  recipientEmail: string;
  matchedMunicipalityName: string | null;
  subject: string;
  bodyText: string;
  attachments: Array<{ filename: string; contentType: string; sizeApprox: number }>;
  category: FestivoInboxCategory;
  confidence: number;
  aiEngine: "gemini" | "slovak-municipal-nlp" | "fast-rule";
  aiSummary: string;
  aiDraftSubject: string;
  aiDraftReply: string;
  aiReplySent: string | null;
  status: FestivoInboxStatus;
  escalatedToFounder: boolean;
  isBounce?: boolean;
  bouncedRecipients?: string[];
  receivedAt: string;
  createdAt: string;
  resolvedAt: string | null;
  isSimulated?: boolean;
}

export interface FestivoInboxSettings {
  imapHost: string;
  imapPort: number;
  autoSyncOnCron: boolean;
  aiAutoReplyEnabled: boolean;
  autoReplyFaq: boolean;
  autoAcknowledgeHotLead: boolean;
  minConfidenceForAutoReply: number;
  alertFounderEmail: string;
  replySignature: string;
  customAiInstructions: string;
  lastImapSyncAt: string | null;
  lastImapSyncError: string | null;
  lastSeenUidByMailbox: Record<string, number>;
  inboxDeliverabilityMigrationVersion?: number;
}

export interface FestivoInboxState {
  settings: FestivoInboxSettings;
  messages: FestivoInboxMessage[];
}

export interface InboxCounts {
  total: number;
  escalated: number;
  hotLeads: number;
  autoReplied: number;
  ignoredOrStop: number;
  resolved: number;
}

export interface SafeInboxStateForClient {
  settings: FestivoInboxSettings;
  messages: FestivoInboxMessage[];
  counts: InboxCounts;
  zohoMailboxConfigured: boolean;
  zohoMailboxEmail: string;
  geminiConfigured: boolean;
}

const DEFAULT_INBOX_SETTINGS: FestivoInboxSettings = {
  imapHost: "",
  imapPort: 993,
  autoSyncOnCron: true,
  aiAutoReplyEnabled: false, // Bezpečný režim návrhov, kým používateľ nezapne autopilota
  autoReplyFaq: true,
  autoAcknowledgeHotLead: false,
  minConfidenceForAutoReply: 85,
  alertFounderEmail: "",
  replySignature:
    "S úctou,\n\nTím FESTIVO.SK – Služby a AI riešenia pre samosprávy\nE-mail: info@festivo.sk\nWeb: https://festivo.sk",
  customAiInstructions:
    "Komunikuj zdvorilo, vecne a odborne v slovenčine (vykanie starostovi / pani starostke / prednostovi). Nikdy nesľubuj pevné hodinové lehoty dodania (48h a pod.) ani tvorbu webstránok. Pri cenách vždy uveď, že nie sme platcom DPH (ceny sú konečné) a zákazku je možné riešiť priamou objednávkou v režime zákazky malého rozsahu podľa § 1 ods. 14 zákona č. 343/2015 Z. z. (limit do 50 000 €).",
  lastImapSyncAt: null,
  lastImapSyncError: null,
  lastSeenUidByMailbox: {},
  inboxDeliverabilityMigrationVersion: 0,
};

const FESTIVO_KNOWLEDGE_BASE = `
OVERENÉ FAKTY O PROJEKTE FESTIVO.SK (Služby pre slovenské obce a mestá):
- Prevádzkovateľ / značka: FESTIVO.SK (https://festivo.sk), Všeobecné obchodné podmienky: https://festivo.sk/obchodne-podmienky.
- Tím spája dlhoročnú prax z obecného úradu (majetok obce, obecné nájomné byty ŠFRB, zmluvy) a účtovníctva verejnej správy s AI nástrojmi.
- DPH: Nie sme platcom DPH – všetky nižšie uvedené ceny sú konečné.
- Verejné obstarávanie (VO): Obce a mestá môžu služby objednať priamou objednávkou / v režime zákazky malého rozsahu podľa § 1 ods. 14 zákona č. 343/2015 Z. z. o verejnom obstarávaní (aktuálny limit do 50 000 € bez DPH).
- Platba pre samosprávy: štandardne na faktúru so splatnosťou 14 dní po dodaní.

AKTUÁLNY CENNÍK A SLUŽBY FESTIVO.SK:
1. GDPR AI Diagnostika webu a zverejnených dokumentov (preverenie zverejnených zmlúv, faktúr, uznesení a PDF dokumentov od účinnosti GDPR 25. 5. 2018 – rodné čísla, dátumy narodenia, OP, podpisy a IBAN FO): 50 € (garancia: 0 €, ak sa na webe nenájde žiadny GDPR incident!).
2. AI Diagnostika webu, zverejnených povinných dokumentov (kontrola povinných VZN, interných a účtovných smerníc, PHSR/PRO, KPSS, krízových plánov a webových povinností obce): 50 € (konečná cena).
3. Vypracovanie a aktualizácia VZN, smerníc, poriadkov a povinných plánov na mieru (dodanie v PDF aj editovateľnom Word DOCX vrátane dôvodovej správy a návrhu uznesenia OZ pri VZN, resp. krycieho listu ZFK pri smernici):
   – Kategória 99 € / dok.: VZN o trhovom poriadku; VZN o udržiavaní čistoty, zeleni a čase predaja; Prevádzkový poriadok multifunkčného ihriska.
   – Kategória 129 € / dok.: VZN o miestnych daniach a poplatku za KO a DSO; VZN o nakladaní s KO a DSO; VZN o poskytovaní sociálnych služieb a úhradách; VZN – Prevádzkový poriadok pohrebiska + cenník; Smernica o základnej finančnej kontrole – ZFK; Organizačný poriadok; Pracovný poriadok; Zásady odmeňovania; Štatút obce; Rokovací poriadok OZ.
   – Kategória 179 € / dok.: VZN o prideľovaní nájomných bytov (ŠFRB / obecné); Smernica o vedení účtovníctva a účtovnom rozvrhu; Bezpečnostná smernica GDPR; Zásady hospodárenia s majetkom obce; Smernica o obehu účt. dokladov, majetku a FK; Smernica o inventarizácii + Odpisový plán; Smernica o sťažnostiach a Whistleblowingu.
   – Kategória 249 € / dok.: Registratúrny poriadok a registratúrny plán obce; Smernica o verejnom obstarávaní (limit 50 000 €).
   – Kategória 399 €: Povodňový plán záchranných prác obce.
   – Kategória 499 €: Komunitný plán sociálnych služieb obce.
   – Kategória 799 €: Program hospodárskeho rozvoja a sociálneho rozvoja obce (PHSR / PRO).
4. Vypracovanie plánu povinných revízií a kontrol majetku obce: kalkulácia na mieru.
5. Strážca termínov povinných revízií a kontrol podľa plánu: 50 € / mesiac.
6. Zefektívnenie procesov & Nasadenie AI automatizácií do praxe (šablóny infožiadostí 211/2000 Z. z., obeh dokladov, zaškolenie pracovníkov úradu): individuálna kalkulácia na mieru.
7. GDPR Anonymizátor zmlúv a zápisníc (https://festivo.sk/anonymizator): 60 € / technický rok za 100 dokumentov (každých ďalších 20 dokumentov za +12 €). Technický rok (365 dní) sa začína automaticky prvým prihlásením obce. Spracovanie PDF a DOCX prebieha 100 % v prehliadači obce (režim Zero-PII / Zero Retention – dokumenty ani názvy súborov sa neukladajú na server, netreba DPA zmluvu podľa čl. 28 GDPR).
8. Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti webu obce na kľúč (Vyhláška MIRRI SR č. 78/2020 Z. z. & WCAG 2.1 AA) vrátane technického zadania pre správcu webu a metodiky pre zamestnancov úradu: 79 € (konečná cena).

PRÍSNE OBMEDZENIA (NIKDY NEPONÚKAJ A NESĽUBUJ):
- Neponúkame VZN – Požiarny poriadok obce.
- Neponúkame starý grafický paušál (149 € / mes.) ani tvorbu či migráciu obecných webových stránok.
- Neposkytujeme B2B služby pre komerčné firmy ani organizáciu podujatí.
- Nikdy nesľubuj pevné hodinové alebo denné lehoty dodania (napr. "do 48 hodín" alebo "do 4 dní") – termín dodania sa dohodne individuálne podľa rozsahu objednávky.
`.trim();

function buildDefaultInboxState(): FestivoInboxState {
  return {
    settings: { ...DEFAULT_INBOX_SETTINGS, lastSeenUidByMailbox: {} },
    messages: [],
  };
}

export function detectBounceAndExtractFailedRecipients(params: {
  senderEmail: string;
  subject: string;
  bodyText: string;
  ownMailboxEmail: string;
}): { isBounce: boolean; failedEmails: string[]; diagnosticSummary: string } {
  const sender = String(params.senderEmail || "").toLowerCase().trim();
  const subject = String(params.subject || "").trim();
  const body = String(params.bodyText || "");
  const own = String(params.ownMailboxEmail || "").toLowerCase().trim();
  const combined = `${subject}\n${body}`;

  const looksLikeBounceSender =
    /(^|[._+-])(mailer-daemon|postmaster|mail-daemon)@/i.test(sender) ||
    /^bounce[s._+-]?.*@/i.test(sender);

  const looksLikeBounceSubject =
    /^(undelivered mail|email delivery failed|delivery status notification|mail delivery failed|undeliverable:|failure notice|nedoručiteľn[áé]|správa nebola doručená)/i.test(
      subject
    );

  const hasFailureSignal =
    /(delivery failed|undelivered|could not be delivered|permanent error|invalid recipient|user unknown|550\b|554\b|553\b|5\.1\.1|5\.1\.2|5\.4\.1|5\.7\.1|recipient address rejected|mailbox unavailable|quota exceeded|domain not found|no such user)/i.test(
      combined
    );

  if ((!looksLikeBounceSender && !looksLikeBounceSubject) || !hasFailureSignal) {
    return { isBounce: false, failedEmails: [], diagnosticSummary: "" };
  }

  const rawMatches = combined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [];
  const seen = new Set<string>();
  const failedEmails: string[] = [];

  for (const raw of rawMatches) {
    const em = raw.toLowerCase().replace(/[.,;:!?)'"]+$/g, "").trim();
    if (!em || seen.has(em)) continue;
    if (own && em === own) continue;
    if (em.endsWith("@festivo.sk")) continue;
    if (/(mailer-daemon|postmaster|no-?reply|donotreply)@/i.test(em)) continue;
    if (/@(zoho\.eu|zoho\.com|zohomail\.eu|zohoaccounts\.eu|zohoaccounts\.com|mail\.zoho\.eu)$/i.test(em)) {
      continue;
    }
    seen.add(em);
    failedEmails.push(em);
  }

  const errCodeMatch = body.match(
    /(ERROR CODE\s*:?\s*5\d\d[^\r\n]{0,140}|5\d\d\s*[-–]?\s*5\.\d\.\d[^\r\n]{0,120}|Invalid recipient email address|Recipient address rejected[^\r\n]{0,100}|User unknown[^\r\n]{0,80}|Mailbox unavailable[^\r\n]{0,80})/i
  );
  const diagnosticSummary = (
    errCodeMatch ? errCodeMatch[1] : subject || "Nedoručiteľná správa (Hard Bounce)"
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);

  return { isBounce: true, failedEmails, diagnosticSummary };
}

export async function loadInboxState(): Promise<FestivoInboxState> {
  const fallback = buildDefaultInboxState();
  const { data } = await loadFestivoJsonObject<FestivoInboxState>(INBOX_STORAGE_KEY, fallback);
  const state: FestivoInboxState = {
    settings: {
      ...fallback.settings,
      ...(data?.settings || {}),
      lastSeenUidByMailbox: {
        ...(data?.settings?.lastSeenUidByMailbox || {}),
      },
      inboxDeliverabilityMigrationVersion: Number(
        data?.settings?.inboxDeliverabilityMigrationVersion || 0
      ),
    },
    messages: Array.isArray(data?.messages) ? data.messages : [],
  };

  if (
    (state.settings.inboxDeliverabilityMigrationVersion || 0) < 1 &&
    state.messages.length > 0
  ) {
    let dirty = false;
    for (const m of state.messages) {
      const ownEmail = m.recipientEmail || "info@festivo.sk";
      const bounce = detectBounceAndExtractFailedRecipients({
        senderEmail: m.senderEmail,
        subject: m.subject,
        bodyText: m.bodyText,
        ownMailboxEmail: ownEmail,
      });

      if (bounce.isBounce) {
        m.isBounce = true;
        m.bouncedRecipients = bounce.failedEmails;
        m.category = "IGNORE_NOISE";
        m.status = "UNSUBSCRIBED";
        m.escalatedToFounder = false;
        m.aiDraftReply = "";
        m.confidence = 99;
        m.aiEngine = "fast-rule";
        m.aiSummary =
          bounce.failedEmails.length > 0
            ? `⚠️ Nedoručiteľný e-mail (Hard Bounce): ${bounce.failedEmails.join(", ")} – adresa bola automaticky vyradená z ďalších kampaní (${bounce.diagnosticSummary}).`
            : `⚠️ Nedoručiteľná správa (Bounce): ${bounce.diagnosticSummary}`;
        if (!m.isSimulated) {
          for (const failedEm of bounce.failedEmails) {
            const bRes = await markMunicipalityBouncedByEmail(
              failedEm,
              bounce.diagnosticSummary
            ).catch(() => ({ matched: false, municipalityName: undefined }));
            if (!m.matchedMunicipalityName && bRes.municipalityName) {
              m.matchedMunicipalityName = bRes.municipalityName;
            }
          }
        }
        dirty = true;
      } else {
        const noise = isNoiseOrAutoResponder({
          senderEmail: m.senderEmail,
          ownMailboxEmail: ownEmail,
          subject: m.subject,
          bodyText: m.bodyText,
        });
        if (noise.isNoise) {
          m.isBounce = false;
          m.category = "IGNORE_NOISE";
          m.status = m.status === "RESOLVED" ? "RESOLVED" : "IGNORED";
          m.escalatedToFounder = false;
          m.aiDraftReply = "";
          m.confidence = 99;
          m.aiEngine = "fast-rule";
          m.aiSummary = noise.reason;
          dirty = true;
        }
      }
    }
    state.settings.inboxDeliverabilityMigrationVersion = 1;
    if (dirty || state.messages.length > 0) {
      await saveInboxState(state).catch(() => {});
    }
  }

  return state;
}

export async function saveInboxState(state: FestivoInboxState): Promise<void> {
  // Uchováme max. 300 najnovších správ pre rýchle načítanie
  const trimmed: FestivoInboxState = {
    settings: state.settings,
    messages: state.messages.slice(0, 300),
  };
  await saveFestivoJsonObject(INBOX_STORAGE_KEY, trimmed);
}

export function computeInboxCounts(messages: FestivoInboxMessage[]): InboxCounts {
  return {
    total: messages.length,
    escalated: messages.filter((m) => m.status === "ESCALATED").length,
    hotLeads: messages.filter((m) => m.category === "HOT_MUNICIPAL_LEAD").length,
    autoReplied: messages.filter((m) => m.status === "AUTO_REPLIED").length,
    ignoredOrStop: messages.filter(
      (m) => m.status === "IGNORED" || m.status === "UNSUBSCRIBED"
    ).length,
    resolved: messages.filter((m) => m.status === "RESOLVED").length,
  };
}

export async function getInboxStateForClient(): Promise<SafeInboxStateForClient> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);

  return {
    settings: state.settings,
    messages: state.messages,
    counts: computeInboxCounts(state.messages),
    zohoMailboxConfigured: creds.configured,
    zohoMailboxEmail: creds.fromEmail || creds.user,
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || "").trim()),
  };
}

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseAddressString(raw: string): { name: string; email: string } {
  const clean = String(raw || "").trim();
  const angle = clean.match(/^(.*?)\s*<([^>]+)>$/);
  if (angle) {
    return {
      name: angle[1].replace(/^["']|["']$/g, "").trim(),
      email: angle[2].trim().toLowerCase(),
    };
  }
  const emailMatch = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return {
    name: "",
    email: emailMatch ? emailMatch[0].toLowerCase() : clean.toLowerCase(),
  };
}

function isNoiseOrAutoResponder(params: {
  senderEmail: string;
  ownMailboxEmail: string;
  subject: string;
  bodyText: string;
  isAutoReplyHeader?: boolean;
}): { isNoise: boolean; reason: string } {
  const em = params.senderEmail.toLowerCase();
  const own = params.ownMailboxEmail.toLowerCase();
  const subj = params.subject.toLowerCase();
  const body = params.bodyText.toLowerCase();

  if (own && em === own) {
    return { isNoise: true, reason: "Vlastná odchádzajúca správa / kópia zo schránky." };
  }
  if (
    /(no-?reply|donotreply|notifications?@|automated@|autoreply@)/i.test(em) ||
    /@(zoho\.eu|zoho\.com|zohoaccounts\.eu|zohoaccounts\.com|zohomail\.eu)$/i.test(em)
  ) {
    return {
      isNoise: true,
      reason:
        "Systémová notifikácia poskytovateľa e-mailu (nie je to odpoveď obce ani nedoručený e-mail).",
    };
  }
  if (
    params.isAutoReplyHeader ||
    /^(automatic reply|auto[- ]?reply|out of office|automatick[áa] odpove[ďd]|oznámenie o neprítomnosti|mimo kancel[áa]rie)/i.test(
      subj
    )
  ) {
    return { isNoise: true, reason: "Automatická odpoveď (Out of Office / neprítomnosť)." };
  }
  if (
    body.length < 700 &&
    /(som mimo kancel[áa]rie|čerp[áa]m dovolenku|automaticky generovan[áa] odpove[ďd]|out of the office|automated response)/i.test(
      body
    )
  ) {
    return { isNoise: true, reason: "Automatická odpoveď o neprítomnosti v práci." };
  }
  return { isNoise: false, reason: "" };
}

function isStopOrNotInterestedReply(subject: string, bodyText: string): {
  isStop: boolean;
  reason: string;
} {
  const combined = `${subject}\n${bodyText}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const bodyNorm = bodyText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

  if (bodyNorm.length <= 160 && /^(re:\s*)?(stop|unsubscribe|odhlasit|zrusit|nie dakujem)(\s+prosim|\s+please)?[.!]*$/i.test(bodyNorm)) {
    return {
      isStop: true,
      reason: "Žiadosť o odhlásenie (STOP / Unsubscribe) – kontakt automaticky odhlásený z kampaní.",
    };
  }

  const hasQuestion = bodyNorm.includes("?");
  if (
    !hasQuestion &&
    bodyNorm.length <= 450 &&
    /(neposielajte|nezasielajte|nemame zaujem|nemáme záujem|neprosime|odstrante nas|vymazte nas|odhlaste nas|do not contact|remove us)/i.test(
      combined
    )
  ) {
    return {
      isStop: true,
      reason: "Obec uviedla, že nemá záujem / nežiada ďalšie ponuky – kontakt automaticky označený ako STOP.",
    };
  }

  return { isStop: false, reason: "" };
}

function ensureSignature(body: string, signature: string): string {
  const trimmed = String(body || "").trim();
  if (!trimmed) return "";
  if (/festivo\.sk/i.test(trimmed.slice(-220))) return trimmed;
  const sig = String(signature || "").trim();
  return sig ? `${trimmed}\n\n${sig}` : trimmed;
}

function classifyWithSlovakMunicipalNlp(params: {
  senderEmail: string;
  senderName: string;
  matchedMunicipalityName: string | null;
  subject: string;
  bodyText: string;
  customInstructions: string;
}): {
  category: FestivoInboxCategory;
  confidence: number;
  summary: string;
  draftSubject: string;
  draftBody: string;
} {
  const norm = `${params.subject}\n${params.bodyText}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const replySubj = /^re:/i.test(params.subject)
    ? params.subject
    : `Re: ${params.subject}`;
  const obecLabel = params.matchedMunicipalityName || "Vašu obec";
  const greeting = params.senderName
    ? `Dobrý deň, ${params.senderName},`
    : "Vážený pán starosta / vážená pani starostka,";

  const hasComplexEscalation =
    /(staznost|reklamac|chyba|problem|prokuratur|kontrola.*nku|osobne|zavolat|telefon|stretnutie|zmluva na podpis|faktura v prilohe|zlava|znizen|individualn|nesedi|nezrovnalost|incident)/.test(
      norm
    );

  const hasBuyingIntent =
    /(mame zaujem|mam zaujem|prosime o vypracovanie|objednavame|chceme objednat|radi by sme objednali|poslite.*ponuku|cenovu ponuku|chceme diagnostiku|potrebujeme.*(vzn|smernic|phsr|diagnost|gdpr)|radi by sme vyuzili|vystavte.*(objednavku|fakturu)|chceli by sme si objednat)/.test(
      norm
    );

  const mentionsPrice = /(cena|cennik|kolko stoji|kolko to stoji|suma|poplatok|kolko uctujete)/.test(norm);
  const mentionsVat = /(dph|platca|platcom|bez dph|s dph)/.test(norm);
  const mentionsProcurement = /(verejn.*obstar|zvo|343\/2015|objednavk|limit|sutaz|prieskum)/.test(norm);
  const mentionsFormat = /(word|docx|pdf|editovat|vzor|uzneseni|dovodov|format|ako to prebieha|ako prebieha)/.test(
    norm
  );
  const mentionsGdpr = /(gdpr|ochrana osob|rodne cislo|25\.?\s*5\.?\s*2018)/.test(norm);
  const mentionsPhsr = /(phsr|program.*rozvoja|pro\b)/.test(norm);
  const mentionsDiag = /(diagnostik|kontrola.*web|checklist|vzn|smernic)/.test(norm);
  const mentionsPausal = /(pausal|revizi|sprava|mesacn|strazca)/.test(norm);

  if (hasComplexEscalation && !hasBuyingIntent) {
    return {
      category: "ESCALATE_TO_FOUNDER",
      confidence: 72,
      summary: `Správa od ${params.matchedMunicipalityName || params.senderEmail} vyžaduje osobnú kontrolu (individuálna požiadavka, stretnutie, kontrola alebo pripomienka).`,
      draftSubject: replySubj,
      draftBody: `${greeting}\n\nďakujeme za Vašu správu pre projekt FESTIVO.SK ohľadom ${obecLabel}.\n\nVašu požiadavku som prevzal na osobné posúdenie a ozvem sa Vám s konkrétnym riešením v nadväznosti na Vašu správu.\n\n(Sem prosím pred odoslaním doplňte individuálnu odpoveď podľa potreby.)`,
    };
  }

  if (hasBuyingIntent) {
    const detectedItems: string[] = [];
    if (mentionsDiag) detectedItems.push("AI Diagnostika obce (50 €) / VZN a smernice podľa kategórie (od 99 € do 249 €)");
    if (mentionsGdpr) detectedItems.push("GDPR diagnostika webu (50 €, alebo 0 € ak sa nenájde incident)");
    if (mentionsPhsr) detectedItems.push("PHSR / Program rozvoja obce (799 €)");
    if (mentionsPausal) detectedItems.push("Strážca termínov povinných revízií a kontrol (50 € / mes.)");
    if (detectedItems.length === 0) detectedItems.push("služby FESTIVO.SK pre samosprávy");

    return {
      category: "HOT_MUNICIPAL_LEAD",
      confidence: 91,
      summary: `Horúci dopyt z ${params.matchedMunicipalityName || params.senderEmail}: záujem o ${detectedItems.join(", ")}.`,
      draftSubject: replySubj,
      draftBody: `${greeting}\n\nveľmi nás teší Váš záujem o ${detectedItems.join(" a ")} pre ${obecLabel}.\n\nKeďže nie sme platcom DPH, všetky ceny na festivo.sk sú konečné a spoluprácu môžeme realizovať jednoduchou priamou objednávkou v režime zákazky malého rozsahu podľa § 1 ods. 14 zákona č. 343/2015 Z. z. (limit do 50 000 €), s fakturáciou so splatnosťou 14 dní po dodaní.\n\nProsím, napíšte nám presný názov obce (prípadne IČO a webovú adresu) a vybrané dokumenty/služby, prípadne objednávku odošlite priamo cez kalkulačku na https://festivo.sk. Následne sa pustíme do spracovania a upresníme Vám harmonogram dodania.`,
    };
  }

  // Faktické FAQ otázky obcí (ceny, DPH, VO, formát dodania, GDPR, PHSR)
  const faqParts: string[] = [];
  if (mentionsDiag || mentionsPrice) {
    faqParts.push(
      "• Orientačný cenník FESTIVO.SK (ceny sú konečné, nie sme platcom DPH):\n  – GDPR AI Diagnostika webu a zverejnených dokumentov: 50 € (0 €, ak sa nenájde incident)\n  – AI Diagnostika webu, zverejnených povinných dokumentov: 50 €\n  – VZN, smernice a poriadky na mieru podľa náročnosti: 99 € (trhový poriadok, čistota/zeleň, ihrisko), 129 € (dane/KO, odpady, sociálne služby, pohrebisko, ZFK, organizačný/pracovný poriadok, zásady odmeňovania, štatút, rokovací poriadok OZ), 179 € (nájomné byty ŠFRB, účtovníctvo, GDPR smernica, majetok, obeh dokladov, inventarizácia, whistleblowing) alebo 249 € (registratúra, smernica o VO do 50 000 €)\n  – Povodňový plán záchranných prác obce: 399 €\n  – Komunitný plán sociálnych služieb obce: 499 €\n  – Program hospodárskeho rozvoja a sociálneho rozvoja obce (PHSR / PRO): 799 €\n  – Plán povinných revízií a kontrol majetku: na mieru • Strážca termínov podľa plánu: 50 € / mes.\n  – Zefektívnenie procesov & Nasadenie AI automatizácií: na mieru"
    );
  }
  if (mentionsVat) {
    faqParts.push(
      "• DPH: Nie sme platcom DPH, takže všetky uvedené sumy sú pre obec konečné."
    );
  }
  if (mentionsProcurement) {
    faqParts.push(
      "• Verejné obstarávanie: Služby je možné objednať jednoducho priamou objednávkou v režime zákazky malého rozsahu podľa § 1 ods. 14 zákona č. 343/2015 Z. z. (limit do 50 000 € bez DPH). Faktúru vystavujeme so splatnosťou 14 dní po dodaní."
    );
  }
  if (mentionsFormat) {
    faqParts.push(
      "• Formát dodania dokumentov: Každé VZN aj internú/účtovnú smernicu dodávame v čistom PDF aj v plne editovateľnom formáte Microsoft Word (.DOCX), a to vrátane dôvodovej správy a návrhu uznesenia OZ (pri VZN) alebo krycieho listu ZFK (pri smernici). Termín dodania dohodneme individuálne podľa rozsahu."
    );
  }
  if (mentionsGdpr && !mentionsPrice) {
    faqParts.push(
      "• GDPR diagnostika obecného webu (50 €): Automatizovane aj odborne preveríme zverejnené zmluvy, faktúry, uznesenia a PDF dokumenty od účinnosti GDPR (25. 5. 2018) na výskyt neanonymizovaných rodných čísel, čísel OP, podpisov alebo osobných IBAN-ov. Ak sa na webe nenájde žiadny incident, služba je pre obec bezplatná (0 €)."
    );
  }
  if (mentionsPhsr && !mentionsPrice) {
    faqParts.push(
      "• PHSR / Program rozvoja obce (799 €): Spracujeme kompletný strategický dokument v súlade so zákonom č. 539/2008 Z. z. o podpore regionálneho rozvoja vrátane vstupného dotazníka pre starostu a vzoru oznámenia o strategickom dokumente (SEA)."
    );
  }

  if (faqParts.length > 0 && !hasComplexEscalation) {
    return {
      category: "AUTO_REPLY_FAQ",
      confidence: 90,
      summary: `Otázka z ${params.matchedMunicipalityName || params.senderEmail} ohľadom podmienok, cenníka, DPH, VO alebo rozsahu služieb – AI pripravila presnú odpoveď.`,
      draftSubject: replySubj,
      draftBody: `${greeting}\n\nďakujeme za Váš dopyt pre ${obecLabel}. Nižšie zasielame presné odpovede k našim službám:\n\n${faqParts.join(
        "\n\n"
      )}\n\nVšetky služby aj presnú kalkulačku si môžete pozrieť na https://festivo.sk (Všeobecné obchodné podmienky: https://festivo.sk/obchodne-podmienky).\n\nAk budete chcieť vypracovať niektorú z diagnostík alebo konkrétne VZN/smernice, stačí odpísať na tento e-mail.`,
    };
  }

  return {
    category: "ESCALATE_TO_FOUNDER",
    confidence: 65,
    summary: `Správa od ${params.matchedMunicipalityName || params.senderEmail} vyžaduje krátku kontrolu pred odoslaním odpovede.`,
    draftSubject: replySubj,
    draftBody: `${greeting}\n\nďakujeme za Vašu správu pre FESTIVO.SK.\n\nPozrieme sa na Vašu požiadavku pre ${obecLabel} a čoskoro sa Vám ozveme s konkrétnymi detailmi.\n\nAktuálnu ponuku služieb (GDPR diagnostika 50 €, AI Diagnostika 50 €, VZN a smernice od 99 € do 249 €, Povodňový plán 399 €, KPSS 499 €, PHSR 799 €, Strážca revízií 50 €/mes. – nie sme platcom DPH) nájdete aj na https://festivo.sk.`,
  };
}

async function classifyAndDraftWithGemini(params: {
  fromRaw: string;
  senderEmail: string;
  matchedMunicipalityName: string | null;
  subject: string;
  bodyText: string;
  settings: FestivoInboxSettings;
}): Promise<{
  category: FestivoInboxCategory;
  confidence: number;
  summary: string;
  draftSubject: string;
  draftBody: string;
} | null> {
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!geminiKey) return null;

  const prompt = `Si AI asistent pre komunikáciu so slovenskými obcami a mestami v projekte FESTIVO.SK.
Používaj VÝHRADNE overené fakty nižšie. Nikdy si nevymýšľaj služby, ceny ani lehoty.

${FESTIVO_KNOWLEDGE_BASE}

VLASTNÉ POKYNY ADMINISTRÁTORA:
${params.settings.customAiInstructions || DEFAULT_INBOX_SETTINGS.customAiInstructions}

${
  params.matchedMunicipalityName
    ? `ZHODA V DATABÁZE FESTIVO: Odosielateľ patrí k obci/mestu "${params.matchedMunicipalityName}".`
    : ""
}

PRIJATÝ E-MAIL:
Od: ${params.fromRaw || params.senderEmail}
Predmet: ${params.subject}
Text správy:
${params.bodyText.slice(0, 6000) || "(prázdne telo správy)"}

ÚLOHA:
Klasifikuj správu do JEDNEJ presnej kategórie:
1. "IGNORE_NOISE": spam, reklama, automatická odpoveď (OOO), systémová notifikácia.
2. "UNSUBSCRIBE_STOP": obec žiada odhlásenie, STOP, alebo stručne odmieta spoluprácu bez ďalších otázok.
3. "AUTO_REPLY_FAQ": štandardná otázka na cenník, DPH, verejné obstarávanie (§ 1 ods. 14 ZVO), rozsah služieb, formát dodania (PDF/DOCX), GDPR garanciu 0 € alebo PHSR, na ktorú sa dá 100 % bezpečne odpovedať z overených faktov vyššie.
4. "HOT_MUNICIPAL_LEAD": obec alebo mesto prejavilo záujem o služby, pýta si cenovú ponuku/objednávku/diagnostiku/VZN/smernice/PHSR.
5. "ESCALATE_TO_FOUNDER": sťažnosť, reklamácia, nejasná alebo individuálna požiadavka, prosba o telefonát/stretnutie, zmluva/príloha vyžadujúca človeka, alebo ak si nie si istý na aspoň 85 %.

Vráť VÝHRADNE čistý JSON s týmito kľúčmi:
{
  "category": "IGNORE_NOISE" | "UNSUBSCRIBE_STOP" | "AUTO_REPLY_FAQ" | "HOT_MUNICIPAL_LEAD" | "ESCALATE_TO_FOUNDER",
  "confidence": 0-100,
  "summary_sk": "1-2 stručné vety po slovensky, kto píše a čo žiada",
  "reply_subject": "Re: ...",
  "reply_body": "Zdvorilá profesionálna odpoveď v slovenčine bez podpisu na konci (prázdny reťazec pre IGNORE_NOISE). Nikdy nesľubuj 48h ani tvorbu webu."
}`;

  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
            },
          }),
          signal: AbortSignal.timeout(20000),
        }
      );
      if (!res.ok) continue;

      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const parsed = JSON.parse(raw);

      const catRaw = String(parsed.category || "").toUpperCase();
      const allowedCats: FestivoInboxCategory[] = [
        "IGNORE_NOISE",
        "UNSUBSCRIBE_STOP",
        "AUTO_REPLY_FAQ",
        "HOT_MUNICIPAL_LEAD",
        "ESCALATE_TO_FOUNDER",
      ];
      const category: FestivoInboxCategory = allowedCats.includes(
        catRaw as FestivoInboxCategory
      )
        ? (catRaw as FestivoInboxCategory)
        : "ESCALATE_TO_FOUNDER";

      const confidence = Math.max(0, Math.min(100, Number(parsed.confidence || 0)));
      const finalCategory =
        category === "AUTO_REPLY_FAQ" && confidence < params.settings.minConfidenceForAutoReply
          ? "ESCALATE_TO_FOUNDER"
          : category;

      return {
        category: finalCategory,
        confidence,
        summary: String(parsed.summary_sk || "Správa bola zanalyzovaná AI modelom.").trim(),
        draftSubject: String(parsed.reply_subject || `Re: ${params.subject}`).trim(),
        draftBody: String(parsed.reply_body || "").trim(),
      };
    } catch {
      // skúsi záložný model alebo lokálny NLP engine
    }
  }

  return null;
}

async function classifyAndDraftFestivoEmail(params: {
  fromRaw: string;
  senderEmail: string;
  senderName: string;
  ownMailboxEmail: string;
  matchedMunicipalityName: string | null;
  subject: string;
  bodyText: string;
  isAutoReplyHeader?: boolean;
  settings: FestivoInboxSettings;
}): Promise<{
  category: FestivoInboxCategory;
  confidence: number;
  aiEngine: "gemini" | "slovak-municipal-nlp" | "fast-rule";
  summary: string;
  draftSubject: string;
  draftBody: string;
}> {
  const noise = isNoiseOrAutoResponder({
    senderEmail: params.senderEmail,
    ownMailboxEmail: params.ownMailboxEmail,
    subject: params.subject,
    bodyText: params.bodyText,
    isAutoReplyHeader: params.isAutoReplyHeader,
  });
  if (noise.isNoise) {
    return {
      category: "IGNORE_NOISE",
      confidence: 99,
      aiEngine: "fast-rule",
      summary: noise.reason,
      draftSubject: `Re: ${params.subject}`,
      draftBody: "",
    };
  }

  const stop = isStopOrNotInterestedReply(params.subject, params.bodyText);
  if (stop.isStop) {
    return {
      category: "UNSUBSCRIBE_STOP",
      confidence: 98,
      aiEngine: "fast-rule",
      summary: stop.reason,
      draftSubject: `Re: ${params.subject}`,
      draftBody: "",
    };
  }

  const geminiResult = await classifyAndDraftWithGemini({
    fromRaw: params.fromRaw,
    senderEmail: params.senderEmail,
    matchedMunicipalityName: params.matchedMunicipalityName,
    subject: params.subject,
    bodyText: params.bodyText,
    settings: params.settings,
  });

  if (geminiResult) {
    return {
      ...geminiResult,
      aiEngine: "gemini",
      draftBody: ensureSignature(geminiResult.draftBody, params.settings.replySignature),
    };
  }

  const nlpResult = classifyWithSlovakMunicipalNlp({
    senderEmail: params.senderEmail,
    senderName: params.senderName,
    matchedMunicipalityName: params.matchedMunicipalityName,
    subject: params.subject,
    bodyText: params.bodyText,
    customInstructions: params.settings.customAiInstructions,
  });

  return {
    ...nlpResult,
    aiEngine: "slovak-municipal-nlp",
    draftBody: ensureSignature(nlpResult.draftBody, params.settings.replySignature),
  };
}

function buildHtmlReply(textBody: string): string {
  return `<div style="font-family: Arial, sans-serif; max-width: 620px; color: #0f172a; line-height: 1.6; font-size: 14px;">${escapeHtml(
    textBody
  ).replace(/\n/g, "<br/>")}</div>`;
}

async function processInboundEmailRecord(
  state: FestivoInboxState,
  input: {
    imapUid?: number;
    mailboxKey?: string;
    messageId: string;
    inReplyTo?: string;
    references?: string;
    fromRaw: string;
    senderEmail: string;
    senderName: string;
    recipientEmail: string;
    subject: string;
    bodyText: string;
    attachments: Array<{ filename: string; contentType: string; sizeApprox: number }>;
    isAutoReplyHeader?: boolean;
    receivedAt: string;
    ownMailboxEmail: string;
    isSimulated?: boolean;
  }
): Promise<{ added: boolean; message?: FestivoInboxMessage }> {
  // Deduplikácia podľa messageId alebo mailboxKey + imapUid
  if (!input.isSimulated) {
    const exists = state.messages.some(
      (m) =>
        (input.messageId && m.messageId === input.messageId) ||
        (input.imapUid &&
          input.mailboxKey &&
          m.imapUid === input.imapUid &&
          m.mailboxKey === input.mailboxKey)
    );
    if (exists) return { added: false };
  }

  // 0. Prioritná detekcia skutočných nedoručiteľných správ (Hard Bounce) a automatické vyradenie adresy
  const bounce = detectBounceAndExtractFailedRecipients({
    senderEmail: input.senderEmail,
    subject: input.subject,
    bodyText: input.bodyText,
    ownMailboxEmail: input.ownMailboxEmail,
  });

  if (bounce.isBounce) {
    let bounceMunicipalityName: string | null = null;
    for (const failedEm of bounce.failedEmails) {
      if (!input.isSimulated) {
        const bRes = await markMunicipalityBouncedByEmail(
          failedEm,
          bounce.diagnosticSummary
        ).catch(() => ({ matched: false, municipalityName: undefined }));
        if (!bounceMunicipalityName && bRes.municipalityName) {
          bounceMunicipalityName = bRes.municipalityName;
        }
      }
      if (!bounceMunicipalityName) {
        const matchedFailed = await findMunicipalityContactByEmail(failedEm).catch(() => null);
        if (matchedFailed?.municipalityName) {
          bounceMunicipalityName = matchedFailed.municipalityName;
        }
      }
    }

    const bounceRecord: FestivoInboxMessage = {
      id: crypto.randomUUID(),
      imapUid: input.imapUid,
      mailboxKey: input.mailboxKey,
      messageId: input.messageId,
      inReplyTo: input.inReplyTo,
      references: input.references,
      senderEmail: input.senderEmail,
      senderName: input.senderName,
      recipientEmail: input.recipientEmail,
      matchedMunicipalityName: bounceMunicipalityName,
      subject: input.subject,
      bodyText: input.bodyText,
      attachments: input.attachments,
      category: "IGNORE_NOISE",
      confidence: 99,
      aiEngine: "fast-rule",
      aiSummary:
        bounce.failedEmails.length > 0
          ? `⚠️ Nedoručiteľný e-mail (Hard Bounce): ${bounce.failedEmails.join(", ")} – adresa bola automaticky vyradená z ďalších kampaní (${bounce.diagnosticSummary}).`
          : `⚠️ Nedoručiteľná správa (Bounce): ${bounce.diagnosticSummary}`,
      aiDraftSubject: "",
      aiDraftReply: "",
      aiReplySent: null,
      status: "UNSUBSCRIBED",
      escalatedToFounder: false,
      isBounce: true,
      bouncedRecipients: bounce.failedEmails,
      receivedAt: input.receivedAt,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      isSimulated: Boolean(input.isSimulated),
    };

    state.messages.unshift(bounceRecord);
    return { added: true, message: bounceRecord };
  }

  const matchedContact = await findMunicipalityContactByEmail(input.senderEmail);
  const matchedMunicipalityName = matchedContact?.municipalityName || null;

  const triage = await classifyAndDraftFestivoEmail({
    fromRaw: input.fromRaw,
    senderEmail: input.senderEmail,
    senderName: input.senderName,
    ownMailboxEmail: input.ownMailboxEmail,
    matchedMunicipalityName,
    subject: input.subject,
    bodyText: input.bodyText,
    isAutoReplyHeader: input.isAutoReplyHeader,
    settings: state.settings,
  });

  let status: FestivoInboxStatus = "ESCALATED";
  let escalatedToFounder = true;
  let aiReplySent: string | null = null;

  if (triage.category === "IGNORE_NOISE") {
    status = "IGNORED";
    escalatedToFounder = false;
  } else if (triage.category === "UNSUBSCRIBE_STOP") {
    status = "UNSUBSCRIBED";
    escalatedToFounder = false;
    if (!input.isSimulated) {
      await unsubscribeMunicipalityByEmail(
        input.senderEmail,
        "STOP / Nezáujem z Inboxu"
      ).catch(() => {});
    }
  } else if (triage.category === "AUTO_REPLY_FAQ") {
    const canAutoSend =
      !input.isSimulated &&
      state.settings.aiAutoReplyEnabled &&
      state.settings.autoReplyFaq &&
      triage.confidence >= state.settings.minConfidenceForAutoReply &&
      Boolean(triage.draftBody);

    if (canAutoSend) {
      const sendRes = await sendOutboundFestivoEmail({
        to: input.senderEmail,
        subject: triage.draftSubject,
        text: triage.draftBody,
        html: buildHtmlReply(triage.draftBody),
        inReplyTo: input.messageId,
        references: input.references
          ? `${input.references} ${input.messageId}`
          : input.messageId,
      });
      if (sendRes.ok) {
        status = "AUTO_REPLIED";
        aiReplySent = triage.draftBody;
        escalatedToFounder = false;
      }
    }
  } else if (triage.category === "HOT_MUNICIPAL_LEAD") {
    escalatedToFounder = true;
    const canAutoAck =
      !input.isSimulated &&
      state.settings.aiAutoReplyEnabled &&
      state.settings.autoAcknowledgeHotLead &&
      triage.confidence >= state.settings.minConfidenceForAutoReply &&
      Boolean(triage.draftBody);

    if (canAutoAck) {
      const sendRes = await sendOutboundFestivoEmail({
        to: input.senderEmail,
        subject: triage.draftSubject,
        text: triage.draftBody,
        html: buildHtmlReply(triage.draftBody),
        inReplyTo: input.messageId,
        references: input.references
          ? `${input.references} ${input.messageId}`
          : input.messageId,
      });
      if (sendRes.ok) {
        status = "AUTO_REPLIED";
        aiReplySent = triage.draftBody;
      }
    }
  }

  // Upozornenie zakladateľovi pri eskalácii / horúcom leade
  if (
    !input.isSimulated &&
    escalatedToFounder &&
    state.settings.alertFounderEmail.includes("@")
  ) {
    const tag =
      triage.category === "HOT_MUNICIPAL_LEAD" ? "ZÁUJEM OBCE" : "NA VYBAVENIE";
    const alertText = [
      `[${tag}] Nová správa vo Festivo Smart Inboxe`,
      `Od: ${input.senderName ? `${input.senderName} <${input.senderEmail}>` : input.senderEmail}`,
      matchedMunicipalityName ? `Obec v databáze: ${matchedMunicipalityName}` : "",
      `Predmet: ${input.subject}`,
      `AI Zhrnutie (${triage.confidence}%): ${triage.summary}`,
      "",
      "--- Text správy ---",
      input.bodyText.slice(0, 1500),
      "",
      "--- Navrhnutá odpoveď (pripravená v /studio) ---",
      triage.draftBody,
    ]
      .filter(Boolean)
      .join("\n");

    await sendOutboundFestivoEmail({
      to: state.settings.alertFounderEmail,
      subject: `[Festivo ${tag}] ${matchedMunicipalityName || input.senderEmail} – ${input.subject}`,
      text: alertText,
      replyToOverride: input.senderEmail,
    }).catch(() => {});
  }

  const record: FestivoInboxMessage = {
    id: crypto.randomUUID(),
    imapUid: input.imapUid,
    mailboxKey: input.mailboxKey,
    messageId: input.messageId,
    inReplyTo: input.inReplyTo,
    references: input.references,
    senderEmail: input.senderEmail,
    senderName: input.senderName,
    recipientEmail: input.recipientEmail,
    matchedMunicipalityName,
    subject: input.subject,
    bodyText: input.bodyText,
    attachments: input.attachments,
    category: triage.category,
    confidence: triage.confidence,
    aiEngine: triage.aiEngine,
    aiSummary: triage.summary,
    aiDraftSubject: triage.draftSubject,
    aiDraftReply: triage.draftBody,
    aiReplySent,
    status,
    escalatedToFounder,
    receivedAt: input.receivedAt,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    isSimulated: Boolean(input.isSimulated),
  };

  state.messages.unshift(record);
  return { added: true, message: record };
}

export async function syncZohoInboxNow(): Promise<{
  ok: boolean;
  message: string;
  importedCount: number;
  autoRepliedCount: number;
  state: SafeInboxStateForClient;
}> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);

  if (!creds.configured) {
    return {
      ok: false,
      message:
        "Najprv si nastavte Zoho Mail / SMTP schránku v záložke „5. Cold Email & Kampane Obcí“.",
      importedCount: 0,
      autoRepliedCount: 0,
      state: await getInboxStateForClient(),
    };
  }

  const mailboxKey = (creds.user || creds.fromEmail).toLowerCase();
  const sinceUid = state.settings.lastSeenUidByMailbox[mailboxKey] || 0;
  const hosts = resolveImapHosts(state.settings.imapHost, creds.smtpHost);

  const fetchRes = await fetchZohoInboxMessages({
    hosts,
    port: state.settings.imapPort || 993,
    user: creds.user,
    pass: creds.pass,
    sinceUid,
    maxMessages: 30,
  });

  state.settings.lastImapSyncAt = new Date().toISOString();

  if (!fetchRes.ok) {
    state.settings.lastImapSyncError = fetchRes.error || "Chyba IMAP pripojenia.";
    await saveInboxState(state);
    return {
      ok: false,
      message: state.settings.lastImapSyncError,
      importedCount: 0,
      autoRepliedCount: 0,
      state: await getInboxStateForClient(),
    };
  }

  let importedCount = 0;
  let autoRepliedCount = 0;

  for (const mail of fetchRes.messages) {
    const res = await processInboundEmailRecord(state, {
      imapUid: mail.imapUid,
      mailboxKey,
      messageId: mail.messageId,
      inReplyTo: mail.inReplyTo,
      references: mail.references,
      fromRaw: mail.fromRaw,
      senderEmail: mail.senderEmail,
      senderName: mail.senderName,
      recipientEmail: mail.recipientEmail || creds.fromEmail,
      subject: mail.subject,
      bodyText: mail.textBody,
      attachments: mail.attachments,
      isAutoReplyHeader: mail.isAutoReplyHeader,
      receivedAt: mail.dateIso,
      ownMailboxEmail: creds.fromEmail || creds.user,
    });
    if (res.added) {
      importedCount++;
      if (res.message?.status === "AUTO_REPLIED") {
        autoRepliedCount++;
      }
    }
  }

  if (fetchRes.highestUid > sinceUid) {
    state.settings.lastSeenUidByMailbox[mailboxKey] = fetchRes.highestUid;
  }
  state.settings.lastImapSyncError = null;
  await saveInboxState(state);

  return {
    ok: true,
    message:
      importedCount > 0
        ? `Synchronizácia Zoho (${fetchRes.hostUsed}) úspešná: stiahnutých ${importedCount} nových správ (AI automaticky odpísala na ${autoRepliedCount}).`
        : `Synchronizácia Zoho (${fetchRes.hostUsed}) úspešná – žiadne nové neprečítané správy v INBOXe.`,
    importedCount,
    autoRepliedCount,
    state: await getInboxStateForClient(),
  };
}

export async function syncZohoInboxIfConfiguredForCron(): Promise<{
  ran: boolean;
  importedCount: number;
  error?: string;
}> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);
  if (!creds.configured || !state.settings.autoSyncOnCron) {
    return { ran: false, importedCount: 0 };
  }
  const res = await syncZohoInboxNow();
  return {
    ran: true,
    importedCount: res.importedCount,
    error: res.ok ? undefined : res.message,
  };
}

export async function sendManualInboxReply(params: {
  id: string;
  replyText: string;
  replySubject?: string;
}): Promise<{ ok: boolean; message: string; state: SafeInboxStateForClient }> {
  const state = await loadInboxState();
  const target = state.messages.find((m) => m.id === params.id);
  if (!target) {
    return {
      ok: false,
      message: "Správa sa v Inboxe nenašla.",
      state: await getInboxStateForClient(),
    };
  }

  const cleanReply = String(params.replyText || "").trim();
  if (!cleanReply) {
    return {
      ok: false,
      message: "Text odpovede nemôže byť prázdny.",
      state: await getInboxStateForClient(),
    };
  }

  const subj =
    String(params.replySubject || "").trim() ||
    target.aiDraftSubject ||
    (/^re:/i.test(target.subject) ? target.subject : `Re: ${target.subject}`);

  const sendRes = await sendOutboundFestivoEmail({
    to: target.senderEmail,
    subject: subj,
    text: cleanReply,
    html: buildHtmlReply(cleanReply),
    inReplyTo: target.messageId,
    references: target.references
      ? `${target.references} ${target.messageId}`
      : target.messageId,
  });

  if (!sendRes.ok) {
    return {
      ok: false,
      message: sendRes.error || "Odoslanie odpovede zlyhalo.",
      state: await getInboxStateForClient(),
    };
  }

  target.aiDraftReply = cleanReply;
  target.aiDraftSubject = subj;
  target.aiReplySent = cleanReply;
  target.status = "RESOLVED";
  target.resolvedAt = new Date().toISOString();
  await saveInboxState(state);

  return {
    ok: true,
    message: `Odpoveď bola úspešne odoslaná na ${target.senderEmail} a správa označená ako vybavená.`,
    state: await getInboxStateForClient(),
  };
}

export async function regenerateMessageAiDraft(id: string): Promise<{
  ok: boolean;
  message: string;
  state: SafeInboxStateForClient;
}> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);
  const target = state.messages.find((m) => m.id === id);
  if (!target) {
    return {
      ok: false,
      message: "Správa sa nenašla.",
      state: await getInboxStateForClient(),
    };
  }

  const triage = await classifyAndDraftFestivoEmail({
    fromRaw: target.senderName
      ? `${target.senderName} <${target.senderEmail}>`
      : target.senderEmail,
    senderEmail: target.senderEmail,
    senderName: target.senderName,
    ownMailboxEmail: creds.fromEmail || creds.user,
    matchedMunicipalityName: target.matchedMunicipalityName,
    subject: target.subject,
    bodyText: target.bodyText,
    settings: state.settings,
  });

  target.category = triage.category;
  target.confidence = triage.confidence;
  target.aiEngine = triage.aiEngine;
  target.aiSummary = triage.summary;
  target.aiDraftSubject = triage.draftSubject;
  target.aiDraftReply = triage.draftBody;
  await saveInboxState(state);

  return {
    ok: true,
    message: "AI vygenerovala nový návrh odpovede podľa aktuálnych pravidiel.",
    state: await getInboxStateForClient(),
  };
}

export async function simulateInboundEmail(params: {
  from: string;
  subject: string;
  bodyText: string;
}): Promise<{
  ok: boolean;
  message: string;
  createdMessage?: FestivoInboxMessage;
  state: SafeInboxStateForClient;
}> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);
  const parsedFrom = parseAddressString(params.from || "starosta@obec-ukazka.sk");
  const subject = String(params.subject || "Otázka k službám Festivo.sk").trim();
  const bodyText = String(params.bodyText || "").trim();

  if (!bodyText) {
    return {
      ok: false,
      message: "Zadajte text simulovaného e-mailu.",
      state: await getInboxStateForClient(),
    };
  }

  const res = await processInboundEmailRecord(state, {
    messageId: `<sim-${crypto.randomUUID()}@festivo.sk>`,
    fromRaw: params.from,
    senderEmail: parsedFrom.email,
    senderName: parsedFrom.name,
    recipientEmail: creds.fromEmail || "info@festivo.sk",
    subject,
    bodyText,
    attachments: [],
    receivedAt: new Date().toISOString(),
    ownMailboxEmail: creds.fromEmail || creds.user,
    isSimulated: true,
  });

  await saveInboxState(state);
  return {
    ok: true,
    message: `Simulácia hotová (${res.message?.category} • istota ${res.message?.confidence} %).`,
    createdMessage: res.message,
    state: await getInboxStateForClient(),
  };
}

export async function ingestExternalWebhookEmail(params: {
  from: string;
  to?: string;
  subject: string;
  text?: string;
  html?: string;
  messageId?: string;
}): Promise<{ ok: boolean; category?: FestivoInboxCategory; status?: FestivoInboxStatus }> {
  const [state, creds] = await Promise.all([
    loadInboxState(),
    getDecryptedMailboxCredentials(),
  ]);
  const parsedFrom = parseAddressString(params.from);
  const bodyText = (
    String(params.text || "").trim() || stripHtmlBasic(String(params.html || ""))
  ).slice(0, 12000);

  const res = await processInboundEmailRecord(state, {
    messageId: params.messageId || `<wh-${crypto.randomUUID()}@festivo.sk>`,
    fromRaw: params.from,
    senderEmail: parsedFrom.email,
    senderName: parsedFrom.name,
    recipientEmail: params.to || creds.fromEmail || "info@festivo.sk",
    subject: String(params.subject || "(Bez predmetu)").trim(),
    bodyText,
    attachments: [],
    receivedAt: new Date().toISOString(),
    ownMailboxEmail: creds.fromEmail || creds.user,
  });

  await saveInboxState(state);
  return {
    ok: true,
    category: res.message?.category,
    status: res.message?.status,
  };
}

export async function updateInboxSettings(
  patch: Partial<FestivoInboxSettings>
): Promise<{ ok: boolean; message: string; state: SafeInboxStateForClient }> {
  const state = await loadInboxState();

  if (patch.imapHost !== undefined) state.settings.imapHost = String(patch.imapHost).trim();
  if (patch.imapPort !== undefined) {
    state.settings.imapPort = Math.max(1, Math.min(65535, Number(patch.imapPort) || 993));
  }
  if (typeof patch.autoSyncOnCron === "boolean") {
    state.settings.autoSyncOnCron = patch.autoSyncOnCron;
  }
  if (typeof patch.aiAutoReplyEnabled === "boolean") {
    state.settings.aiAutoReplyEnabled = patch.aiAutoReplyEnabled;
  }
  if (typeof patch.autoReplyFaq === "boolean") {
    state.settings.autoReplyFaq = patch.autoReplyFaq;
  }
  if (typeof patch.autoAcknowledgeHotLead === "boolean") {
    state.settings.autoAcknowledgeHotLead = patch.autoAcknowledgeHotLead;
  }
  if (patch.minConfidenceForAutoReply !== undefined) {
    state.settings.minConfidenceForAutoReply = Math.max(
      50,
      Math.min(99, Number(patch.minConfidenceForAutoReply) || 85)
    );
  }
  if (patch.alertFounderEmail !== undefined) {
    state.settings.alertFounderEmail = String(patch.alertFounderEmail).trim();
  }
  if (patch.replySignature !== undefined) {
    state.settings.replySignature = String(patch.replySignature);
  }
  if (patch.customAiInstructions !== undefined) {
    state.settings.customAiInstructions = String(patch.customAiInstructions);
  }

  await saveInboxState(state);
  return {
    ok: true,
    message: "Nastavenia Smart AI Inboxu a automatických odpovedí boli uložené.",
    state: await getInboxStateForClient(),
  };
}

export async function updateMessageStatus(
  id: string,
  status: FestivoInboxStatus
): Promise<{ ok: boolean; state: SafeInboxStateForClient }> {
  const state = await loadInboxState();
  const target = state.messages.find((m) => m.id === id);
  if (target) {
    target.status = status;
    target.resolvedAt = status === "RESOLVED" ? new Date().toISOString() : null;
    await saveInboxState(state);
  }
  return { ok: true, state: await getInboxStateForClient() };
}

export async function deleteInboxMessage(id: string): Promise<{
  ok: boolean;
  state: SafeInboxStateForClient;
}> {
  const state = await loadInboxState();
  state.messages = state.messages.filter((m) => m.id !== id);
  await saveInboxState(state);
  return { ok: true, state: await getInboxStateForClient() };
}
