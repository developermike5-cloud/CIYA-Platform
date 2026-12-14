/**
 * GET /api/certificate-pdf?id=CIYA-CERT-XXXXXXXX
 *
 * Renders the certificate as a downloadable A4-landscape PDF (300dpi-class
 * raster embedded, so it looks identical everywhere and prints cleanly).
 * Public by design; the file carries only the public facts the /verify page
 * already shows.
 */
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { getAccessToken } from "./_remindersShared";
import { certSvg, formatCertDate, normalizeCertCode } from "./_certShared";

const FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";
const projectId = () => JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}").project_id || "";

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const certId = normalizeCertCode(url.searchParams.get("id") || "");
  if (!certId) return new Response("missing or invalid certificate id", { status: 400 });

  try {
    const token = await getAccessToken();
    const pid = projectId();
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${pid}/databases/${FIRESTORE_DB}/documents/certificates/${certId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.status === 404) return new Response("certificate not found", { status: 404 });
    if (!res.ok) return new Response("lookup failed", { status: 502 });
    const doc: any = await res.json();
    const f = doc.fields || {};
    const name = String(f.studentName?.stringValue || "");
    const course = String(f.courseTitle?.stringValue || "");
    if (!name || !course) return new Response("certificate record incomplete", { status: 404 });

    const svg = certSvg({
      name,
      courseTitle: course,
      dateText: formatCertDate(f.completedAt?.stringValue),
      certId,
      cohort: String(f.cohort?.stringValue || "").trim(),
    });
    const raster = await sharp(Buffer.from(svg), { density: 150 }).png({ compressionLevel: 9 }).toBuffer();
    const pdf = await PDFDocument.create();
    pdf.setTitle(`CIY Academy Certificate of Completion - ${name}`);
    pdf.setProducer("CIY Academy");
    const page = pdf.addPage([841.89, 595.28]);
    const img = await pdf.embedPng(raster);
    page.drawImage(img, { x: 0, y: 0, width: 841.89, height: 595.28 });
    const bytes = await pdf.save();
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="CIYA-Certificate-${certId.slice(10)}.pdf"`,
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  } catch (err) {
    console.error("certificate-pdf:", (err as Error).message);
    return new Response("render failed", { status: 500 });
  }
};
