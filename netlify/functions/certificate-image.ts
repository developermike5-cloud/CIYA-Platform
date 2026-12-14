/**
 * GET /api/certificate-image?id=CIYA-CERT-XXXXXXXX
 *
 * Renders the CIY Academy certificate for a verification code as PNG.
 * Public by design (the certificate is a shareable document and the same
 * facts are on the public /verify page); reads the live Firestore record so
 * re-issued or corrected data always shows. Cached hard: certificates are
 * immutable once issued.
 */
import sharp from "sharp";
import { getAccessToken } from "./_remindersShared";
import { certSvg, formatCertDate, cohortLabel, normalizeCertCode } from "./_certShared";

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
      cohort: cohortLabelFromDoc(f),
    });
    const png = await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toBuffer();
    return new Response(png, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400, s-maxage=604800",
      },
    });
  } catch (err) {
    console.error("certificate-image:", (err as Error).message);
    return new Response("render failed", { status: 500 });
  }
};

function cohortLabelFromDoc(f: any): string {
  const v = String(f.cohort?.stringValue || "").trim();
  return v;
}
