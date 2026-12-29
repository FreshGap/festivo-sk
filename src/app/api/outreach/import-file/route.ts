import { NextRequest, NextResponse } from "next/server";
import { parseSpreadsheetBuffer } from "@/lib/spreadsheetParser";
import {
  loadOutreachState,
  saveOutreachState,
  importRowsIntoState,
  toSafeClientState,
} from "@/lib/festivoOutreach";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { ok: false, error: "Nahrajte platný súbor (.csv, .xlsx alebo .xls)." },
        { status: 400 }
      );
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { ok: false, error: "Súbor je príliš veľký (max. 10 MB)." },
        { status: 400 }
      );
    }

    const fileName = file.name || "kontakty.csv";
    if (!/\.(csv|xlsx|xls|txt)$/i.test(fileName)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Nepodporovaný formát súboru. Podporované sú .csv, .xlsx, .xls a .txt.",
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const rows = parseSpreadsheetBuffer(buffer, fileName);

    if (rows.length === 0) {
      return NextResponse.json(
        { ok: false, error: "V nahratom súbore sa nenašli žiadne riadky s údajmi." },
        { status: 400 }
      );
    }

    const state = await loadOutreachState();
    const stats = importRowsIntoState(state, rows);
    await saveOutreachState(state);

    return NextResponse.json({
      ok: true,
      fileName,
      rowsParsed: rows.length,
      ...stats,
      message: `Súbor „${fileName}“ nahratý: pridaných ${stats.addedCount} nových obcí, aktualizovaných ${stats.updatedCount}${stats.repairedCount ? ` (opravených ${stats.repairedCount} zlých/unknown)` : ""}, preskočených ${stats.skippedCount}.`,
      state: toSafeClientState(state),
    });
  } catch (err: unknown) {
    console.error("Import file error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Chyba pri spracovaní nahratého súboru.",
      },
      { status: 500 }
    );
  }
}
