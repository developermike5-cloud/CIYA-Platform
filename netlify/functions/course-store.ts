import crypto from "crypto";

/**
 * Protected course content store backed by Cloudinary.
 *
 * Each course's full material (days, videos, assignments, checks) lives in
 * Cloudinary as a single authenticated (non-public) raw JSON file. Admins
 * publish the live copy through this function; students fetch it through this
 * function, which verifies their identity and registration before returning
 * anything. Cloudinary keys and the Firebase service account stay server-side.
 *
 * Ops (POST JSON): publish (admin) | get courseId (registered student or admin) | get "all" (admin) | draft-save (admin) | draft-get (admin) | delete (admin)
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PUBLIC_ID_PREFIX = "ciya-course-store/";
// Admin-only working copies. Edits auto-save here; students only ever read the
// published store, and Publish promotes a draft to it.
const DRAFT_PUBLIC_ID_PREFIX = "ciya-course-drafts/";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

let cachedToken: { token: string; exp: number } | null = null;

function loadServiceAccount(): ServiceAccount {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not set");
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.private_key || !sa.client_email || !sa.project_id) {
    throw new Error("service account JSON is missing private_key, client_email or project_id");
  }
  if (sa.private_key.includes("\\n")) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  return sa;
}

function b64url(input: crypto.BinaryLike): string {
  return Buffer.from(input as any)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.token;
  const sa = loadServiceAccount();
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase https://www.googleapis.com/auth/datastore",
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })
  );
  const input = `${header}.${claims}`;
  const signature = b64url(crypto.createSign("RSA-SHA256").update(input).sign(sa.private_key));
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${input}.${signature}`,
    }).toString(),
  });
  const data: any = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`token mint failed (${res.status}): ${JSON.stringify(data)}`);
  }
  cachedToken = { token: data.access_token, exp: now + (data.expires_in || 3600) };
  return cachedToken.token;
}

async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...((init.headers as any) || {}) };
  return fetch(url, { ...init, headers });
}

function json(statusCode: number, body: unknown) {
  return { statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function isMobileUserAgent(headers: any): boolean {
  const ua = String(headers?.["user-agent"] || headers?.["User-Agent"] || "");
  if (!ua) return false;
  return /Android|iPhone|iPod|iPad|Mobile|webOS|BlackBerry|Opera Mini|IEMobile/i.test(ua);
}

function isPwaRequest(headers: any): boolean {
  const marker = String(headers?.["x-ciya-pwa"] || headers?.["X-Ciya-Pwa"] || "").trim();
  return marker === "1";
}

// App-only enforcement toggle, stored in its own settings document so the other
// settings writers never clobber it. Read fresh on every request so flipping
// the admin toggle takes effect instantly.
async function readAppGate(projectId: string, databaseId: string): Promise<{ enforceAppOnly: boolean }> {
  try {
    const docFields = await getDocFields(projectId, databaseId, "settings/appAccess");
    return { enforceAppOnly: docFields?.enforceAppOnly === true };
  } catch {
    return { enforceAppOnly: false };
  }
}

function fieldsToValues(f: any): any {
  if (f === null || f === undefined) return null;
  if (f.stringValue !== undefined) return f.stringValue;
  if (f.booleanValue !== undefined) return f.booleanValue;
  if (f.integerValue !== undefined) return Number(f.integerValue);
  if (f.doubleValue !== undefined) return Number(f.doubleValue);
  if (f.arrayValue !== undefined) return (f.arrayValue.values || []).map(fieldsToValues);
  if (f.mapValue !== undefined) {
    const o: Record<string, any> = {};
    Object.keys(f.mapValue.fields || {}).forEach((k) => (o[k] = fieldsToValues(f.mapValue.fields[k])));
    return o;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Rotating classroom passcodes (stateless 15-minute codes).
// Mirrors src/utils/passcode.ts so the server is the authority for course
// unlocks: the same secret + current time window must produce the code.
// ---------------------------------------------------------------------------
const DEFAULT_ADVANCED_PASSCODE_SECRET = "CIYA_ADVANCED_PASSCODE_SECRET_2026";
const DEFAULT_BEGINNER_PASSCODE_SECRET = "CIYA_BEGINNER_PASSCODE_SECRET_2026";
const ROTATING_OFFSETS = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8];

function generateTimeBasedCode(secret: string, intervalMs = 900000, offset = 0): string {
  const cleanSecret = (secret || "").trim();
  if (!cleanSecret) return "";
  const timeFactor = Math.floor(Date.now() / intervalMs) + offset;
  const input = `${cleanSecret}_${timeFactor}`;

  // FNV-1a 32-bit hash, then MurmurHash3 32-bit finalizer mix (matches the client).
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (Math.abs(hash | 0) % 900000 + 100000).toString();
}

function verifyRotatingCode(
  inputCode: string,
  secret: string,
  opts?: { defaultSecret?: string; legacyMasterCodes?: boolean }
): boolean {
  const clean = (inputCode || "").trim();
  if (!clean) return false;
  const target = (secret || "").trim();
  if (!target) return false;
  if (clean.toLowerCase() === target.toLowerCase()) return true;
  const defaultSecret = (opts?.defaultSecret || "").trim();
  if (defaultSecret && clean.toLowerCase() === defaultSecret.toLowerCase()) return true;
  if (opts?.legacyMasterCodes && ["ciya2026", "advanced2026"].includes(clean.toLowerCase())) return true;
  const digits = clean.replace(/\s+/g, "");
  if (/^\d{6}$/.test(digits)) {
    for (const offset of ROTATING_OFFSETS) {
      if (generateTimeBasedCode(target, 900000, offset) === digits) return true;
      if (defaultSecret && defaultSecret !== target && generateTimeBasedCode(defaultSecret, 900000, offset) === digits) return true;
    }
  }
  return false;
}

async function getDocFields(projectId: string, databaseId: string, path: string): Promise<any | null> {
  const res = await googleFetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/${path}`
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`firestore get ${path} failed (${res.status})`);
  const data: any = await res.json();
  return fieldsToValues({ mapValue: { fields: data.fields || {} } });
}

async function patchDocFields(
  projectId: string,
  databaseId: string,
  path: string,
  fields: Record<string, any>,
  updateMask: string[]
): Promise<void> {
  let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/${path}`;
  if (updateMask.length) {
    url += "?" + updateMask.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join("&");
  }
  const res = await googleFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`firestore write ${path} failed (${res.status})`);
}

type AccessGateResult = { ok: boolean; error?: string; codeType?: "ciya" | "beginner" | "advanced"; boundCourseId?: string; legacy?: boolean };

function isAdvancedTierCourse(course: any): boolean {
  const tier = String(course?.tier || "").toLowerCase();
  const level = String(course?.level || "").toLowerCase();
  return tier === "advanced" || tier === "masterclass" || level === "advanced" || level === "masterclass";
}

// Server-side access gate for the CIYA access-code flow. Applies only to
// students registered through the new onboarding (they have an accessCodes
// document). Legacy students (no accessCodes document) keep the old behavior.
// Rules, in order:
//   1. The course the student already unlocked with their CIYA code is open.
//   2. The CIYA code from their welcome email unlocks their FIRST registered
//      course, paid or free (recorded as usedForCourseId).
//   3. Advanced/Masterclass courses open with the rotating advanced passcode;
//      once verified it serves ALL advanced courses for that student.
//   4. Any other beginner course opens with the rotating beginner passcode;
//      once verified it serves all beginner courses for that student.
async function checkCourseAccessGate(
  projectId: string,
  databaseId: string,
  uid: string,
  courseId: string,
  course: any,
  accessCode: string
): Promise<AccessGateResult> {
  const [user, codeDoc] = await Promise.all([
    getDocFields(projectId, databaseId, `users/${uid}`),
    getDocFields(projectId, databaseId, `accessCodes/${uid}`),
  ]);
  const profile = user || {};
  if (!codeDoc || !codeDoc.ciyaCode) {
    // Legacy student: registered before the CIYA access-code flow existed.
    // legacy:true tells callers that this pass came from the legacy branch,
    // not from a verified code, so they can keep legacy-only restrictions.
    return { ok: true, legacy: true };
  }
  const ciyaCode = String(codeDoc.ciyaCode || "");
  const firstCourseId = String(codeDoc.usedForCourseId || "");
  const cleanInput = (accessCode || "").trim();
  const isAdv = isAdvancedTierCourse(course);

  // 1. Already unlocked as the student's first registered course.
  if (firstCourseId === courseId) return { ok: true };

  // 2. The CIYA code from the welcome email unlocks the ONE course it is bound
  //    to (their first registered course: issuedCourseId when known, else the
  //    course the code was first used on). Entering it for any other course is
  //    refused with a clear wrong-course error, never a silent re-bind.
  const boundCourseId = firstCourseId || String(codeDoc.issuedForCourseId || "");
  // Compare with every hyphen and space stripped, so "ciyaykekchhv",
  // "CIYA YKEK CHHV" and "CIYA-YKEK-CHHV" are all the same code.
  const ciyaNorm = ciyaCode.toUpperCase().replace(/[-\s]/g, "");
  const typedNorm = cleanInput.toUpperCase().replace(/[-\s]/g, "");
  if (cleanInput && typedNorm === ciyaNorm) {
    if (boundCourseId && boundCourseId !== courseId) {
      return { ok: false, error: "wrong-course-code", boundCourseId, codeType: isAdv ? "advanced" : "beginner" };
    }
    if (!firstCourseId) {
      await patchDocFields(
        projectId,
        databaseId,
        `accessCodes/${uid}`,
        { usedForCourseId: { stringValue: courseId }, updatedAt: { timestampValue: new Date().toISOString() } },
        ["usedForCourseId", "updatedAt"]
      );
    }
    return { ok: true };
  }
  // A partial CIYA code (e.g. CIYA-YKEK, CIYAYKEK or CIYA-YKEK-CHH) is reported
  // as an incomplete entry instead of a wrong rotating passcode. A rotating
  // passcode can never start with "CIYA", so this can never mask one.
  if (cleanInput && typedNorm.length >= 4 && typedNorm.length < ciyaNorm.length && ciyaNorm.startsWith(typedNorm)) {
    return { ok: false, error: "incomplete-access-code", codeType: isAdv ? "advanced" : "beginner" };
  }

  if (isAdv) {
    // 3. One rotating advanced passcode serves all advanced courses.
    if (profile.advancedAllAccess === true) return { ok: true };
    const settings = (await getDocFields(projectId, databaseId, "settings/app")) || {};
    const advSettings = settings.advancedCourseSettings || {};
    const advSecret = String(advSettings.secretPasscode || DEFAULT_ADVANCED_PASSCODE_SECRET);
    if (cleanInput && verifyRotatingCode(cleanInput, advSecret, { defaultSecret: DEFAULT_ADVANCED_PASSCODE_SECRET, legacyMasterCodes: true })) {
      await patchDocFields(
        projectId,
        databaseId,
        `users/${uid}`,
        { advancedAllAccess: { booleanValue: true }, updatedAt: { timestampValue: new Date().toISOString() } },
        ["advancedAllAccess", "updatedAt"]
      );
      return { ok: true };
    }
    return {
      ok: false,
      error: cleanInput ? "invalid-access-code" : "access-code-required",
      codeType: firstCourseId ? "advanced" : "ciya",
    };
  }

  // 4. Returning students unlock additional beginner courses with the
  //    rotating beginner passcode (modeled on the advanced passcode).
  if (profile.beginnerAllAccess === true) return { ok: true };
  const settings = (await getDocFields(projectId, databaseId, "settings/app")) || {};
  const begSettings = settings.beginnerCourseSettings || {};
  const begSecret = String(begSettings.secretPasscode || DEFAULT_BEGINNER_PASSCODE_SECRET);
  if (cleanInput && verifyRotatingCode(cleanInput, begSecret, { defaultSecret: DEFAULT_BEGINNER_PASSCODE_SECRET })) {
    await patchDocFields(
      projectId,
      databaseId,
      `users/${uid}`,
      { beginnerAllAccess: { booleanValue: true }, updatedAt: { timestampValue: new Date().toISOString() } },
      ["beginnerAllAccess", "updatedAt"]
    );
    return { ok: true };
  }
  return {
    ok: false,
    error: cleanInput ? "invalid-access-code" : "access-code-required",
    codeType: firstCourseId ? "beginner" : "ciya",
  };
}

function cloudinaryCreds() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || "qgvszym1";
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiKey || !apiSecret) {
    throw new Error("Cloudinary credentials not configured on serverless environment.");
  }
  return { cloudName, apiKey, apiSecret };
}

// Cloudinary upload/destroy signature: sorted params minus file/api_key/resource_type, then the secret.
function signParams(params: Record<string, string>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((k) => k !== "file" && k !== "api_key" && k !== "resource_type")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return crypto.createHash("sha1").update(`${toSign}${apiSecret}`).digest("hex");
}


// Signed delivery URL for an authenticated asset: Cloudinary's s-- signature
// is base64url(sha1(public_id + api_secret)) truncated to 8 characters, and
// the URL must include a version segment (v1) when the public_id has folders.
function storedCourseUrl(publicId: string, cloudName: string, apiSecret: string): string {
  const sig = b64url(crypto.createHash("sha1").update(`${publicId}${apiSecret}`).digest()).slice(0, 8);
  const versionSeg = publicId.includes("/") ? "v1/" : "";
  return `https://res.cloudinary.com/${cloudName}/raw/authenticated/s--${sig}--/${versionSeg}${publicId}`;
}

async function fetchStoredCourse(publicId: string, cloudName: string, apiKey: string, apiSecret: string): Promise<any | null> {
  try {
    const res = await fetch(storedCourseUrl(publicId, cloudName, apiSecret));
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// Upload a course JSON payload to an authenticated raw asset (store or drafts).
async function uploadCourseJson(publicId: string, payload: string, cloudName: string, apiKey: string, apiSecret: string): Promise<{ ok: boolean; error?: string }> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const params: Record<string, string> = {
    public_id: publicId,
    timestamp,
    type: "authenticated",
    overwrite: "true",
    invalidate: "true",
  };
  const signature = signParams(params, apiSecret);
  const form = new URLSearchParams({
    file: `data:application/json;base64,${Buffer.from(payload).toString("base64")}`,
    api_key: apiKey,
    ...params,
    signature,
  });
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: !!res.ok, error: res.ok ? undefined : (data?.error?.message || `HTTP ${res.status}`) };
}

// Delete an authenticated raw asset (store or drafts copy).
async function destroyStoredCourse(publicId: string, cloudName: string, apiKey: string, apiSecret: string): Promise<{ ok: boolean; result?: string; error?: string }> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const params: Record<string, string> = { public_id: publicId, timestamp, type: "authenticated", invalidate: "true" };
  const signature = signParams(params, apiSecret);
  const form = new URLSearchParams({ api_key: apiKey, ...params, signature });
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/raw/destroy`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: !!res.ok, result: data?.result || undefined, error: res.ok ? undefined : (data?.error?.message || `HTTP ${res.status}`) };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

async function verifyIdToken(idToken: string): Promise<{ uid: string; email: string }> {
  const webKey = process.env.VITE_FIREBASE_API_KEY;
  if (!webKey) throw new Error("VITE_FIREBASE_API_KEY is not configured");
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${webKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.users || !data.users.length) {
    throw new Error("invalid id token");
  }
  return {
    uid: String(data.users[0].localId),
    email: String(data.users[0].email || "").toLowerCase(),
  };
}

async function isAdminUid(projectId: string, databaseId: string, uid: string): Promise<boolean> {
  const res = await googleFetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/admins/${uid}`
  );
  return res.ok;
}

type StudentRegistration = {
  ids: string[];
  revokedCourseIds: string[];
  recommendedPath: string;
  courseType: string;
  pathwaySelection: string;
};

async function getStudentRegistration(
  projectId: string,
  databaseId: string,
  uid: string,
): Promise<StudentRegistration> {
  const out: StudentRegistration = {
    ids: [],
    revokedCourseIds: [],
    recommendedPath: "",
    courseType: "",
    pathwaySelection: "",
  };
  const res = await googleFetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/users/${uid}`
  );
  if (res.ok) {
    const doc: any = await res.json().catch(() => null);
    const data = fieldsToValues({ mapValue: { fields: doc?.fields || {} } }) || {};
    if (Array.isArray(data.registeredCourses)) {
      data.registeredCourses.forEach((x: any) => {
        if (typeof x === "string") out.ids.push(x);
        else if (x && typeof x === "object" && x.id) out.ids.push(String(x.id));
      });
    }
    if (data.progress && typeof data.progress === "object") {
      Object.keys(data.progress).forEach((k) => {
        if (data.progress[k]?.accessStatus === "revoked") out.revokedCourseIds.push(k);
        else out.ids.push(k);
      });
    }
    out.recommendedPath = String(data.recommendedPath || "").trim();
    out.courseType = String(data.courseType || "").trim();
    out.pathwaySelection = String(data.pathwaySelection || "").trim();
  }
  return out;
}

// Mirrors the student homepage's isProfileRegisteredForCourse: a student counts as
// registered for a course when their stored ids/progress name it, or when their
// onboarding pathway (recommendedPath / courseType / pathwaySelection) matches the
// course's pathway keywords. New onboarding students have no registeredCourses
// array yet, so the pathway match is what lets their issued access code open the
// course they registered for.
function isStudentRegisteredForCourse(reg: StudentRegistration, courseId: string, course: any): boolean {
  const cid = String(courseId || "").trim().toLowerCase();
  if (!cid) return false;
  const storedId = String(course?.id || "").trim().toLowerCase();
  const storedTitle = String(course?.title || "").trim().toLowerCase();
  const matchesTarget = (x: string) => {
    const v = String(x || "").trim().toLowerCase();
    return v === cid || (storedId && v === storedId) || (storedTitle && v === storedTitle);
  };
  // Revoked access strictly denies, even when an explicit registration exists.
  if (reg.revokedCourseIds.some(matchesTarget)) return false;
  if (reg.ids.some(matchesTarget)) return true;

  if (!course || course.isCloned) return false;
  const isAdv =
    course.tier === "advanced" ||
    course.tier === "masterclass" ||
    (typeof course.level === "string" && ["advanced", "masterclass"].includes(course.level.toLowerCase()));
  // Advanced / Masterclass courses require explicit registration or progress.
  if (isAdv) return false;

  const courseTitle = String(course.title || "").toLowerCase();
  const courseSkillPath = String(course.skillPath || "").toLowerCase();
  const courseCategory = String(course.category || "").toLowerCase();
  const recPath = reg.recommendedPath.toLowerCase();
  const courseType = reg.courseType.toLowerCase();
  const pathwaySel = reg.pathwaySelection.toLowerCase();

  const isCoursePortfolio =
    courseTitle.includes("portfolio") || courseSkillPath.includes("portfolio") || courseCategory.includes("portfolio");
  const isProfilePortfolio =
    recPath.includes("portfolio") || courseType.includes("portfolio") || pathwaySel.includes("portfolio");
  if (isCoursePortfolio && isProfilePortfolio) return true;

  const isCourseLanding =
    courseTitle.includes("landing") || courseSkillPath.includes("landing") || courseCategory.includes("landing") || courseTitle.includes("conversion");
  const isProfileLanding =
    recPath.includes("landing") || courseType.includes("landing") || pathwaySel.includes("landing") ||
    recPath.includes("conversion") || recPath.includes("funnel") || pathwaySel.includes("funnel");
  if (isCourseLanding && isProfileLanding) return true;

  const isCourseEcommerce =
    courseTitle.includes("e-commerce") || courseTitle.includes("ecommerce") || courseSkillPath.includes("e-commerce") ||
    courseSkillPath.includes("ecommerce") || courseTitle.includes("store") || courseCategory.includes("e-commerce") ||
    courseCategory.includes("ecommerce");
  const isProfileEcommerce =
    recPath.includes("e-commerce") || recPath.includes("ecommerce") || courseType.includes("e-commerce") ||
    courseType.includes("ecommerce") || pathwaySel.includes("e-commerce") || pathwaySel.includes("ecommerce") ||
    recPath.includes("store") || pathwaySel.includes("store");
  if (isCourseEcommerce && isProfileEcommerce) return true;

  // Fallback: direct exact or fuzzy title/pathway match.
  const courseTitleClean = courseTitle.trim();
  const recPathClean = recPath.trim();
  if (recPathClean && (
    courseTitleClean === recPathClean ||
    courseTitleClean.includes(recPathClean) ||
    recPathClean.includes(courseTitleClean)
  )) return true;

  return false;
}

async function handler(event: any) {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, x-firebase-id-token, x-ciya-pwa",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
      body: "",
    };
  }
  if (event.httpMethod !== "POST") return json(405, { error: "Method Not Allowed" });

  let body: any = {};
  try {
    body = event.body ? JSON.parse(event.body) : {};
  } catch {
    body = {};
  }
  const op = String(body.op || "");

  const sa = loadServiceAccount();
  const projectId = sa.project_id;
  const databaseId = process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";

  try {
    if (op === "access-gate") {
      // Client helper for the app-only enforcement screen: the dashboard checks
      // this on load so phones running the site in a browser (not the installed
      // app) are sent to the install page before any course content is
      // requested. Answers without a sign-in on purpose: it returns only the
      // toggle, never content, so cached or guest sessions are covered too.
      const gate = await readAppGate(projectId, databaseId);
      return json(200, { ok: true, enforceAppOnly: gate.enforceAppOnly });
    }
    const idToken = event.headers["x-firebase-id-token"] || event.headers["X-Firebase-Id-Token"];
    if (!idToken) return json(401, { error: "missing id token" });
    const caller = await verifyIdToken(idToken);
    const { cloudName, apiKey, apiSecret } = cloudinaryCreds();

    if (op === "publish") {
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (!admin) return json(403, { error: "caller is not an admin" });
      const courses = Array.isArray(body.courses) ? body.courses : [];
      if (!courses.length) return json(400, { error: "no courses to publish" });
      const results: any[] = [];
      for (let c of courses) {
        if (!c || !c.id) {
          results.push({ id: c?.id || "(missing id)", ok: false, error: "course has no id" });
          continue;
        }
        const publicId = PUBLIC_ID_PREFIX + String(c.id);
        // Safety guard: a copy with no lesson content (a catalog-only edit) must never
        // wipe the stored days. Re-attach the stored days unless the admin explicitly
        // saved a course with days present.
        if (!Array.isArray(c.days) || c.days.length === 0) {
          const existing = await fetchStoredCourse(publicId, cloudName, apiKey, apiSecret);
          if (existing && Array.isArray(existing.days) && existing.days.length > 0) {
            c = { ...c, days: existing.days };
          } else {
            // A course with no lesson content and nothing stored must never reach the
            // store: it would serve students an empty course and blank the editor.
            results.push({
              id: String(c.id),
              ok: false,
              error: `"${c.title || c.id}" has no lesson content loaded. Open it in the course editor, confirm the lessons are visible, then publish again.`,
            });
            continue;
          }
        }
        const payload = JSON.stringify(c);
        const up = await uploadCourseJson(publicId, payload, cloudName, apiKey, apiSecret);
        results.push({
          id: String(c.id),
          ok: up.ok,
          error: up.error,
          bytes: payload.length,
        });
        // The published copy is now live: drop any pending draft so the next
        // editor session starts clean from the published content.
        if (up.ok) {
          await destroyStoredCourse(DRAFT_PUBLIC_ID_PREFIX + String(c.id), cloudName, apiKey, apiSecret).catch(() => null);
        }
      }
      const failed = results.filter((r) => !r.ok);
      return json(200, { ok: failed.length === 0, results });
    }

    if (op === "get") {
      const courseId = String(body.courseId || "").trim();
      if (!courseId) return json(400, { error: "missing courseId" });
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (courseId === "all") {
        if (!admin) return json(403, { error: "caller is not an admin" });
        // List every stored course under the store prefix, then signed-fetch each JSON.
        const authHeader = "Basic " + Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
        const listRes = await fetch(
          `https://api.cloudinary.com/v1_1/${cloudName}/resources/raw?type=authenticated&prefix=${encodeURIComponent(PUBLIC_ID_PREFIX)}&max_results=500`,
          { headers: { Authorization: authHeader } },
        );
        if (!listRes.ok) return json(500, { error: `could not list the course store (HTTP ${listRes.status})` });
        const listData: any = await listRes.json().catch(() => ({}));
        const resources: any[] = Array.isArray(listData?.resources) ? listData.resources : [];
        const courses: any[] = [];
        for (const r of resources) {
          if (!r?.public_id) continue;
          const stored = await fetchStoredCourse(String(r.public_id), cloudName, apiKey, apiSecret);
          if (stored && stored.id) courses.push(stored);
        }
        return json(200, { ok: true, courses });
      }
      // Fetch the stored course first: the pathway-based registration match below
      // needs the course's title/keywords to decide whether this student's issued
      // access code may open it.
      const publicId = PUBLIC_ID_PREFIX + courseId;
      const res = await fetch(storedCourseUrl(publicId, cloudName, apiSecret));
      let course: any = null;
      let courseFetchStatus = 0;
      let parseFailed = false;
      if (res.ok) {
        const text = await res.text();
        try {
          course = JSON.parse(text);
        } catch {
          parseFailed = true;
        }
      } else {
        courseFetchStatus = res.status;
      }
      {
        // App-only enforcement: when the admin toggle is ON, phones must open
        // their courses inside the installed CIYA app. A request from a mobile
        // browser (not the installed PWA) is refused here, server-side, on
        // every fetch, for every caller. Desktop browsers and the installed
        // app always pass. The admin catalog listing ("all") stays open.
        const appGate = await readAppGate(projectId, databaseId);
        if (appGate.enforceAppOnly && isMobileUserAgent(event.headers) && !isPwaRequest(event.headers)) {
          return json(403, { error: "app-only-required" });
        }
      }
      let reg: StudentRegistration | null = null;
      let registered = true;
      if (!admin) {
        reg = await getStudentRegistration(projectId, databaseId, caller.uid);
        registered = isStudentRegisteredForCourse(reg, courseId, course);
        if (!registered) {
          // Revoked access stays a hard denial: the admin removed this student
          // from the course, so no access code may reopen it here.
          const revoked = reg.revokedCourseIds.some((x: string) => {
            const v = String(x || "").trim().toLowerCase();
            return (
              v === String(courseId || "").trim().toLowerCase() ||
              (course?.id && v === String(course.id).trim().toLowerCase()) ||
              (course?.title && v === String(course.title).trim().toLowerCase())
            );
          });
          if (revoked) {
            return json(403, { error: "not registered for this course" });
          }
          // Otherwise, not being registered no longer refuses outright: the
          // access gate below decides. The student's own CIYA code opens only
          // the course it is bound to, and a rotating classroom passcode
          // unlocks courses of its tier, so a paid Advanced/Masterclass student
          // who never onboarded can open a free beginner course with the
          // beginner passcode.
        }
      }
      if (!course) {
        if (parseFailed) return json(500, { error: "stored course file is not valid JSON" });
        return json(404, { error: "course not published to the store yet", cloudinaryStatus: courseFetchStatus });
      }
      // Server-side access gate for the CIYA access-code flow (students only).
      if (!admin) {
        const gate = await checkCourseAccessGate(
          projectId,
          databaseId,
          caller.uid,
          courseId,
          course,
          String(body.accessCode || "")
        );
        if (!gate.ok) {
          return json(403, { error: gate.error || "access-code-required", codeType: gate.codeType });
        }
        if (gate.legacy && !registered) {
          // Legacy students (no accessCodes document) keep the old behavior:
          // with no registration record there is nothing an access code can
          // unlock for them here.
          return json(403, { error: "not registered for this course" });
        }
      }
      return json(200, { ok: true, course });
    }

    if (op === "stats") {
      // Public-to-logged-in catalog helper: light course outlines only (titles and
      // counts, never video URLs or lesson content). Powers lesson counts and the
      // public course-details view for students who have not registered yet.
      const courseIds = Array.isArray(body.courseIds) ? body.courseIds.map((x: any) => String(x || "").trim()).filter(Boolean) : [];
      if (!courseIds.length) return json(200, { ok: true, stats: [] });
      const out: any[] = [];
      for (const courseId of courseIds.slice(0, 50)) {
        const stored = await fetchStoredCourse(PUBLIC_ID_PREFIX + courseId, cloudName, apiKey, apiSecret);
        if (!stored) continue;
        const days = Array.isArray(stored.days) ? stored.days : [];
        let videoCount = 0;
        let assignmentCount = 0;
        const outline = days.map((d: any, idx: number) => {
          const videos = Array.isArray(d.videos) ? d.videos : [];
          videoCount += videos.length;
          if (d.assignment) assignmentCount += 1;
          return {
            dayNumber: Number(d.dayNumber || idx + 1),
            title: String(d.title || ""),
            description: String(d.description || ""),
            videoCount: videos.length,
            videos: videos.map((v: any) => ({ title: String(v.title || ""), duration: String(v.duration || "") })),
          };
        });
        out.push({
          id: String(stored.id || courseId),
          title: String(stored.title || ""),
          dayCount: days.length,
          videoCount,
          assignmentCount,
          days: outline,
        });
      }
      return json(200, { ok: true, stats: out });
    }

    if (op === "student-code") {
      // Admin-only: read a student's unique CIYA access code (students can never
      // read this document; Firestore rules deny all client access to accessCodes).
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (!admin) return json(403, { error: "caller is not an admin" });
      const uid = String(body.uid || "").trim();
      if (!uid) return json(400, { error: "missing uid" });
      const codeDoc = await getDocFields(projectId, databaseId, `accessCodes/${uid}`);
      if (!codeDoc || !codeDoc.ciyaCode) {
        return json(404, { error: "no access code on file for this student" });
      }
      return json(200, {
        ok: true,
        ciyaCode: String(codeDoc.ciyaCode || ""),
        usedForCourseId: String(codeDoc.usedForCourseId || ""),
      });
    }

    if (op === "delete") {
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (!admin) return json(403, { error: "caller is not an admin" });
      const courseId = String(body.courseId || "").trim();
      if (!courseId) return json(400, { error: "missing courseId" });
      const live = await destroyStoredCourse(PUBLIC_ID_PREFIX + courseId, cloudName, apiKey, apiSecret);
      // Remove any pending draft of the same course so the deletion is complete.
      const draft = await destroyStoredCourse(DRAFT_PUBLIC_ID_PREFIX + courseId, cloudName, apiKey, apiSecret);
      return json(200, { ok: !!live.ok, result: live.result || null, error: live.ok ? undefined : live.error, draft: draft.result || null });
    }

    if (op === "draft-save") {
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (!admin) return json(403, { error: "caller is not an admin" });
      const courses = Array.isArray(body.courses) ? body.courses : [];
      if (!courses.length) return json(400, { error: "no courses to save" });
      const results: any[] = [];
      for (let c of courses) {
        if (!c || !c.id) {
          results.push({ id: c?.id || "(missing id)", ok: false, error: "course has no id" });
          continue;
        }
        const draftId = DRAFT_PUBLIC_ID_PREFIX + String(c.id);
        // Guard: never let a content-less working copy blank out lesson days that
        // already exist as a draft or a published copy. (Mirrors the publish guard.)
        if (!Array.isArray(c.days) || c.days.length === 0) {
          const draft = await fetchStoredCourse(draftId, cloudName, apiKey, apiSecret);
          const live = draft && Array.isArray(draft.days) && draft.days.length > 0
            ? draft
            : await fetchStoredCourse(PUBLIC_ID_PREFIX + String(c.id), cloudName, apiKey, apiSecret);
          if (live && Array.isArray(live.days) && live.days.length > 0) {
            results.push({
              id: String(c.id),
              ok: false,
              skipped: true,
              error: `"${c.title || c.id}" has no lesson content loaded, so the draft was not saved. Open it in the course editor, confirm the lessons are visible, then save again.`,
            });
            continue;
          }
        }
        const payload = JSON.stringify(c);
        const up = await uploadCourseJson(draftId, payload, cloudName, apiKey, apiSecret);
        results.push({ id: String(c.id), ok: up.ok, error: up.error, bytes: payload.length });
      }
      const failed = results.filter((r) => !r.ok);
      return json(200, { ok: failed.length === 0, results });
    }

    if (op === "draft-get") {
      const admin = await isAdminUid(projectId, databaseId, caller.uid);
      if (!admin) return json(403, { error: "caller is not an admin" });
      const authHeader = "Basic " + Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
      const listRes = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/resources/raw?type=authenticated&prefix=${encodeURIComponent(DRAFT_PUBLIC_ID_PREFIX)}&max_results=500`,
        { headers: { Authorization: authHeader } },
      );
      if (!listRes.ok) return json(500, { error: `could not list the drafts store (HTTP ${listRes.status})` });
      const listData: any = await listRes.json().catch(() => ({}));
      const resources: any[] = Array.isArray(listData?.resources) ? listData.resources : [];
      const courses: any[] = [];
      for (const r of resources) {
        if (!r?.public_id) continue;
        const stored = await fetchStoredCourse(String(r.public_id), cloudName, apiKey, apiSecret);
        if (stored && stored.id) courses.push(stored);
      }
      return json(200, { ok: true, courses });
    }

    return json(400, { error: "unknown op", ops: ["access-gate", "publish", "get", "student-code", "delete", "draft-save", "draft-get"] });
  } catch (err: any) {
    return json(500, { error: err.message || String(err) });
  }
}


// Modern Netlify Functions runtime (v2): adapts the legacy Lambda-style
// handler above so the function deploys on the new runtime, which reads
// environment variables at runtime instead of injecting them at creation
// (removes the 4KB env-var limit of Lambda compatibility mode).
export default async (req: Request) => {
  const url = new URL(req.url);
  const buf = Buffer.from(await req.arrayBuffer());
  const ct = req.headers.get("content-type") || "";
  const isText = buf.length === 0 || /json|text|urlencoded|multipart|form/.test(ct);
  const event: any = {
    path: url.pathname,
    httpMethod: req.method,
    headers: Object.fromEntries(req.headers.entries()),
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
    body: isText ? (buf.toString("utf8") || null) : buf.toString("base64"),
    isBase64Encoded: !isText,
  };
  const result: any = await handler(event);
  if (!result || typeof result.statusCode !== "number") {
    return new Response(JSON.stringify({ error: "Function returned no response" }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(result.headers || {})) {
    if (v != null) headers[k] = String(v);
  }
  const payload = result.isBase64Encoded
    ? Buffer.from(String(result.body ?? ""), "base64")
    : (result.body ?? "");
  return new Response(payload, { status: result.statusCode, headers });
};
