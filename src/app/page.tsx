"use client";

import React, { useState } from "react";
import Link from "next/link";
import { DEFAULT_ANONYMIZER_PLAN, formatEur } from "@/lib/anonymizerConfig";

interface ServiceItem {
  id: string;
  pillar: "gov" | "digital";
  title: string;
  subtitle: string;
  price: number;
  isMonthly?: boolean;
  isPerDocumentSelector?: boolean;
  isCustomQuote?: boolean;
  deliverables: string[];
}

interface PricedDocumentItem {
  id: string;
  group: string;
  title: string;
  price: number;
}

const PRICED_DOCUMENT_TIERS: {
  price: number;
  categoryLabel: string;
  items: PricedDocumentItem[];
}[] = [
  {
    price: 99,
    categoryLabel: "Kategória po 99 €",
    items: [
      { id: "vzn-trhovy-poriadok", group: "VZN", title: "VZN o trhovom poriadku", price: 99 },
      {
        id: "vzn-cistota-prevadzka",
        group: "VZN",
        title: "VZN o udržiavaní čistoty, zeleni a čase predaja",
        price: 99,
      },
      {
        id: "poriadok-ihrisko",
        group: "Poriadok",
        title: "Prevádzkový poriadok multifunkčného ihriska",
        price: 99,
      },
    ],
  },
  {
    price: 129,
    categoryLabel: "Kategória po 129 €",
    items: [
      {
        id: "vzn-dane-poplatky",
        group: "VZN",
        title: "VZN o miestnych daniach a poplatku za KO a DSO",
        price: 129,
      },
      { id: "vzn-odpady", group: "VZN", title: "VZN o nakladaní s KO a DSO", price: 129 },
      {
        id: "vzn-socialne-sluzby",
        group: "VZN",
        title: "VZN o poskytovaní sociálnych služieb a úhradách",
        price: 129,
      },
      {
        id: "vzn-pohrebisko",
        group: "VZN",
        title: "VZN – Prevádzkový poriadok pohrebiska + cenník",
        price: 129,
      },
      {
        id: "smernica-zfk",
        group: "Smernica",
        title: "Smernica o základnej finančnej kontrole – ZFK",
        price: 129,
      },
      { id: "organizacny-poriadok", group: "Poriadok", title: "Organizačný poriadok", price: 129 },
      { id: "pracovny-poriadok", group: "Poriadok", title: "Pracovný poriadok", price: 129 },
      { id: "zasady-odmenovania", group: "Norma", title: "Zásady odmeňovania", price: 129 },
      { id: "statut-obce", group: "Norma", title: "Štatút obce", price: 129 },
      { id: "rokovaci-poriadok-oz", group: "Poriadok", title: "Rokovací poriadok OZ", price: 129 },
    ],
  },
  {
    price: 179,
    categoryLabel: "Kategória po 179 €",
    items: [
      {
        id: "vzn-byty",
        group: "VZN",
        title: "VZN o prideľovaní nájomných bytov (ŠFRB / obecné)",
        price: 179,
      },
      {
        id: "smernica-uctovnictvo",
        group: "Smernica",
        title: "Smernica o vedení účtovníctva a účtovnom rozvrhu",
        price: 179,
      },
      {
        id: "smernica-gdpr",
        group: "Smernica",
        title: "Bezpečnostná smernica GDPR",
        price: 179,
      },
      {
        id: "predpis-zasady-majetok",
        group: "Norma",
        title: "Zásady hospodárenia s majetkom obce",
        price: 179,
      },
      {
        id: "smernica-obeh",
        group: "Smernica",
        title: "Smernica o obehu účt. dokladov, majetku a FK",
        price: 179,
      },
      {
        id: "smernica-inventarizacia",
        group: "Smernica",
        title: "Smernica o inventarizácii + Odpisový plán",
        price: 179,
      },
      {
        id: "smernica-whistleblowing",
        group: "Smernica",
        title: "Smernica o sťažnostiach a Whistleblowingu",
        price: 179,
      },
    ],
  },
  {
    price: 249,
    categoryLabel: "Kategória po 249 €",
    items: [
      {
        id: "smernica-registratura",
        group: "Poriadok",
        title: "Registratúrny poriadok a registratúrny plán obce",
        price: 249,
      },
      {
        id: "smernica-vo-50k",
        group: "Smernica",
        title: "Smernica o verejnom obstarávaní (limit 50 000 €)",
        price: 249,
      },
    ],
  },
  {
    price: 399,
    categoryLabel: "Kategória po 399 €",
    items: [
      {
        id: "plan-povodnovy",
        group: "Plán",
        title: "Povodňový plán záchranných prác obce",
        price: 399,
      },
    ],
  },
  {
    price: 499,
    categoryLabel: "Kategória po 499 €",
    items: [
      {
        id: "plan-komunitny-socialny",
        group: "Plán",
        title: "Komunitný plán sociálnych služieb obce",
        price: 499,
      },
    ],
  },
  {
    price: 799,
    categoryLabel: "Kategória po 799 €",
    items: [
      {
        id: "plan-phsr",
        group: "Plán",
        title: "Program hospodárskeho rozvoja a sociálneho rozvoja obce (PHSR / PRO)",
        price: 799,
      },
    ],
  },
];

const ALL_PRICED_DOCUMENTS: PricedDocumentItem[] = PRICED_DOCUMENT_TIERS.flatMap(
  (tier) => tier.items
);

