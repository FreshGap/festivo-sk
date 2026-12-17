import { NextRequest, NextResponse } from "next/server";
import {
  generateMunicipalDocument,
  DocumentGeneratorParams,
  GeneratedMunicipalDocument,
} from "@/lib/municipalDocumentGenerator";
import {
  exportDocumentToPdfBuffer,
  exportDocumentToDocxBuffer,
  exportDocumentToDocHtmlBuffer,
} from "@/lib/documentExporter";
import { requireStudioAuth } from "@/lib/studioAuth";

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const body = await req.json();
    const format: "pdf" | "docx" | "doc" = body.format || "pdf";

    let doc: GeneratedMunicipalDocument;
    if (body.customDoc && body.customDoc.sections) {
      doc = body.customDoc as GeneratedMunicipalDocument;
    } else {
      const params = (body.params || {}) as DocumentGeneratorParams;
      doc = generateMunicipalDocument(params);
    }

    const safeFileName = (doc.fileNameBase || "Obecny-Predpis").replace(/[^a-zA-Z0-9._-]/g, "-");

    if (format === "docx") {
      const buf = exportDocumentToDocxBuffer(doc);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="${safeFileName}.docx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (format === "doc") {
      const buf = exportDocumentToDocHtmlBuffer(doc);
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type": "application/msword; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeFileName}.doc"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // Default: Native A4 PDF
    const pdfBuf = await exportDocumentToPdfBuffer(doc);
    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFileName}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("Generate document API error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Chyba pri generovaní dokumentu do PDF/Wordu.",
      },
      { status: 500 }
    );
  }
}
