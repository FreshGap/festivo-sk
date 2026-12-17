import { NextRequest, NextResponse } from "next/server";
import { LEGISLATION_LAST_REVIEWED } from "@/lib/municipalChecklist";
import { requireStudioAuth } from "@/lib/studioAuth";

interface LawCheckTarget {
  code: string;
  name: string;
  url: string;
}

const KEY_MUNICIPAL_LAWS: LawCheckTarget[] = [
  {
    code: "369/1990 Zb.",
    name: "Zákon o obecnom zriadení",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/1990/369/",
  },
  {
    code: "343/2015 Z. z.",
    name: "Zákon o verejnom obstarávaní (limit 50 000 €)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2015/343/",
  },
  {
    code: "357/2015 Z. z.",
    name: "Zákon o finančnej kontrole a audite (§ 7)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2015/357/",
  },
  {
    code: "431/2002 Z. z.",
    name: "Zákon o účtovníctve",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2002/431/",
  },
  {
    code: "582/2004 Z. z.",
    name: "Zákon o miestnych daniach a poplatku za odpady",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2004/582/",
  },
  {
    code: "79/2015 Z. z.",
    name: "Zákon o odpadoch (vrátane textilu od 1. 1. 2025)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2015/79/",
  },
  {
    code: "443/2010 Z. z.",
    name: "Zákon o dotáciách na rozvoj bývania (nájomné byty)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2010/443/",
  },
  {
    code: "54/2019 Z. z.",
    name: "Zákon o ochrane oznamovateľov (Whistleblowing)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2019/54/",
  },
  {
    code: "131/2010 Z. z.",
    name: "Zákon o pohrebníctve (pohrebiská a tlecia doba)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2010/131/",
  },
  {
    code: "539/2008 Z. z.",
    name: "Zákon o podpore regionálneho rozvoja (PHSR / PRO)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2008/539/",
  },
  {
    code: "138/1991 Zb.",
    name: "Zákon o majetku obcí (Zásady hospodárenia)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/1991/138/",
  },
  {
    code: "448/2008 Z. z.",
    name: "Zákon o sociálnych službách (VZN + Komunitný plán)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2008/448/",
  },
  {
    code: "211/2000 Z. z.",
    name: "Infozákon (CRZ zmluvy, faktúry, objednávky)",
    url: "https://www.slov-lex.sk/ezbierky/pravne-predpisy/SK/ZZ/2000/211/",
  },
];

async function checkLawOnSlovLex(law: LawCheckTarget) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(law.url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "FestivoLegislationMonitor/1.0 (+https://festivo.sk)",
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        ...law,
        reachable: false,
        statusText: `HTTP ${res.status}`,
        effectiveDateHint: null,
      };
    }

    const html = await res.text();
    // Pokus o nájdenie dátumu účinnosti v HTML stránky Slov-Lex
    const dateMatch = html.match(/Účinnosť\s*od[^0-9]{0,20}(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/i) ||
      html.match(/(\d{1,2}\.\s*\d{1,2}\.\s*202[4-9])/);

    return {
      ...law,
      reachable: true,
      statusText: "Dostupné na Slov-Lex.sk",
      effectiveDateHint: dateMatch ? dateMatch[1].replace(/\s+/g, " ") : null,
    };
  } catch {
    return {
      ...law,
      reachable: false,
      statusText: "Časový limit / nedostupné",
      effectiveDateHint: null,
    };
  }
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  const checkedAt = new Date().toISOString();
  const results = await Promise.all(KEY_MUNICIPAL_LAWS.map(checkLawOnSlovLex));
  const reachableCount = results.filter((r) => r.reachable).length;

  return NextResponse.json({
    success: true,
    checkedAt,
    baselineReviewed: LEGISLATION_LAST_REVIEWED,
    reachableCount,
    totalLaws: results.length,
    results,
  });
}
