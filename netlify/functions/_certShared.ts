/**
 * CIYA certificate engine.
 *
 * Every student who completes a STANDARD beginner course (express clones carry
 * no certificate) gets one certificate per course, keyed by a deterministic
 * verification code CIYA-CERT-XXXXXXXX stored as the Firestore document id in
 * the `certificates` collection. The code is printed on the certificate and
 * anyone can confirm it on the public /verify page, which reads the live
 * record: name, exact course, completion date and cohort. Codes are derived
 * from sha256(uid|courseId), so re-issuing for the same student + course
 * always lands on the same document (idempotent backfills, no duplicates).
 *
 * The artwork is a single SVG template (1684x1190, the approved design) with
 * fonts embedded as base64 @font-face rules, so the same string rasterizes
 * identically everywhere:
 *   - certificate-image  -> PNG (email graphic + preview)
 *   - certificate-pdf    -> 300dpi raster wrapped in an A4-landscape PDF
 * Client access to the collection is denied by rules; all reads go through
 * the server functions with the service account.
 */
import crypto from "crypto";
import {
  FONT_PF_REG, FONT_PF_BOLD, FONT_PF_BLACK, FONT_VIBES, FONT_CORM_SEMI, FONT_CORM_ITALIC, CERT_BADGE_JPEG,
} from "./_certAssets";

const FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";

// ---- verification codes -----------------------------------------------------

// Crockford base32 without I, L, O, U: no lookalike or easily-misheard glyphs.
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Deterministic verification code for a student + course pair. */
export function certIdFor(uid: string, courseId: string): string {
  const h = crypto.createHash("sha256").update(`CIYA-CERT|${uid}|${courseId}`).digest();
  let bits = 0n;
  for (let i = 0; i < 5; i++) bits = (bits << 8n) | BigInt(h[i]);
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += CROCKFORD[Number(bits & 31n)];
    bits >>= 5n;
  }
  return `CIYA-CERT-${code}`;
}

