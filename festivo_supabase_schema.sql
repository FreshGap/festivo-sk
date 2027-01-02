-- =================================================================================
-- FESTIVO.SK – SUPABASE DATABÁZOVÁ SCHÉMA (Zdieľateľná s existujúcim Supabase účtom)
-- Všetky tabuľky majú prefix "festivo_", aby nekolidovali s tabuľkami FreshGap!
-- =================================================================================

-- 1. Tabuľka dopytov, objednávok a bezplatných AI auditov z webu festivo.sk
CREATE TABLE IF NOT EXISTS public.festivo_leads (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    audience_type TEXT NOT NULL DEFAULT 'obec', -- 'obec' alebo 'firma'
    organization_name TEXT NOT NULL,            -- napr. 'Obec Horná Dolná' alebo 'Firma s.r.o.'
    domain_or_ico TEXT,                         -- napr. 'hornadolna.sk' alebo IČO
    contact_name TEXT,                          -- napr. 'Bc. Ján Novák, starosta'
    contact_email TEXT NOT NULL,
    contact_phone TEXT,
    inquiry_type TEXT NOT NULL DEFAULT 'ai_audit', -- 'ai_audit', 'service_configurator', 'event_configurator'
    selected_services JSONB DEFAULT '[]'::jsonb,
    estimated_price_eur NUMERIC(10, 2) DEFAULT 0,
    procurement_mode TEXT,                      -- 'priama_objednavka', 'zakazka_maleho_rozsahu_do_50k'
    notes TEXT,
    status TEXT DEFAULT 'novy'                  -- 'novy', 'audit_odoslany', 'ponuka_odoslana', 'schvalene', 'fakturacia'
);

-- 2. Tabuľka naskenovaných obcí (výstupy z Interného AI Skenera obcí)
CREATE TABLE IF NOT EXISTS public.festivo_municipal_scans (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    municipality_name TEXT NOT NULL,
    website_url TEXT NOT NULL,
    mayor_name TEXT,
    mayor_email TEXT,
    audit_score INT DEFAULT 0,                  -- 0 - 100
    findings JSONB DEFAULT '{}'::jsonb,         -- zistené nedostatky (VO smernica, VZN, WCAG prístupnosť, zmluvy)
    generated_outreach_subject TEXT,
    generated_outreach_body TEXT,
    outreach_sent BOOLEAN DEFAULT FALSE,
    sent_at TIMESTAMPTZ
);

-- 3. Tabuľka subdodávateľov pre Podujatia na kľúč (FESTIVO Events AI Orchestrator)
CREATE TABLE IF NOT EXISTS public.festivo_event_suppliers (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    supplier_name TEXT NOT NULL,
    category TEXT NOT NULL,                     -- 'ozvucenie_podium', 'moderator', 'kapela_folklor', 'detske_atrakcie', 'catering', 'foto_video'
    region TEXT NOT NULL,                       -- 'Bratislavský', 'Trnavský', 'Trenčiansky', 'Nitriansky', 'Žilinský', 'Banskobystrický', 'Prešovský', 'Košický', 'Celé SR'
    contact_email TEXT,
    contact_phone TEXT,
    base_price_eur NUMERIC(10, 2),
    rating NUMERIC(3, 2) DEFAULT 5.0,
    is_active BOOLEAN DEFAULT TRUE
);

-- Indexy pre rýchle vyhľadávanie
CREATE INDEX IF NOT EXISTS idx_festivo_leads_status ON public.festivo_leads(status);
CREATE INDEX IF NOT EXISTS idx_festivo_scans_url ON public.festivo_municipal_scans(website_url);
CREATE INDEX IF NOT EXISTS idx_festivo_suppliers_cat_reg ON public.festivo_event_suppliers(category, region);

-- =================================================================================
-- 4. FESTIVO GDPR ANONYMIZÁTOR – Účty obcí, technický rok a anonymné počítadlo kreditov
-- PRÍSNE ZERO-PII / ZERO-RETENTION:
-- Dokumenty, ich obsah ANI NÁZVY SÚBOROV sa NIKDY neposielajú ani neukladajú do DB!
-- Ukladá sa iba anonymný technický záznam o odpočítaní 1 kreditu pre účel limitu obce.
-- =================================================================================

CREATE TABLE IF NOT EXISTS public.festivo_anonymizer_accounts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    municipality_name TEXT NOT NULL,
    ico TEXT NOT NULL DEFAULT '',
    contact_email TEXT NOT NULL UNIQUE,
    access_code_hash TEXT NOT NULL,
    plan_name TEXT NOT NULL DEFAULT 'Ročný balík (60 € / rok)',
    annual_price_eur NUMERIC(10, 2) NOT NULL DEFAULT 60.00 CHECK (annual_price_eur >= 0),
    annual_limit INT NOT NULL DEFAULT 100 CHECK (annual_limit >= 0),
    extra_pack_docs INT NOT NULL DEFAULT 20 CHECK (extra_pack_docs >= 1),
    extra_pack_price_eur NUMERIC(10, 2) NOT NULL DEFAULT 12.00 CHECK (extra_pack_price_eur >= 0),
    purchased_extra_credits INT NOT NULL DEFAULT 0 CHECK (purchased_extra_credits >= 0),
    extra_packs_count_cycle INT NOT NULL DEFAULT 0 CHECK (extra_packs_count_cycle >= 0),
    allow_overage BOOLEAN NOT NULL DEFAULT FALSE,
    subscription_cycle INT NOT NULL DEFAULT 1 CHECK (subscription_cycle >= 1),
    awaiting_first_login BOOLEAN NOT NULL DEFAULT TRUE,
    subscription_started_at TIMESTAMPTZ NULL,
    subscription_ends_at TIMESTAMPTZ NULL,
    expiry_reminder_sent_for_end TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.festivo_anonymizer_usage (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    account_id UUID NOT NULL REFERENCES public.festivo_anonymizer_accounts(id) ON DELETE CASCADE,
    subscription_cycle INT NOT NULL DEFAULT 1,
    document_session_id TEXT NOT NULL,             -- idempotencia: PDF + DOCX export jedného dok. = 1 kredit
    file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
    export_format TEXT NOT NULL CHECK (export_format IN ('pdf', 'docx')),
    page_count INT NOT NULL DEFAULT 1 CHECK (page_count >= 1),
    auto_redactions_count INT NOT NULL DEFAULT 0 CHECK (auto_redactions_count >= 0),
    manual_redactions_count INT NOT NULL DEFAULT 0 CHECK (manual_redactions_count >= 0),
    charge_type TEXT NOT NULL CHECK (charge_type IN ('annual_base', 'extra_pack', 'overage')),
    UNIQUE (account_id, document_session_id)
);

CREATE INDEX IF NOT EXISTS idx_festivo_anon_usage_account_cycle
    ON public.festivo_anonymizer_usage(account_id, subscription_cycle, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_festivo_anon_accounts_active
    ON public.festivo_anonymizer_accounts(is_active, subscription_ends_at);

-- Povolenie Row-Level Security (prístup výhradne cez serverový service_role kľúč)
ALTER TABLE public.festivo_anonymizer_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.festivo_anonymizer_usage ENABLE ROW LEVEL SECURITY;