const SERVICE_CATALOG: ServiceItem[] = [
  {
    id: "gdpr-anonymizator",
    pillar: "digital",
    title: `GDPR Anonymizátor zmlúv a zápisníc – Ročný balík (${DEFAULT_ANONYMIZER_PLAN.annualLimit} dok./rok)`,
    subtitle: `${formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)} / technický rok (${DEFAULT_ANONYMIZER_PLAN.annualLimit} dokumentov), ďalších ${DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dok. za ${formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}. 100 % Zero-PII v prehliadači.`,
    price: DEFAULT_ANONYMIZER_PLAN.annualPriceEur,
    isMonthly: false,
    deliverables: [
      `Technický rok (365 dní od prvého prihlásenia): ${DEFAULT_ANONYMIZER_PLAN.annualLimit} dokumentov za ${formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)} (konečná cena), doobjednávka +${DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dok. za ${formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}`,
      "Automatické označenie RČ, OP, pasu/VP, súkromného IBAN-u, adries, kontaktov FO a údajov podľa čl. 9 GDPR + ručný Čierny štetec na podpisy",
      "Prísne Zero-PII / Zero Retention: dokumenty, osobné údaje ani názvy súborov sa nikdy neodosielajú ani neukladajú na server",
      "Vlastný prístupový odkaz festivo.sk/anonymizator a samostatné počítadlo limitu pre každú obec",
    ],
  },
  {
    id: "wcag-audit-pristupnosti",
    pillar: "gov",
    title: "Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti na kľúč (MIRRI 78/2020 & WCAG 2.1 AA)",
    subtitle:
      "Kompletný balík: kontrola webu a PDF príloh + zadanie pre webmastra + hotové Vyhlásenie o prístupnosti (PDF/DOCX/HTML) a metodika pre úrad",
    price: 79,
    deliverables: [
      "Overenie platnosti Vyhlásenia o prístupnosti (kontrola MIRRI SR namiesto neplatného ÚPVII, spätná väzba, aktuálnosť)",
      "Kontrola WCAG 2.1 AA bariér (alt texty, jazyk stránky, mobilný zoom, nadpisy, popisky formulárov, prázdne odkazy) a test vzorky PDF (textové vs. slepé skeny)",
      "Vypracovanie kompletného zákonného Vyhlásenia o prístupnosti (PDF, DOCX + HTML kód na web) a interného metodického pokynu pre zamestnancov úradu",
      "PDF Report + hotový technický zoznam úloh pre správcu webu (webmastra)",
    ],
  },
  {
    id: "gdpr-ai-diagnostika",
    pillar: "gov",
    title: "GDPR AI Diagnostika webu a zverejnených dokumentov",
    subtitle:
      "Hĺbkové prehľadanie webu a PDF príloh. Garancia: ak sa nenájde žiadny incident, neplatíte!",
    price: 50,
    deliverables: [
      "Hĺbkové prehľadanie podstránok a zverejnených PDF dokumentov (zmluvy, faktúry, uznesenia, zápisnice OZ)",
      "Odhalenie nezákonne zverejnených rodných čísel, dátumov narodenia, čísel OP, súkromných kontaktov a neanonymizovaných skenov",
      "PDF Report s presnými URL linkami, názvom dokumentu, citáciou GDPR a krokom na okamžitú nápravu",
      "Férová garancia: Ak náš systém a kontrola neodhalia žiadny GDPR incident, službu vám nebudeme fakturovať (0 €)",
    ],
  },
  {
    id: "ai-diagnostika-obce",
    pillar: "gov",
    title: "AI Diagnostika webu, zverejnených povinných dokumentov",
    subtitle:
      "Kompletná kontrola verejne zverejnených VZN, povinných plánov, smerníc a zverejňovacích povinností obce",
    price: 50,
    deliverables: [
      "Kontrola verejne zverejnených VZN, povinných strategických plánov (PHSR, KPSS, Povodňový plán) a smerníc",
      "Preverenie aktuálnosti Smernice o verejnom obstarávaní (limit 50 000 € bez DPH) a zákonných náležitostí",
      "Prehľadný výstupný report s konkrétnymi odporúčaniami na doplnenie alebo aktualizáciu dokumentov",
    ],
  },
  {
    id: "dokumenty-na-mieru",
    pillar: "gov",
    title: "Tvorba a aktualizácia VZN, smerníc a povinných plánov na mieru",
    subtitle:
      "Vyberte si presné dokumenty podľa cenových kategórií (99 € / 129 € / 179 € / 249 € / 399 € / 499 € / 799 €)",
    price: 99,
    isPerDocumentSelector: true,
    deliverables: [
      "Každý dokument je pripravený presne na mieru obce/mesta v súlade s platnou legislatívou (PDF + editovateľný Word DOCX)",
      "Pri VZN vrátane dôvodovej správy a návrhu uznesenia OZ; pri smerniciach vrátane krycieho listu základnej finančnej kontroly",
    ],
  },
  {
    id: "plan-revizii-majetku",
    pillar: "gov",
    title: "Vypracovanie plánu povinných revízií a kontrol majetku obce",
    subtitle:
      "Zmapovanie obecného majetku a zostavenie prehľadného harmonogramu zákonných revízií a kontrol",
    price: 0,
    isCustomQuote: true,
    deliverables: [
      "Zmapovanie obecných budov a zariadení (KD, škola, MŠ, požiarna zbrojnica, nájomné byty, ihriská)",
      "Určenie všetkých povinných revízií, periodických kontrol a ich zákonných lehôt",
      "Prehľadný individuálny plán revízií a kontrol pripravený pre každodennú správu obce",
    ],
  },
  {
    id: "strazca-terminov-revizii",
    pillar: "digital",
    title: "Strážca termínov povinných revízií a kontrol podľa plánu",
    subtitle:
      "Priebežné sledovanie lehôt a včasné upozornenia pred vypršaním povinných revízií a kontrol",
    price: 50,
    isMonthly: true,
    deliverables: [
      "Digitálna evidencia a priebežné stráženie termínov všetkých revízií a kontrol podľa plánu obce",
      "Včasné upozornenia pred koncom platnosti revízií a odporúčanie ďalšieho postupu",
      "Pokoj pre starostu a úrad – žiadny zmeškaný termín pri kontrole",
    ],
  },
  {
    id: "ai-procesna-kontrola",
    pillar: "gov",
    title: "Zefektívnenie procesov & Nasadenie AI automatizácií do praxe",
    subtitle:
      "Automatizácia administratívy, šablóny rozhodnutí, infožiadostí a vnútorných postupov",
    price: 0,
    isCustomQuote: true,
    deliverables: [
      "Nastavenie AI šablón pre rýchlu prípravu odpovedí na infožiadosti (zákon č. 211/2000 Z. z.) a úradnú korešpondenciu",
      "Zjednodušenie a automatizácia obehu dokladov, evidencie a opakujúcich sa tabuliek",
      "Zaškolenie pracovníkov obecného úradu na bezpečné používanie AI v praxi (úspora 10+ hodín týždenne)",
    ],
  },
];