/** Accepts CIYA-CERT-8F4K2Q, CIYACERT8F4K2Q, 8f4k2q (O/I/L mapped to 0/1/1). */
export function normalizeCertCode(raw: string): string {
  let s = String(raw || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  s = s.replace(/^CIYACERT/, "");
  s = s.replace(/O/g, "0").replace(/I/g, "1").replace(/L/g, "1");
  if (!/^[0-9A-Z]{8}$/.test(s)) return "";
  for (const ch of s) if (!CROCKFORD.includes(ch)) return "";
  return `CIYA-CERT-${s}`;
}

// ---- SVG template -----------------------------------------------------------

export type CertData = {
  name: string;
  courseTitle: string;
  dateText: string;
  certId: string;
  cohort?: string;
};

function escXml(v: string): string {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function fontFace(family: string, b64: string, weight: string, style: string): string {
  return `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${style}; ` +
    `src: url(data:font/ttf;base64,${b64}) format('truetype'); }`;
}

function certStyle(): string {
  return fontFace("Playfair Display", FONT_PF_REG, "normal", "normal") +
    fontFace("Playfair Display", FONT_PF_BOLD, "bold", "normal") +
    fontFace("Playfair Display", FONT_PF_BLACK, "900", "normal") +
    fontFace("Great Vibes", FONT_VIBES, "normal", "normal") +
    fontFace("Cormorant Garamond", FONT_CORM_SEMI, "600", "normal") +
    fontFace("Cormorant Garamond", FONT_CORM_ITALIC, "500", "italic");
}

/** Rough glyph-width estimate for auto-shrinking long names and titles. */
function estWidth(text: string, fontSize: number, ls: number, factor: number): number {
  let w = 0;
  for (const ch of text) {
    if (/[A-Z0-9]/.test(ch)) w += 0.78;
    else if (ch === " " || ch === "-") w += 0.34;
    else w += factor;
  }
  return text.length ? (w * fontSize + ls * Math.max(text.length - 1, 0)) : 0;
}

const CORNER = (x: number, y: number, sx: number, sy: number) => `
<g transform="translate(${x},${y}) scale(${sx},${sy})">
  <path d="M 0 52 L 0 0 L 52 0" stroke="#b8860b" stroke-width="2.6" fill="none"/>
  <path d="M 8 68 L 8 8 L 68 8" stroke="#14b8a6" stroke-width="1.4" fill="none" opacity="0.8"/>
  <rect x="-7" y="-7" width="14" height="14" fill="#f59e0b" transform="rotate(45 0 0)"/>
</g>`;

type DetailCol = { label: string; value: string; sub?: string };

function detailColumns(cols: DetailCol[]): string {
  const centers = cols.length === 3 ? [310, 825, 1155] : [566, 1082];
  const maxW = cols.length === 3 ? [340, 330, 290] : [420, 420];
  let out = `<g font-family="Playfair Display" text-anchor="middle">`;
  cols.forEach((col, i) => {
    const cx = centers[i];
    let fs = 25;
    const est = estWidth(col.value, fs, 0, 0.55);
    const avail = maxW[i] - 40;
    if (est > avail) fs = Math.max(15, Math.floor((fs * avail) / est));
    const lineW = Math.min(Math.max(Math.round(estWidth(col.value, fs, 0, 0.55)) + 60, 150), maxW[i]);
    out += `
<line x1="${cx - lineW / 2}" y1="872" x2="${cx + lineW / 2}" y2="872" stroke="#b8860b" stroke-width="1" opacity="0.55"/>
<text x="${cx}" y="864" font-size="15" fill="#b8860b" letter-spacing="4">${escXml(col.label)}</text>
<text x="${cx}" y="902" font-size="${fs}" font-weight="bold" fill="#0f172a">${escXml(col.value)}</text>`;
    if (col.sub) {
      out += `\n<text x="${cx}" y="926" font-size="11.5" fill="#94a3b8" letter-spacing="1.5">${escXml(col.sub)}</text>`;
    }
  });
  return out + `\n</g>`;
}

export function certSvg(d: CertData): string {
  const name = d.name.trim() || "CIYA Student";
  const course = d.courseTitle.trim().toUpperCase() || "COURSE OF STUDY";
  const nameFs = Math.min(104, Math.floor((104 * 1080) / Math.max(estWidth(name, 104, 0, 0.42), 1)));
  const courseFs = Math.min(40, Math.floor((40 * 1240) / Math.max(estWidth(course, 40, 2, 0.62), 1)));
  const cols: DetailCol[] = [
    { label: "DATE OF COMPLETION", value: d.dateText },
    { label: "CERTIFICATE ID", value: d.certId, sub: "VERIFY AT CIYACADEMY.NAME.NG/VERIFY" },
  ];
  if (d.cohort) cols.push({ label: "COHORT", value: d.cohort });

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1684" height="1190" viewBox="0 0 1684 1190">
<defs>
  <linearGradient id="goldline" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="#b8860b"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b8860b"/>
  </linearGradient>
  <linearGradient id="sealgold" x1="0%" y1="0%" x2="0%" y2="100%">
    <stop offset="0%" stop-color="#f5c04e"/><stop offset="55%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#c97b10"/>
  </linearGradient>
  <linearGradient id="tealgrad" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#14b8a6"/><stop offset="100%" stop-color="#10b981"/>
  </linearGradient>
  <radialGradient id="paper" cx="50%" cy="42%" r="78%">
    <stop offset="0%" stop-color="#fefdf9"/><stop offset="100%" stop-color="#f5eeda"/>
  </radialGradient>
  <clipPath id="wmClip"><circle cx="842" cy="592" r="170"/></clipPath>
  <clipPath id="logoClip"><circle cx="842" cy="150" r="85"/></clipPath>
  <clipPath id="sealClip"><circle cx="1466" cy="1002" r="64"/></clipPath>
</defs>
<style>${certStyle()}</style>
<rect width="1684" height="1190" fill="url(#paper)"/>
<g opacity="0.05">
  <image x="672" y="422" width="340" height="340" clip-path="url(#wmClip)" xlink:href="data:image/jpeg;base64,${CERT_BADGE_JPEG}"/>
</g>
<rect width="1684" height="1190" fill="none" stroke="#0f172a" stroke-width="18"/>
<rect x="26" y="26" width="1632" height="1138" fill="none" stroke="#b8860b" stroke-width="2.5"/>
<rect x="38" y="38" width="1608" height="1114" fill="none" stroke="#b8860b" stroke-width="1" opacity="0.7"/>
${CORNER(66, 66, 1, 1)}${CORNER(1618, 66, -1, 1)}${CORNER(66, 1124, 1, -1)}${CORNER(1618, 1124, -1, -1)}
<image x="757" y="65" width="170" height="170" clip-path="url(#logoClip)" xlink:href="data:image/jpeg;base64,${CERT_BADGE_JPEG}"/>
<circle cx="842" cy="150" r="85" fill="none" stroke="#b8860b" stroke-width="1.6" opacity="0.85"/>
<text x="842" y="415" text-anchor="middle" font-family="Playfair Display" font-weight="900" font-size="92" fill="#0f172a" letter-spacing="14">CERTIFICATE</text>
<text x="842" y="442" text-anchor="middle" font-family="Playfair Display" font-weight="bold" font-size="26" fill="#b8860b" letter-spacing="16">OF COMPLETION</text>
<text x="842" y="522" text-anchor="middle" font-family="Cormorant Garamond" font-weight="600" font-style="italic" font-size="27" fill="#64748b">This certificate is proudly presented to</text>
<text x="842" y="636" text-anchor="middle" font-family="Great Vibes" font-size="${nameFs}" fill="#0f172a">${escXml(name)}</text>
<g>
  <rect x="576" y="690" width="206" height="2.4" fill="url(#goldline)"/>
  <rect x="902" y="690" width="206" height="2.4" fill="url(#goldline)"/>
  <path d="M 800 665.2 l 42 -12 l 42 12 l -42 12 Z" fill="#f59e0b"/>
</g>
<text x="842" y="738" text-anchor="middle" font-family="Cormorant Garamond" font-style="italic" font-weight="600" font-size="28" fill="#475569">for successfully completing the course</text>
<text x="842" y="796" text-anchor="middle" font-family="Playfair Display" font-weight="bold" font-size="${courseFs}" fill="#0d9488" letter-spacing="2">${escXml(course)}</text>
${detailColumns(cols)}
<g>
  <path d="M 210 1008 C 250 962, 300 1042, 345 998 C 385 958, 420 1022, 470 992 C 500 974, 520 1002, 545 994" stroke="#0f172a" stroke-width="3.2" fill="none" stroke-linecap="round"/>
  <line x1="190" y1="1044" x2="560" y2="1044" stroke="#0f172a" stroke-width="1.6"/>
  <text x="375" y="1080" text-anchor="middle" font-family="Playfair Display" font-size="20" fill="#0f172a" letter-spacing="2">FOUNDER, CIY ACADEMY</text>
</g>
<g>
  <polygon points="1428,1058 1402,1148 1438,1124 1464,1148" fill="#0f172a"/>
  <polygon points="1504,1058 1530,1148 1494,1124 1468,1148" fill="#0f172a"/>
  <circle cx="1466" cy="1002" r="104" fill="none" stroke="url(#sealgold)" stroke-width="9" stroke-dasharray="2.5,7" stroke-linecap="round"/>
  <circle cx="1466" cy="1002" r="86" fill="url(#sealgold)"/>
  <image x="1402" y="938" width="128" height="128" clip-path="url(#sealClip)" xlink:href="data:image/jpeg;base64,${CERT_BADGE_JPEG}"/>
  <circle cx="1466" cy="1002" r="64" fill="none" stroke="#b8860b" stroke-width="2.2"/>
</g>
<g>
  <path d="M 150 1092 Q 190 1034 158 974" stroke="#b8860b" stroke-width="2.2" fill="none" opacity="0.9"/>
  <path d="M 150 1080 Q 135.9 1069.2 116.3 1075.9 Q 133.7 1087.1 150 1080 Z" fill="#14b8a6" opacity="0.92"/>
  <path d="M 156 1067 Q 145.6 1053.8 126 1055.6 Q 139.4 1070 156 1067 Z" fill="#14b8a6" opacity="0.92"/>
  <path d="M 162 1054 Q 155.5 1039.5 137.1 1036.9 Q 146.1 1053.1 162 1054 Z" fill="#14b8a6" opacity="0.92"/>
  <path d="M 168 1041 Q 165.4 1026.2 149.2 1019.9 Q 153.6 1036.8 168 1041 Z" fill="#14b8a6" opacity="0.92"/>
  <path d="M 174 1028 Q 175.1 1014 161.6 1004.7 Q 161.8 1021.1 174 1028 Z" fill="#14b8a6" opacity="0.92"/>
</g>
<text x="842" y="1128" text-anchor="middle" font-family="Playfair Display" font-size="16" fill="#94a3b8" letter-spacing="3">CIYACADEMY.NAME.NG</text>
</svg>`;
}

// ---- dates ------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Completion date rendered in Lagos time (WAT, UTC+1): "December 11, 2026". */
export function formatCertDate(iso: string | undefined | null): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return formatCertDate(new Date().toISOString());
  const d = new Date(ms + 60 * 60 * 1000); // Africa/Lagos
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function cohortLabel(fields: any): string {
  const raw = String(fields?.cohort?.stringValue || fields?.cohort?.integerValue || "").trim();
  const m = raw.match(/(\d+)/);
  return m ? `Cohort ${m[1]}` : "";
}

// ---- Firestore helpers (service-account token passed in) --------------------

const baseUrl = (projectId: string) =>
  `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${FIRESTORE_DB}/documents`;

async function getDocRaw(token: string, projectId: string, path: string): Promise<any | null> {
  const res = await fetch(`${baseUrl(projectId)}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`cert getDoc ${path} failed: ${res.status}`);
  return res.json();
}

async function createDoc(token: string, projectId: string, path: string, fields: any): Promise<boolean> {
  const res = await fetch(`${baseUrl(projectId)}/${path}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

export type CertIssueInput = {
  uid: string;
  fields: any;              // the users doc fields (Firestore REST shape)
  courseId: string;
  courseName: string;       // resolved display title
  completedAt?: string;     // ISO timestamp of course completion
};

/**
 * Issues (or returns the existing) certificate for a standard course
 * completion. Returns the verification id, or "" when the course is an
 * express clone, has no resolvable title, or the write failed.
 */
export async function issueCertificate(token: string, projectId: string, input: CertIssueInput): Promise<string> {
  const { uid, fields, courseId, courseName } = input;
  if (!courseName || courseName === "your course") return "";
  const certId = certIdFor(uid, courseId);
  try {
    // Express clones carry no certificate: only the student's first standard course does.
    const course = await getDocRaw(token, projectId, `courses/${encodeURIComponent(courseId)}`);
    const cf = course?.fields || {};
    const express = String(cf.durationMode?.stringValue || "") === "express" || cf.isCloned?.booleanValue === true;
    if (express) return "";
    const existing = await getDocRaw(token, projectId, `certificates/${certId}`);
    if (existing) return certId;
    const fullName = String(fields?.fullName?.stringValue || "").trim() || String(fields?.firstName?.stringValue || "").trim();
    if (!fullName) return "";
    const ok = await createDoc(token, projectId, `certificates/${certId}`, {
      uid: { stringValue: uid },
      studentName: { stringValue: fullName },
      courseId: { stringValue: courseId },
      courseTitle: { stringValue: courseName },
      cohort: { stringValue: cohortLabel(fields) },
      completedAt: { stringValue: input.completedAt || new Date().toISOString() },
      issuedAt: { stringValue: new Date().toISOString() },
    });
    return ok ? certId : "";
  } catch (err) {
    console.warn(`cert issue failed for ${uid}/${courseId}:`, (err as Error).message);
    return "";
  }
}
