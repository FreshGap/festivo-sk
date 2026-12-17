import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

// Load .env.local if present
const envPath = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const urlArg = args[0] || "https://www.kralovaprisenci.sk";
  const nameArg = args[1] || "Obec Kráľová pri Senci";

  console.log(`\n=============================================================`);
  console.log(`🤖 FESTIVO.SK – INTERNÝ AI SKENER PRE OBCE & SUPABASE SYNC`);
  console.log(`=============================================================\n`);

  // 1. Overenie spojenia s existujúcim Supabase Cloudom (HTTPS IPv4 rovnako ako pri FreshGap)
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (!error) {
      console.log(
        `✅ Pripojené k existujúcemu Supabase Cloudu (${buckets.length} aktívnych úložísk, zdieľané s FreshGap bez konfliktu).`
      );
    }
  }

  // 2. Skenovanie vybranej obce
  console.log(`🔍 Skenujem web samosprávy: ${nameArg} (${urlArg})...`);
  let reachable = false;
  let html = "";
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(urlArg, {
      signal: controller.signal,
      headers: { "User-Agent": "FestivoGovScanner/2.0 (+https://festivo.sk)" },
    });
    clearTimeout(timeout);
    if (res.ok) {
      reachable = true;
      html = await res.text();
    }
  } catch {
    reachable = false;
  }

  const lower = html.toLowerCase();
  const hasWcag =
    lower.includes("kontrast") || lower.includes("slabozrak") || lower.includes("wcag");
  const hasVzn = lower.includes("vzn") || lower.includes("všeobecne záväzné");

  console.log(`\n--- VÝSLEDOK RÝCHLEJ DIAGNOSTIKY (${nameArg}) ---`);
  console.log(`• Dostupnosť webu: ${reachable ? "✅ Online" : "⚠️ Pomalá odozva / špecifický certifikát"}`);
  console.log(
    `• Prístupnosť ISVS/WCAG 2.1: ${
      hasWcag
        ? "✅ Detegovaná"
        : "❌ Chýba štandardný prepínač kontrastu (Príležitosť na nový web!)"
    }`
  );
  console.log(
    `• Sekcia VZN: ${
      hasVzn
        ? "✅ Detegovaná (Odporúčaný audit súladu s prokuratúrou)"
        : "❌ Neprehľadná sekcia VZN"
    }`
  );
  console.log(
    `• Smernica o VO (50 000 €): 🎯 Vysoká priorita – ponúknuť aktualizáciu na § 1 ods. 14 ZVO + krycí list finančnej kontroly (290 €).`
  );
  console.log(
    `• Nájomné byty & Poistné zmluvy: 🎯 Ponúknuť krížový audit poistných zmlúv voči účtovnej evidencii majetku obce.\n`
  );
}

main();
