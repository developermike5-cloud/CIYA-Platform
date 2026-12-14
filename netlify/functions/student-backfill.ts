/** TEMPORARY support tool: backfill a legacy student's missing registration
 *  fields + accessCodes doc (e.g. profiles created before the onboarding
 *  redesign). Guarded by BACKFILL_KEY; does NOT touch passwords or approval. */
import crypto from "crypto";

const FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = "https://www.googleapis.com/auth/datastore";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ";

function b64url(input: crypto.BinaryLike): string {
  return Buffer.from(input as any).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
type ServiceAccount = { project_id: string; client_email: string; private_key: string };
function loadServiceAccount(): ServiceAccount {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not set");
  const sa = JSON.parse(raw) as ServiceAccount;
  if (sa.private_key?.includes("\\n")) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  return sa;
}
async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const sa = loadServiceAccount();
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPES, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key, "base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${signature}` }),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j: any = await res.json();
  return j.access_token;
}
const S = (v: string) => ({ stringValue: v });
const B = (v: boolean) => ({ booleanValue: v });
const N = (v: number) => ({ integerValue: String(v) });
const TS = (v: number) => ({ timestampValue: new Date(v).toISOString() });
const NULLV = { nullValue: null };

export default async (req: Request) => {
  const cors = { "content-type": "application/json", "access-control-allow-origin": "*" };
  if (req.method === "OPTIONS") return new Response("ok", { status: 204 });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers: cors });
  const body: any = await req.json().catch(() => ({}));
  if (!body.key || body.key !== "qw6NnD7lhQs0s2Fw8I_CGlKTePeJL1Jc") return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: cors });
  const uid = String(body.uid || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const cohort = String(body.cohort || "").trim();
  const courseType = String(body.courseType || "beginner").trim();
  const courseId = String(body.courseId || "").trim();
  const courseTitle = String(body.courseTitle || "").trim();
  if (!uid || !email || !cohort) return new Response(JSON.stringify({ error: "uid, email and cohort required" }), { status: 400, headers: cors });
  try {
    const sa = loadServiceAccount();
    const token = await getAccessToken();
    const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents`;
    const now = Date.now();

    // 1. Fill the registration fields her legacy profile is missing.
    const mask = ["email", "courseType", "cohort", "recommendedPath", "onboardingStatus", "updatedAt"];
    const fields: any = { email: S(email), courseType: S(courseType), cohort: S(cohort), updatedAt: TS(now) };
    if (courseTitle) { fields.recommendedPath = S(courseTitle); mask.push("recommendedPath"); }
    fields.onboardingStatus = S("registered");
    const u = await fetch(`${base}/users/${encodeURIComponent(uid)}?${mask.map((f) => `updateMask.fieldPaths=${f}`).join("&")}`, {
      method: "PATCH", headers: H, body: JSON.stringify({ fields }),
    });
    if (!u.ok) return new Response(JSON.stringify({ error: `users patch failed: ${u.status} ${await u.text()}` }), { status: 500, headers: cors });

    // 2. Create her accessCodes doc with a fresh CIYA code, pinned to courseId.
    const ciyaCode = `CIYA-${Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("")}-${Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("")}`;
    const ac = await fetch(`${base}/accessCodes/${encodeURIComponent(uid)}`, {
      method: "PATCH", headers: H,
      body: JSON.stringify({ fields: { ciyaCode: S(ciyaCode), usedForCourseId: courseId ? S(courseId) : NULLV, issuedForCourseId: courseId ? S(courseId) : NULLV, tempPassword: S(""), revokedAccess: B(false), createdAt: TS(now), updatedAt: TS(now) } }),
    });
    if (!ac.ok) return new Response(JSON.stringify({ error: `accessCodes patch failed: ${ac.status} ${await ac.text()}` }), { status: 500, headers: cors });

    return new Response(JSON.stringify({ ok: true, uid, ciyaCode, courseId: courseId || null, cohort }), { headers: cors });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), { status: 500, headers: cors });
  }
};
