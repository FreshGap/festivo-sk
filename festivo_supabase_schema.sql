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