export default function FestivoHomePage() {
  const [fontScale, setFontScale] = useState<"normal" | "large" | "xlarge">("normal");
  const [highContrast, setHighContrast] = useState(false);

  // Interactive Calculator State
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([
    "ai-diagnostika-obce",
  ]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([
    "smernica-vo-50k",
  ]);

  // Lead Form State
  const GDPR_FOCUS_LABEL =
    "GDPR AI Diagnostika dokumentov na webe (+50 € – ak sa nič nenájde, neplatíte)";
  const [diagnostikaMode, setDiagnostikaMode] = useState<"obec" | "gdpr">("obec");
  const [orgName, setOrgName] = useState("");
  const [domainOrIco, setDomainOrIco] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [vopAccepted, setVopAccepted] = useState(true);
  const [auditFocus, setAuditFocus] = useState<string[]>([
    "Zverejnené VZN a Smernica o VO (limit 50 000 €)",
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Accessibility Handlers
  const handleFontScale = (scale: "normal" | "large" | "xlarge") => {
    setFontScale(scale);
    const html = document.documentElement;
    html.classList.remove("font-large", "font-xlarge");
    if (scale === "large") html.classList.add("font-large");
    if (scale === "xlarge") html.classList.add("font-xlarge");
  };

  const toggleHighContrast = () => {
    const next = !highContrast;
    setHighContrast(next);
    document.documentElement.classList.toggle("high-contrast", next);
  };

  // Toggle service in calculator
  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleDocItem = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAuditFocus = (item: string) => {
    setAuditFocus((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item]
    );
  };

  // Calculate Service Total
  const customDocsTotal = ALL_PRICED_DOCUMENTS.filter((d) =>
    selectedDocIds.includes(d.id)
  ).reduce((sum, d) => sum + d.price, 0);

  const oneTimeTotal =
    SERVICE_CATALOG.filter(
      (s) =>
        selectedServiceIds.includes(s.id) &&
        !s.isMonthly &&
        !s.isPerDocumentSelector &&
        !s.isCustomQuote
    ).reduce((sum, s) => sum + s.price, 0) + customDocsTotal;

  const monthlyTotal = SERVICE_CATALOG.filter(
    (s) => selectedServiceIds.includes(s.id) && s.isMonthly
  ).reduce((sum, s) => sum + s.price, 0);

  const hasCustomQuoteSelected = SERVICE_CATALOG.some(
    (s) => s.isCustomQuote && selectedServiceIds.includes(s.id)
  );

  // Transfer calculator selection to form
  const transferToForm = () => {
    const names = SERVICE_CATALOG.filter(
      (s) => selectedServiceIds.includes(s.id) && !s.isPerDocumentSelector
    ).map((s) =>
      s.isCustomQuote
        ? `${s.title} (kalkulácia na mieru)`
        : `${s.title} (${s.price} €${s.isMonthly ? "/mes." : ""})`
    );

    if (selectedDocIds.length > 0) {
      const docTitles = ALL_PRICED_DOCUMENTS.filter((d) => selectedDocIds.includes(d.id)).map(
        (d) => `  • ${d.title} (${d.price} €)`
      );
      names.push(
        `VZN, smernice a plány na mieru (${selectedDocIds.length} ks = ${customDocsTotal} €):\n${docTitles.join(
          "\n"
        )}`
      );
    }

    setNotes(
      `Vybraná konfigurácia služieb:\n- ${names.join("\n- ")}\nCelkom jednorazovo: ${oneTimeTotal} € (konečná cena)${
        monthlyTotal > 0 ? ` + ${monthlyTotal} €/mes. (Strážca termínov revízií)` : ""
      }${hasCustomQuoteSelected ? " + položky na mieru" : ""}`
    );
    const el = document.getElementById("ai-audit-form");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  const includeGdprInDiagnostika = auditFocus.includes(GDPR_FOCUS_LABEL);
  const hasNonGdprFocus = auditFocus.some((item) => item !== GDPR_FOCUS_LABEL);
  const isStandaloneGdpr = (diagnostikaMode === "gdpr" || includeGdprInDiagnostika) && !hasNonGdprFocus;
  const diagnostikaPrice = isStandaloneGdpr ? 50 : includeGdprInDiagnostika ? 100 : 50;

  const openDiagnostikaForm = (mode: "obec" | "gdpr") => {
    setDiagnostikaMode(mode);
    setSubmitSuccess(null);
    if (mode === "gdpr") {
      setAuditFocus([GDPR_FOCUS_LABEL]);
    } else {
      setAuditFocus([
        "Zverejnené VZN a Smernica o VO (limit 50 000 €)",
      ]);
    }
    const el = document.getElementById("ai-audit-form");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  // Submit Lead Form
  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vopAccepted) {
      setSubmitError("Pred odoslaním prosím potvrďte súhlas s Obchodnými podmienkami.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    const isFromCalculator = notes.includes("Vybraná konfigurácia");
    const finalPrice = isFromCalculator ? oneTimeTotal : diagnostikaPrice;
    const submittedServices = isFromCalculator
      ? [
          ...selectedServiceIds.filter((id) => id !== "balik-vzn-ucto"),
          ...selectedDocIds,
          ...auditFocus,
        ]
      : [...auditFocus];

    try {
      const res = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audienceType: "obec",
          organizationName: orgName,
          domainOrIco,
          contactName,
          contactEmail,
          contactPhone,
          inquiryType: isFromCalculator
            ? "service_configurator"
            : isStandaloneGdpr
            ? "gdpr_diagnostika"
            : "ai_control",
          selectedServices: submittedServices,
          estimatedPriceEur: finalPrice,
          procurementMode:
            finalPrice <= 5000 ? "priama_objednavka" : "zakazka_maleho_rozsahu_do_50k",
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Chyba pri odosielaní formulára.");
      }
      setSubmitSuccess(
        `Ďakujeme! Vaša požiadavka pre „${orgName}“ bola uložená do systému Festivo.sk. Po spracovaní Vám odošleme výsledky kontroly a návrh riešenia.`
      );
      setOrgName("");
      setDomainOrIco("");
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "Nepodarilo sa odoslať dopyt.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 1. TOP TRUST & ACCESSIBILITY BAR (ISVS / WCAG 2.1 LIVE PROOF) */}
      <div className="bg-slate-950 text-slate-200 text-xs border-b border-slate-800 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-400">
              <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
              🇸🇰 100 % súlad s legislatívou SR a účtovníctvom verejnej správy
            </span>
            <span className="hidden md:inline text-slate-500">|</span>
            <span className="hidden md:inline text-slate-300">
              🏛️ Zákazky malého rozsahu do <strong>50 000 € bez DPH</strong> (§ 1 ods. 14 ZVO)
            </span>
          </div>

          {/* eGov Accessibility Switcher + Link to AI Studio */}
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-slate-400 hidden sm:inline mr-1">Prístupnosť (WCAG 2.1):</span>
            <button
              type="button"
              onClick={() => handleFontScale("normal")}
              className={`px-2 py-0.5 rounded border text-xs font-bold transition ${
                fontScale === "normal"
                  ? "bg-teal-600 text-white border-teal-500"
                  : "bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500"
              }`}
              title="Štandardná veľkosť písma"
            >
              A
            </button>
            <button
              type="button"
              onClick={() => handleFontScale("large")}
              className={`px-2 py-0.5 rounded border text-xs font-bold transition ${
                fontScale === "large"
                  ? "bg-teal-600 text-white border-teal-500"
                  : "bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500"
              }`}
              title="Zväčšené písmo pre lepšiu čitateľnosť"
            >
              A+
            </button>
            <button
              type="button"
              onClick={() => handleFontScale("xlarge")}
              className={`px-2 py-0.5 rounded border text-xs font-bold transition ${
                fontScale === "xlarge"
                  ? "bg-teal-600 text-white border-teal-500"
                  : "bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500"
              }`}
              title="Maximálna veľkosť písma"
            >
              A++
            </button>
            <button
              type="button"
              onClick={toggleHighContrast}
              className={`px-2.5 py-0.5 rounded border text-xs font-semibold transition ${
                highContrast
                  ? "bg-yellow-400 text-black border-yellow-300"
                  : "bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500"
              }`}
              title="Režim pre slabozrakých podľa štandardov ISVS"
            >
              ◐ Kontrast
            </button>
          </div>
        </div>
      </div>

      {/* 2. STICKY NAVIGATION HEADER */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-xs no-print hc-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 group">
            <img
              src="/festivo-logo-light.svg"
              alt="Festivo.sk Logo"
              className="h-12 w-auto object-contain"
            />
          </Link>

          <nav className="hidden lg:flex items-center gap-7 text-sm font-semibold text-slate-700">
            <a href="#prax-z-uradu" className="hover:text-teal-600 transition">
              Prax z obecného úradu
            </a>
            <a href="#kalkulacka" className="hover:text-teal-600 transition">
              AI Kalkulačka &amp; VO
            </a>
            <Link href="/anonymizator" className="hover:text-teal-600 transition">
              GDPR Anonymizátor
            </Link>
            <Link href="/obchodne-podmienky" className="hover:text-teal-600 transition">
              Obchodné podmienky
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openDiagnostikaForm("obec")}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-gradient-to-r from-blue-900 to-teal-600 hover:from-blue-800 hover:to-teal-500 text-white font-bold text-xs sm:text-sm whitespace-nowrap shadow-md shadow-teal-900/15 transition transform hover:-translate-y-0.5 cursor-pointer"
            >
              <span>🔍 AI Diagnostika</span>
            </button>
            <button
              type="button"
              onClick={() => openDiagnostikaForm("gdpr")}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-bold text-xs sm:text-sm whitespace-nowrap shadow-md shadow-rose-900/15 transition transform hover:-translate-y-0.5 cursor-pointer"
            >
              <span>🛡️ GDPR Skener</span>
            </button>
          </div>
        </div>
      </header>

      {/* 3. HERO SECTION (100 % ZAMERANÉ NA SAMOSPRÁVU – OBCE A MESTÁ) */}
      <section className="relative overflow-hidden bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-white pt-12 pb-20 lg:pt-16 lg:pb-24">
        <div className="absolute inset-0 opacity-15 pointer-events-none bg-[radial-gradient(#2dd4bf_1px,transparent_1px)] [background-size:28px_28px]" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-teal-300 text-xs font-semibold">
                <span>✨ Prax z obecného úradu &amp; účtovníctva verejnej správy + AI Agenti</span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-[52px] font-extrabold tracking-tight leading-[1.12]">
                Moderná obec bez byrokracie.{" "}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-teal-300 via-cyan-300 to-amber-300">
                  Od VZN, smerníc a PHSR až po strážcu revízií a AI automatizácie.
                </span>
              </h1>
              <p className="text-lg text-slate-300 leading-relaxed max-w-2xl">
                Poznáme obecný úrad zvnútra – od správy majetku, nájomných bytov (ŠFRB) a poistných
                zmlúv až po účtovníctvo vo verejnej správe. Dnes túto prax spájame s{" "}
                <strong className="text-white">AI agentmi a automatizáciou</strong>, aby sme
                starostom a úradom dodávali predpisy, presné diagnostiky a spoľahlivú podporu.{" "}
                <strong className="text-teal-300">
                  Našou najväčšou výhodou je zautomatizovanie a zefektívňovanie procesov.
                </strong>
              </p>

              {/* CTA Buttons */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <button
                  type="button"
                  onClick={() => openDiagnostikaForm("obec")}
                  className="px-6 py-4 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold text-sm sm:text-base shadow-lg shadow-amber-500/25 transition transform hover:-translate-y-0.5 cursor-pointer"
                >
                  🔍 AI Diagnostika obce za 50 €
                </button>
                <button
                  type="button"
                  onClick={() => openDiagnostikaForm("gdpr")}
                  className="px-6 py-4 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 text-white font-extrabold text-sm sm:text-base shadow-lg shadow-rose-500/25 transition transform hover:-translate-y-0.5 cursor-pointer"
                >
                  🛡️ GDPR diagnostika webu za 50 €
                </button>
                <a
                  href="#kalkulacka"
                  className="px-6 py-4 rounded-2xl bg-slate-800/90 hover:bg-slate-800 border border-slate-600 text-white font-bold text-sm sm:text-base transition"
                >
                  📋 Spočítať rozpočet v AI Kalkulačke
                </a>
              </div>

              {/* Key Trust Metrics */}
              <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-800/90">
                <div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-teal-400">Na mieru</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Hotové VZN, smernice a PHSR pripravené na schválenie
                  </div>
                </div>
                <div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-amber-400">do 50 000 €</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Zákazky malého rozsahu bez zložitého VO (§ 1 ods. 14)
                  </div>
                </div>
                <div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-cyan-400">100 % súlad</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    S rozpočtovou klasifikáciou, finančnou kontrolou a ISVS
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Live Interactive Diagnostic Card */}
            <div className="lg:col-span-5">
              <div className="bg-slate-900/90 border border-slate-700/80 rounded-3xl p-6 sm:p-7 shadow-2xl relative">
                <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
                  <div>
                    <span className="text-[11px] font-mono uppercase tracking-wider text-teal-400 block">
                      FESTIVO AI ENGINE v2.6
                    </span>
                    <h2 className="text-lg font-bold text-white mt-0.5">
                      Čo všetko pre vašu obec vyriešime pod 1 strechou?
                    </h2>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold border border-emerald-500/30">
                    Na kľúč
                  </span>
                </div>

                <div className="space-y-3.5 text-sm">
                  <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700/70 flex items-start gap-3.5">
                    <span className="text-xl mt-0.5">⚖️</span>
                    <div>
                      <div className="font-bold text-white">
                        1. VZN, Smernice, Nájomné byty (ŠFRB) &amp; Účto
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        Tvorba VZN bez protestov prokuratúry, smernice o VO do 50 000 €, obeh
                        účtovných dokladov, vyúčtovanie nájomných bytov a prevádzkové poriadky
                        majetku.
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-slate-700/70 flex items-start gap-3.5">
                    <span className="text-xl mt-0.5">🛠️</span>
                    <div>
                      <div className="font-bold text-white">
                        2. Plán revízií, Strážca termínov &amp; AI automatizácie
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        Vypracovanie plánu povinných revízií majetku, priebežné stráženie termínov
                        (50 €/mes.) a nasadenie AI automatizácií do praxe úradu.
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-800/70 border border-amber-500/40 flex items-start gap-3.5">
                    <span className="text-xl mt-0.5">🛡️</span>
                    <div>
                      <div className="font-bold text-amber-300">
                        3. AI Diagnostika &amp; GDPR kontrola webu
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        AI Diagnostika legislatívnych povinností obce (50 €) a hĺbková GDPR kontrola
                        dokumentov na webe (50 € – 0 € ak bez nálezu).
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span>Pripravené na okamžitú elektronickú fakturáciu (IS EFA)</span>
                  <a href="#prax-z-uradu" className="text-teal-400 font-bold hover:underline">
                    Naša prax &rarr;
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. INSIDER CREDIBILITY SECTION: "POZNÁME OBECNÝ ÚRAD ZVNÚTRA" */}
      <section id="prax-z-uradu" className="py-16 lg:py-20 bg-white border-b border-slate-200 hc-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-3xl mx-auto text-center mb-12">
            <span className="inline-block px-3.5 py-1 rounded-full bg-blue-50 text-blue-900 border border-blue-200 text-xs font-extrabold uppercase tracking-wider mb-3">
              Naša unikátna výhoda oproti bežným agentúram
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
              Nepredávame teoretické šablóny.{" "}
              <span className="text-teal-700">
                Prešli sme si obecným úradom od základov až po účtovníctvo.
              </span>
            </h2>
            <p className="text-slate-600 mt-3 text-base leading-relaxed">
              Bežný programátor netuší, čo je rozpočtová klasifikácia, ŠFRB alebo základná finančná
              kontrola. Bežný právny portál vám zas nenaprogramuje AI automatizáciu ani nepostráži
              termíny povinných revízií. V <strong>Festivo.sk</strong> spájame roky reálnej praxe zo
              samosprávy s najmodernejšími AI agentmi.
            </p>
          </div>

          <div className="grid md:grid-cols-5 gap-5">
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-teal-500 transition hc-card">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 font-extrabold flex items-center justify-center text-lg mb-3">
                1.
              </div>
              <h3 className="font-bold text-slate-900 text-base">
                Údržba majetku a verejnej zelene
              </h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Začínali sme priamo v teréne pri údržbe obecného majetku a zelene. Presne vieme, ako
                nastaviť <strong>prevádzkové poriadky zberných dvorov, cintorínov a športovísk</strong>{" "}
                tak, aby fungovali v reálnom živote obce.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-teal-500 transition hc-card">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-900 font-extrabold flex items-center justify-center text-lg mb-3">
                2.
              </div>
              <h3 className="font-bold text-slate-900 text-base">
                Správa obecných nájomných bytov
              </h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Praktická skúsenosť s kompletnou agendou nájomných bytov: od{" "}
                <strong>VZN o prideľovaní bytov (ŠFRB / zákon č. 443/2010 Z. z.)</strong>, domových
                poriadkov a zábezpek až po ročné vyúčtovania.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-teal-500 transition hc-card">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-900 font-extrabold flex items-center justify-center text-lg mb-3">
                3.
              </div>
              <h3 className="font-bold text-slate-900 text-base">
                Správa zmlúv a agendy úradu
              </h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Poznáme zmluvnú a poisťovaciu agendu obcí z praxe. Vieme, ako nastaviť{" "}
                <strong>prehľadnú evidenciu zmlúv, termínov a administratívnych procesov</strong> tak,
                aby mal úrad v papieroch absolútny poriadok.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-teal-500 transition hc-card">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 font-extrabold flex items-center justify-center text-lg mb-3">
                4.
              </div>
              <h3 className="font-bold text-slate-900 text-base">
                Prevádzka budov a zákonné lehoty
              </h3>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Rozumieme starostiam s povinnými revíziami obecných budov (KD, škola, MŠ, zbrojnica,
                ihriská), kontrolám a <strong>zverejňovacím povinnostiam obce</strong>. Nastavíme a
                postrážime termíny revízií a kontrol za vás.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-blue-950 text-white border border-teal-500/40 shadow-lg">
              <div className="w-10 h-10 rounded-xl bg-teal-500 text-slate-950 font-extrabold flex items-center justify-center text-lg mb-3">
                5.
              </div>
              <h3 className="font-bold text-teal-300 text-base">
                Účtovníctvo verejnej správy + AI Agenti
              </h3>
              <p className="text-xs text-slate-200 mt-2 leading-relaxed">
                Aktuálne pôsobíme v <strong>účtovníctve verejnej správy</strong> a budujeme{" "}
                <strong>AI agentov</strong>. Každá naša smernica, VZN aj PHSR 100 % sedí pre
                účtáreň, finančnú kontrolu a hlavného kontrolóra!
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. INTERACTIVE CONFIGURATOR & PUBLIC PROCUREMENT INDICATOR */}
      <section id="kalkulacka" className="py-16 lg:py-24 bg-white border-y border-slate-200 hc-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <span className="inline-block px-3.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-extrabold uppercase tracking-wider mb-3">
              Interaktívny Konfigurátor &amp; Kontrola limitov VO
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900">
              Naklikajte si služby a ihneď zistite cenu aj režim obstarávania
            </h2>
            <p className="text-slate-600 mt-2 text-sm sm:text-base">
              Systém vám automaticky ukáže orientačnú investíciu a či zákazka spadá pod priamu
              objednávku alebo zákazku malého rozsahu (§ 1 ods. 14 ZVO).
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Left: Checkboxes */}
            <div className="lg:col-span-8 space-y-3.5">
              {SERVICE_CATALOG.map((service) => {
                if (service.isPerDocumentSelector) {
                  const hasSelectedDocs = selectedDocIds.length > 0;
                  return (
                    <div
                      key={service.id}
                      className={`p-5 rounded-2xl border transition hc-card ${
                        hasSelectedDocs
                          ? "bg-teal-50/60 border-teal-600 shadow-sm"
                          : "bg-slate-50/70 border-slate-200"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="font-extrabold text-slate-900 text-base">
                            {service.title}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{service.subtitle}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-extrabold text-slate-900">
                            {hasSelectedDocs ? `${customDocsTotal} €` : "od 99 € / ks"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {hasSelectedDocs
                              ? `${selectedDocIds.length} dok. • konečná cena`
                              : "vyberte dokumenty nižšie"}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-200/80 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-700">
                            Zaškrtnite VZN, smernice a plány na vypracovanie ({selectedDocIds.length} vybraných):
                          </span>
                          {hasSelectedDocs && (
                            <button
                              type="button"
                              onClick={() => setSelectedDocIds([])}
                              className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
                            >
                              Odznačiť všetko
                            </button>
                          )}
                        </div>

                        <div className="space-y-4">
                          {PRICED_DOCUMENT_TIERS.map((tier) => (
                            <div key={tier.price} className="space-y-1.5">
                              <div className="flex items-center justify-between px-1">
                                <span className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                                  {tier.categoryLabel}
                                </span>
                                <span className="text-xs font-bold text-slate-500">
                                  {tier.items.length}{" "}
                                  {tier.items.length === 1
                                    ? "dokument"
                                    : tier.items.length <= 4
                                    ? "dokumenty"
                                    : "dokumentov"}
                                </span>
                              </div>
                              <div className="space-y-1.5">
                                {tier.items.map((doc) => {
                                  const docChecked = selectedDocIds.includes(doc.id);
                                  return (
                                    <label
                                      key={doc.id}
                                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs cursor-pointer transition ${
                                        docChecked
                                          ? "bg-white border-teal-600 text-slate-900 font-semibold shadow-2xs"
                                          : "bg-white/70 border-slate-200 text-slate-700 hover:border-slate-300"
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5">
                                        <input
                                          type="checkbox"
                                          checked={docChecked}
                                          onChange={() => toggleDocItem(doc.id)}
                                          className="w-4 h-4 accent-teal-600 rounded cursor-pointer shrink-0"
                                        />
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">
                                          {doc.group}
                                        </span>
                                        <span>{doc.title}</span>
                                      </div>
                                      <span className="font-extrabold text-teal-800 shrink-0">
                                        {doc.price} €
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                }

                const checked = selectedServiceIds.includes(service.id);
                return (
                  <div
                    key={service.id}
                    onClick={() => toggleService(service.id)}
                    className={`p-5 rounded-2xl border transition cursor-pointer hc-card ${
                      checked
                        ? "bg-teal-50/60 border-teal-600 shadow-sm"
                        : "bg-slate-50/70 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {}}
                          className="mt-1 w-5 h-5 accent-teal-600 rounded cursor-pointer"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-slate-900 text-base">
                              {service.title}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{service.subtitle}</p>
                          {checked && (
                            <ul className="mt-3 space-y-1 text-xs text-teal-900 bg-white/80 p-3 rounded-xl border border-teal-200/80">
                              {service.deliverables.map((d, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="text-teal-600 font-bold">✓</span>
                                  <span>{d}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {service.isCustomQuote ? (
                          <>
                            <div className="text-base font-extrabold text-slate-900">Na mieru</div>
                            <div className="text-[11px] text-slate-500 max-w-[175px] leading-tight mt-0.5">
                              kalkulácia podľa náročnosti a požiadaviek na mieru
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-lg font-extrabold text-slate-900">
                              {service.price} €
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {service.isMonthly
                                ? "/ mesiac • konečná cena"
                                : "jednorazovo • konečná cena"}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Summary & VO Indicator */}
            <div className="lg:col-span-4 space-y-6 sticky top-24">
              <div className="bg-slate-900 text-white rounded-3xl p-6 sm:p-7 shadow-xl border border-slate-800">
                <div className="text-xs font-mono uppercase tracking-wider text-teal-400">
                  Zhrnutie konfigurácie
                </div>
                <h3 className="text-xl font-extrabold mt-1">Váš balík pre obec na mieru</h3>

                <div className="my-5 py-4 border-y border-slate-800 space-y-3">
                  <div className="flex justify-between items-baseline">
                    <span className="text-sm text-slate-300">Jednorazové služby spolu:</span>
                    <span className="text-2xl font-extrabold text-white">
                      {oneTimeTotal.toLocaleString("sk-SK")} €{" "}
                      <span className="text-xs font-normal text-slate-400">konečná cena</span>
                    </span>
                  </div>
                  {monthlyTotal > 0 && (
                    <div className="flex justify-between items-baseline">
                      <span className="text-sm text-slate-300">
                        Mesačná služba (Strážca revízií):
                      </span>
                      <span className="text-lg font-bold text-teal-400">
                        {monthlyTotal} € / mes.
                      </span>
                    </div>
                  )}
                  {hasCustomQuoteSelected && (
                    <div className="text-xs font-semibold text-amber-300">
                      + individuálna kalkulácia na mieru (podľa vybraných služieb)
                    </div>
                  )}
                  <div className="text-[11px] text-slate-400">
                    Nie sme platcom DPH – všetky uvedené ceny sú konečné.
                  </div>
                </div>

                {/* Public Procurement Status Box */}
                <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 mb-6">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-xs uppercase tracking-wider">
                    <span>✅ Semafor verejného obstarávania</span>
                  </div>
                  <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
                    {oneTimeTotal <= 5000 ? (
                      <>
                        Hodnota zákazky (<strong>{oneTimeTotal} €</strong>) je hlboko pod limitom{" "}
                        <strong>50 000 € (§ 1 ods. 14 ZVO)</strong>. Vo väčšine obcí spadá pod{" "}
                        <strong>priamu objednávku starostu</strong> bez nutnosti zložitého
                        obstarávania!
                      </>
                    ) : (
                      <>
                        Zákazka spadá do <strong>zákaziek malého rozsahu do 50 000 € bez DPH</strong>{" "}
                        (mimo zákona o VO). Pripravíme vám aj kompletné podklady k jednoduchému
                        prieskumu trhu a finančnej kontrole.
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={transferToForm}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-teal-400 to-emerald-500 hover:from-teal-300 hover:to-emerald-400 text-slate-950 font-extrabold text-sm shadow-lg transition cursor-pointer"
                >
                  Preniesť konfiguráciu do dopytu &rarr;
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. LEAD MAGNET FORM: AI DIAGNOSTIKA OBCE ZA 50 € */}
      <section
        id="ai-audit-form"
        className="py-16 lg:py-24 bg-gradient-to-b from-slate-900 to-slate-950 text-white"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <div className="bg-slate-900/90 border border-teal-500/30 rounded-3xl p-6 sm:p-10 shadow-2xl">
            <div className="text-center max-w-2xl mx-auto mb-8">
              <div className="inline-flex items-center gap-2 p-1 rounded-2xl bg-slate-950 border border-slate-800 mb-4">
                <button
                  type="button"
                  onClick={() => openDiagnostikaForm("obec")}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    !isStandaloneGdpr
                      ? "bg-amber-400 text-slate-950 shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  🔍 AI Diagnostika obce (50 €)
                </button>
                <button
                  type="button"
                  onClick={() => openDiagnostikaForm("gdpr")}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    isStandaloneGdpr
                      ? "bg-rose-500 text-white shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  🛡️ GDPR diagnostika webu (50 €)
                </button>
              </div>
              <div>
                <span
                  className={`inline-block px-3.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider mb-3 ${
                    isStandaloneGdpr
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-teal-500/20 text-teal-300"
                  }`}
                >
                  {isStandaloneGdpr
                    ? "GDPR AI Diagnostika webu a PDF dokumentov • 50 € (0 € ak bez nálezu)"
                    : "AI Diagnostika plnenia legislatívnych povinností • 50 € (konečná cena)"}
                </span>
              </div>
              <h2 className="text-2xl sm:text-4xl font-extrabold">
                {isStandaloneGdpr
                  ? "GDPR diagnostika webu vašej obce za 50 €"
                  : "AI Diagnostika vašej obce za 50 €"}
              </h2>
              <p className="text-slate-300 text-sm mt-2">
                {isStandaloneGdpr ? (
                  <>
                    Zadajte webovú adresu obce. Hĺbkovo preskenujeme podstránky aj zverejnené PDF
                    zmluvy, faktúry a zápisnice OZ od 25. 5. 2018.{" "}
                    <strong className="text-amber-300">
                      Férová garancia: ak sa na webe nenájde žiadny GDPR incident, neplatíte nič
                      (0 €).
                    </strong>
                  </>
                ) : (
                  <>
                    Zadajte doménu alebo názov obce. Preveríme verejne zverejnené VZN, Smernicu o
                    verejnom obstarávaní (limit 50 000 €) a povinné dokumenty obce.{" "}
                    Pri doplnkovej GDPR kontrole (+50 €) platíte len vtedy, ak sa nájde reálny
                    incident.
                  </>
                )}
              </p>
            </div>

            {submitSuccess ? (
              <div className="p-6 rounded-2xl bg-emerald-500/20 border border-emerald-400 text-emerald-200 text-center space-y-3">
                <div className="text-2xl font-extrabold text-white">
                  ✅ Požiadavka úspešne prijatá!
                </div>
                <p className="text-sm">{submitSuccess}</p>
                <button
                  type="button"
                  onClick={() => setSubmitSuccess(null)}
                  className="px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Odoslať ďalšiu požiadavku
                </button>
              </div>
            ) : (
              <form onSubmit={handleLeadSubmit} className="space-y-5">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      Názov obce / mesta *
                    </label>
                    <input
                      type="text"
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="napr. Obec Horná Dolná"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      Webová stránka obce alebo IČO
                    </label>
                    <input
                      type="text"
                      value={domainOrIco}
                      onChange={(e) => setDomainOrIco(e.target.value)}
                      placeholder="napr. www.obecxyz.sk alebo IČO"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      Meno a funkcia
                    </label>
                    <input
                      type="text"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="napr. Ján Novák, starosta"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      E-mail pre zaslanie výsledkov kontroly *
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="starosta@obec.sk"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                      Telefónne číslo
                    </label>
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+421 9XX XXX XXX"
                      className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                    Čo chcete v rámci AI Diagnostiky preveriť prednostne?
                  </label>
                  <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      "Zverejnené VZN a Smernica o VO (limit 50 000 €)",
                      "GDPR AI Diagnostika dokumentov na webe (+50 € – ak sa nič nenájde, neplatíte)",
                    ].map((item) => (
                      <label
                        key={item}
                        className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer ${
                          auditFocus.includes(item)
                            ? "bg-teal-500/20 border-teal-400 text-white font-semibold"
                            : "bg-slate-950/60 border-slate-800 text-slate-400"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={auditFocus.includes(item)}
                          onChange={() => toggleAuditFocus(item)}
                          className="accent-teal-400"
                        />
                        <span>{item}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Poznámka alebo vybraná konfigurácia z kalkulačky:
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Špecifické požiadavky obce (napr. termín zasadnutia obecného zastupiteľstva, počet nájomných bytov, požiadavka na aktualizáciu konkrétneho VZN...)"
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:border-teal-400 focus:outline-none"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vopAccepted}
                    onChange={(e) => setVopAccepted(e.target.checked)}
                    className="w-4 h-4 accent-teal-400 rounded"
                  />
                  <span>
                    Odoslaním objednávky / dopytu súhlasím so{" "}
                    <Link
                      href="/obchodne-podmienky"
                      className="text-teal-300 underline font-semibold hover:text-teal-200"
                    >
                      Všeobecnými obchodnými podmienkami
                    </Link>{" "}
                    portálu Festivo.sk.
                  </span>
                </label>

                {submitError && (
                  <div className="p-3 rounded-xl bg-red-500/20 border border-red-400 text-red-200 text-xs">
                    {submitError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full py-4 rounded-2xl font-extrabold text-base shadow-xl transition cursor-pointer disabled:opacity-50 ${
                    isStandaloneGdpr
                      ? "bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 text-white"
                      : "bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950"
                  }`}
                >
                  {submitting
                    ? "Odosielam do systému Festivo..."
                    : isStandaloneGdpr
                    ? "🛡️ Objednať GDPR diagnostiku webu za 50 € (0 € ak bez nálezu)"
                    : `🚀 Objednať AI Diagnostiku${
                        includeGdprInDiagnostika ? " + GDPR kontrolu" : ""
                      } za ${diagnostikaPrice} €`}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* 8. FOOTER */}
      <footer className="bg-slate-950 text-slate-400 py-12 border-t border-slate-800 text-xs no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex flex-col items-center sm:items-start gap-2">
            <img src="/festivo-logo-dark.svg" alt="Festivo.sk" className="h-10 w-auto" />
            <p className="text-slate-500 mt-1">
              Komplexné služby pre samosprávy (obce a mestá) poháňané AI agentmi a praxou z verejnej
              správy.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#kalkulacka" className="hover:text-white">
              Kalkulačka &amp; VO
            </a>
            <a href="#ai-audit-form" className="hover:text-white">
              AI Diagnostika (50 €)
            </a>
            <Link href="/obchodne-podmienky" className="text-amber-300 hover:underline font-semibold">
              Obchodné podmienky
            </Link>
            <a href="mailto:info@festivo.sk" className="text-teal-300 hover:underline font-semibold">
              info@festivo.sk
            </a>
            <span>© {new Date().getFullYear()} FESTIVO.SK</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
