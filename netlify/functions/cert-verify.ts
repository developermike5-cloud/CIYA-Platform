/**
 * GET /verify?id=CIYA-CERT-XXXXXXXX  (public page, no login)
 *
 * Anyone can confirm a CIY Academy certificate: enter the code printed on
 * the certificate and this page shows the live record from Firestore
 * (student name, exact course, completion date, cohort) or a clear
 * not-found result. Shows only public facts; the collection is closed to
 * client reads and every lookup happens server-side with the service
 * account. Codes are normalized (case, spacing, O/I/L lookalikes).
 */
import { getAccessToken } from "./_remindersShared";
import { formatCertDate, normalizeCertCode } from "./_certShared";

const FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";
const projectId = () => JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "{}").project_id || "";
const BADGE = "https://res.cloudinary.com/a7nwgaul/image/upload/v1789814153/Gemini_Generated_Image_bjv5pubjv5pubjv5.png";

const css = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; background:#0f172a; font-family: Georgia, 'Times New Roman', serif; display:flex; align-items:center; justify-content:center; padding:28px 16px; }
  .card { width:100%; max-width:430px; background:#fdfbf3; border:1px solid #b8860b; border-radius:14px; overflow:hidden; box-shadow:0 18px 50px rgba(0,0,0,.45); }
  .head { background:#0f172a; padding:26px 24px 22px; text-align:center; }
  .head img { width:84px; height:84px; border-radius:50%; object-fit:cover; }
  .head h1 { margin:12px 0 2px; color:#f8fafc; font-size:20px; letter-spacing:1px; }
  .head p { margin:0; color:#5eead4; font-size:12px; letter-spacing:3px; }
  .body { padding:26px 24px 24px; }
  .stampline { display:flex; align-items:center; gap:10px; border-radius:10px; padding:12px 14px; font-size:15px; font-weight:bold; letter-spacing:.4px; }
  .ok { background:#ecfdf5; color:#065f46; border:1px solid #6ee7b7; }
  .bad { background:#fef2f2; color:#991b1b; border:1px solid #fecaca; }
  dl { margin:18px 0 0; }
  .row { padding:10px 2px; border-bottom:1px dashed #e2d9bf; }
  .row:last-child { border-bottom:none; }
  dt { font-size:11px; letter-spacing:2px; color:#b8860b; text-transform:uppercase; }
  dd { margin:3px 0 0; font-size:16px; color:#0f172a; }
  dd.small { font-size:14px; color:#475569; }
  .form { display:flex; gap:8px; margin-top:6px; }
  input { flex:1; border:1px solid #cbd5e1; border-radius:8px; padding:11px 12px; font-size:15px; font-family:inherit; text-transform:uppercase; }
  input:focus { outline:2px solid #0d9488; border-color:transparent; }
  button { background:#0f766e; color:#fff; border:none; border-radius:8px; padding:11px 18px; font-size:14px; font-family:inherit; cursor:pointer; }
  button:hover { background:#0d9488; }
  .hint { margin-top:12px; font-size:12px; color:#64748b; line-height:1.5; }
  .foot { text-align:center; font-size:11px; color:#94a3b8; padding:0 24px 18px; letter-spacing:1px; }
`;

function page(inner: string): Response {
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Certificate Verification | CIY Academy</title><style>${css}</style></head>
<body><div class="card">
<div class="head"><img src="${BADGE}" alt="CIYA"><h1>CIY ACADEMY</h1><p>CERTIFICATE VERIFICATION</p></div>
<div class="body">${inner}</div>
<div class="foot">CIYACADEMY.NAME.NG</div>
</div></body></html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
  );
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export default async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const raw = url.searchParams.get("id") || "";

  if (!raw) {
    return page(`
<form class="form" method="get">
  <input name="id" placeholder="CIYA-CERT-XXXXXXXX" autocomplete="off" autofocus>
  <button type="submit">Verify</button>
</form>
<p class="hint">Enter the verification code printed on the certificate (starts with CIYA-CERT-). This page confirms the certificate was really issued by CIY Academy.</p>`);
  }

  const certId = normalizeCertCode(raw);
  if (!certId) {
    return page(`<div class="stampline bad">That code does not look like a CIYA certificate code. Check for typing errors and try again.</div>`);
  }

  try {
    const token = await getAccessToken();
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId()}/databases/${FIRESTORE_DB}/documents/certificates/${certId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.status === 404) {
      return page(`<div class="stampline bad">NOT VERIFIED</div>
<p class="hint">No CIY Academy certificate exists with code <strong>${esc(certId)}</strong>. If the code is correct, this certificate was not issued by CIY Academy.</p>`);
    }
    if (!res.ok) return page(`<div class="stampline bad">Verification is temporarily unavailable. Please try again in a moment.</div>`);

    const doc: any = await res.json();
    const f = doc.fields || {};
    const name = String(f.studentName?.stringValue || "");
    const course = String(f.courseTitle?.stringValue || "");
    if (!name || !course) return page(`<div class="stampline bad">Verification is temporarily unavailable. Please try again in a moment.</div>`);

    const cohort = String(f.cohort?.stringValue || "").trim();
    return page(`<div class="stampline ok">VERIFIED &mdash; issued by CIY Academy</div>
<dl>
  <div class="row"><dt>Issued to</dt><dd>${esc(name)}</dd></div>
  <div class="row"><dt>Course completed</dt><dd>${esc(course)}</dd></div>
  <div class="row"><dt>Date of completion</dt><dd>${esc(formatCertDate(f.completedAt?.stringValue))}</dd></div>
  ${cohort ? `<div class="row"><dt>Cohort</dt><dd class="small">${esc(cohort)}</dd></div>` : ""}
  <div class="row"><dt>Certificate ID</dt><dd class="small">${esc(certId)}</dd></div>
</dl>
<p class="hint">This record is served live by CIY Academy and reflects the official completion data.</p>`);
  } catch (err) {
    console.error("cert-verify:", (err as Error).message);
    return page(`<div class="stampline bad">Verification is temporarily unavailable. Please try again in a moment.</div>`);
  }
};
