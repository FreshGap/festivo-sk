import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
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
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="zoznam_obci_sr_a_z.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("Download municipalities xlsx error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Chyba pri sťahovaní zoznamu obcí.",
      },
      { status: 500 }
    );
  }
}
