/** TEMPORARY diagnostic: live Firestore ruleset + recent notifications + admins docs. GET only. */
import crypto from "crypto";
import { certIdFor, issueCertificate } from "./_certShared";
import { completionEmailHtml, sendZeptoHtml } from "./_remindersShared";

const FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || "ai-studio-1aaee609-a922-43e7-9568-0b675490ff78";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase";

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
async function getAccessToken(scope: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const sa = loadServiceAccount();
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(sa.private_key, "base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j: any = await res.json();
  return j.access_token;
}
const g = (v: any) => {
  if (!v) return null;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.nullValue !== undefined) return null;
  if (v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]: any) => [k, g(x)]));
  if (v.arrayValue) return (v.arrayValue.values || []).map((x: any) => g(x));
  return "?";
};
export default async (req: Request) => {
  if (req.method !== "GET") return new Response(JSON.stringify({ error: "GET only" }), { status: 405 });
  try {
    const sa = loadServiceAccount();
    const token = await getAccessToken(SCOPES);
    const H = { Authorization: `Bearer ${token}` };
    // Student lookup mode: ?uid=<uid>&email=<email> (read-only diagnostics)
    const qUid = new URL(req.url).searchParams.get("uid");
    const qEmail = new URL(req.url).searchParams.get("email");
    if (qUid || qEmail) {
      const o: any = {};
      const g2 = (v: any) => g(v);
      if (qUid) {
        for (const col of ["users", "accessCodes"]) {
          const r = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/${col}/${encodeURIComponent(qUid)}`, { headers: H }).then((x) => x.json());
          if (r.error) o[col] = { exists: false, status: r.error.code };
          else {
            const flat: any = {};
            for (const k of Object.keys(r.fields || {})) flat[k] = g2(r.fields[k]);
            o[col] = { exists: true, fields: flat };
          }
        }
      }
      if (qEmail) {
        const uq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
          method: "POST",
          headers: { ...H, "Content-Type": "application/json" },
          body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users", allDescendants: true }], where: { fieldFilter: { field: { fieldPath: "email" }, op: "EQUAL", value: { stringValue: qEmail } } }, limit: 5 } }),
        }).then((x) => x.json());
        o.userDocsByEmail = (Array.isArray(uq) ? uq : []).filter((x: any) => x.document).map((x: any) => {
          const flat: any = {};
          for (const k of Object.keys(x.document.fields || {})) flat[k] = g2(x.document.fields[k]);
          return { id: x.document.name.split("/").pop(), fields: flat };
        });
        if (uq.error) o.userDocsByEmailError = uq.error;
        // Firebase Auth account existence (admin REST). Minimal fields only.
        const lk = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
          method: "POST",
          headers: { ...H, "Content-Type": "application/json" },
          body: JSON.stringify({ email: [qEmail] }),
        }).then((x) => x.json());
        if (lk.error) o.authLookup = { status: lk.error.code, message: lk.error.message };
        else if (!lk.users?.length) o.authLookup = { exists: false };
        else {
          const u = lk.users[0];
          o.authLookup = { exists: true, localId: u.localId, email: u.email, emailVerified: u.emailVerified, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, disabled: !!u.disabled };
        }
      }
      return new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    }
    const out: any = {};

    // ?sweep=completions: read-only congrats-email audit. Mirrors
    // _remindersShared's courseDone + completionEmailsSent logic: who received
    // a course-completion congratulations email (and when), who completed a
    // course WITHOUT one, and the progress shape of anyone the scan would not
    // see as done.
    if (new URL(req.url).searchParams.get("sweep") === "completions") {
      const cq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users" }], limit: 1000 } }),
      }).then((r) => r.json()) as any;
      const adm = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/admins?pageSize=1000`, { headers: H }).then((r) => r.json()) as any;
      const adminIds = new Set<string>(((adm.documents || []) as any[]).map((d: any) => String(d.name || "").split("/").pop()).filter(Boolean));
      const COURSE_TITLES: Record<string, string> = {
        najnq9llx: "Building a Professional Portfolio Website",
        psw96tm5o: "Building a Converting Landing Page",
        qlpspor4hm: "Premium E-commerce Website Development",
      };
      const sent: any[] = [];
      const pendingDone: any[] = [];
      const sentNotDone: any[] = [];
      const noCompletedAt: any[] = [];
      let usersWithCourses = 0;
      for (const row of Array.isArray(cq) ? cq : []) {
        const d = row.document;
        if (!d) continue;
        const uid = String(d.name || "").split("/").pop();
        if (!uid || adminIds.has(uid)) continue;
        const f = d.fields || {};
        if (["admin", "super_admin", "superadmin"].includes(String(f.role?.stringValue || ""))) continue;
        if (String(f.email?.stringValue || "").toLowerCase() === "developermike5@gmail.com") continue;
        const vals = f.registeredCourses?.arrayValue?.values || [];
        const reg = vals.map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const progIds = Object.keys(f.progress?.mapValue?.fields || {});
        const scanIds = Array.from(new Set([...reg, ...progIds]));
        if (!scanIds.length) continue;
        usersWithCourses++;
        const override = (f.completedCoursesOverride?.arrayValue?.values || []).map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const sentMap = f.completionEmailsSent?.mapValue?.fields || {};
        const emailOff = f.notificationPrefs?.mapValue?.fields?.email?.booleanValue === false;
        for (const cid of scanIds) {
          const notRegistered = !reg.includes(cid);
          const prog = f.progress?.mapValue?.fields?.[cid]?.mapValue?.fields;
          const completedAt = prog?.completedAt?.timestampValue || null;
          const done = override.includes(cid) || Boolean(prog?.completedAt);
          const sentAt = sentMap[cid]?.timestampValue || null;
          const base = { uid, name: String(f.fullName?.stringValue || f.name?.stringValue || f.displayName?.stringValue || "").trim(), email: String(f.email?.stringValue || "").trim(), courseId: cid, course: COURSE_TITLES[cid] || cid, sentAt, emailOff };
          if (done && sentAt) sent.push(base);
          else if (done && !sentAt) pendingDone.push({ ...base, completedAt, viaOverride: override.includes(cid) });
          else if (!done && sentAt) sentNotDone.push(base);
          else if (prog && Object.keys(prog).length) {
            const watchedLen = (prog.watched?.arrayValue?.values || []).length;
            const checkPassedLen = (prog.checkPassed?.arrayValue?.values || []).length;
            const qsFields = prog.quizScores?.mapValue?.fields || {};
            let quizTotal = 0, quizPassed = 0;
            for (const k of Object.keys(qsFields)) {
              quizTotal++;
              const q = qsFields[k]?.mapValue?.fields || {};
              if (q.passed?.booleanValue === true) quizPassed++;
            }
            noCompletedAt.push({ uid, name: base.name, email: base.email, courseId: cid, course: COURSE_TITLES[cid] || cid, notRegistered, watchedLen, checkPassedLen, quizTotal, quizPassed, updatedAt: prog.updatedAt?.stringValue || prog.updatedAt?.timestampValue || null, progressKeys: Object.keys(prog).slice(0, 12), completedAt: null });
          }
        }
      }
      const bySent = (a: any, b: any) => String(b.sentAt || "").localeCompare(String(a.sentAt || ""));
      return new Response(JSON.stringify({
        summary: { usersScanned: (Array.isArray(cq) ? cq : []).length, usersWithCourses, sentCount: sent.length, pendingDoneCount: pendingDone.length, sentNotDoneCount: sentNotDone.length, noCompletedAtCount: noCompletedAt.length },
        sent: sent.sort(bySent),
        pendingDone: pendingDone.sort((a: any, b: any) => String(b.completedAt || "").localeCompare(String(a.completedAt || ""))),
        sentNotDone,
        noCompletedAt: noCompletedAt.slice(0, 25),
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    // Certificate sweep: ?sweep=certs lists every standard-course completion
    // and whether its certificate exists; &run=1 issues the missing ones
    // (same deterministic codes the daily congrats sweep uses, so this is an
    // idempotent backfill and never duplicates).
    const cUrl = new URL(req.url);
    if (cUrl.searchParams.get("sweep") === "certs") {
      const run = cUrl.searchParams.get("run") === "1";
      const cq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users" }], limit: 1000 } }),
      }).then((r) => r.json()) as any;
      const adm = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/admins?pageSize=1000`, { headers: H }).then((r) => r.json()) as any;
      const adminIds = new Set<string>(((adm.documents || []) as any[]).map((d: any) => String(d.name || "").split("/").pop()).filter(Boolean));
      const COURSE_TITLES: Record<string, string> = {
        najnq9llx: "Building a Professional Portfolio Website",
        psw96tm5o: "Building a Converting Landing Page",
        qlpspor4hm: "Premium E-commerce Website Development",
        "advanced-ai-mastery": "CIYA Advance Website Fullstack course",
      };
      const issued: any[] = [];
      const skipped: any[] = [];
      const existing: any[] = [];
      let issuedCount = 0;
      for (const row of Array.isArray(cq) ? cq : []) {
        const d = row.document;
        if (!d) continue;
        const uid = String(d.name || "").split("/").pop();
        if (!uid || adminIds.has(uid)) continue;
        const f = d.fields || {};
        if (["admin", "super_admin", "superadmin"].includes(String(f.role?.stringValue || ""))) continue;
        if (String(f.email?.stringValue || "").toLowerCase() === "developermike5@gmail.com") continue;
        const reg = (f.registeredCourses?.arrayValue?.values || []).map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const override = (f.completedCoursesOverride?.arrayValue?.values || []).map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const scanIds = Array.from(new Set([...reg, ...Object.keys(f.progress?.mapValue?.fields || {})])).filter(
          (cid) => override.includes(cid) || Boolean(f.progress?.mapValue?.fields?.[cid]?.mapValue?.fields?.completedAt),
        );
        for (const cid of scanIds) {
          const courseName = COURSE_TITLES[cid] || "";
          const certId = courseName ? certIdFor(uid, cid) : "";
          const base = { uid, name: String(f.fullName?.stringValue || f.name?.stringValue || "").trim(), courseId: cid, course: courseName || cid, certId };
          if (!courseName) { skipped.push({ ...base, reason: "no-title" }); continue; }
          const sentMap = f.completionEmailsSent?.mapValue?.fields || {};
          const prog = f.progress?.mapValue?.fields?.[cid]?.mapValue?.fields;
          const completedAt = prog?.completedAt?.timestampValue || sentMap?.[cid]?.timestampValue || undefined;
          if (!run) {
            const check = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/certificates/${certId}`, { headers: H });
            (check.ok ? existing : issued).push({ ...base, completedAt: completedAt || null, cohort: String(f.cohort?.stringValue || "") });
            continue;
          }
          const id = await issueCertificate(token, sa.project_id, { uid, fields: f, courseId: cid, courseName, completedAt });
          if (id) { issuedCount++; issued.push({ ...base, completedAt: completedAt || null }); }
          else skipped.push({ ...base, reason: "issue-failed-or-express" });
        }
      }
      return new Response(JSON.stringify({ summary: { run, issuedCount, issued: issued.length, existing: existing.length, skipped: skipped.length }, issued, existing, skipped }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }

    // One-off congrats re-send: ?sweep=congrats-one&email=<email>&run=1.
    // Re-sends the course-completion congratulations email for every completed
    // standard course on the named student's record (certificate kept
    // idempotently) and refreshes the completionEmailsSent marker by merging
    // with its existing entries. Without run=1 it only reports what it would
    // send. Built for deliberate re-sends, not the daily sweep.
    if (cUrl.searchParams.get("sweep") === "congrats-one") {
      const run = cUrl.searchParams.get("run") === "1";
      const oneEmail = String(cUrl.searchParams.get("email") || "").trim().toLowerCase();
      if (!oneEmail) return new Response(JSON.stringify({ error: "email param required" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const oq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users", allDescendants: true }], where: { fieldFilter: { field: { fieldPath: "email" }, op: "EQUAL", value: { stringValue: oneEmail } } }, limit: 5 } }),
      }).then((r) => r.json()) as any;
      const docs = (Array.isArray(oq) ? oq : []).filter((x: any) => x.document);
      if (!docs.length) return new Response(JSON.stringify({ error: "no-user", email: oneEmail }), { status: 404, headers: { "Content-Type": "application/json" } });
      const adm = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/admins?pageSize=1000`, { headers: H }).then((r) => r.json()) as any;
      const adminIds = new Set<string>(((adm.documents || []) as any[]).map((d: any) => String(d.name || "").split("/").pop()).filter(Boolean));
      const COURSE_TITLES: Record<string, string> = {
        najnq9llx: "Building a Professional Portfolio Website",
        psw96tm5o: "Building a Converting Landing Page",
        qlpspor4hm: "Premium E-commerce Website Development",
        "advanced-ai-mastery": "CIYA Advance Website Fullstack course",
      };
      const results: any[] = [];
      const now = new Date().toISOString();
      for (const row of docs) {
        const d = row.document;
        const uid = String(d.name || "").split("/").pop();
        const f = d.fields || {};
        if (!uid || adminIds.has(uid) || ["admin", "super_admin", "superadmin"].includes(String(f.role?.stringValue || "")) || String(f.email?.stringValue || "").toLowerCase() === "developermike5@gmail.com") {
          results.push({ uid, skipped: "admin-or-self" });
          continue;
        }
        const email = String(f.email?.stringValue || "").trim();
        const fullName = String(f.fullName?.stringValue || f.name?.stringValue || f.displayName?.stringValue || "").trim();
        const firstName = fullName.split(/\s+/)[0] || "there";
        const reg = (f.registeredCourses?.arrayValue?.values || []).map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const override = (f.completedCoursesOverride?.arrayValue?.values || []).map((x: any) => String(x.stringValue ?? "")).filter(Boolean);
        const done = Array.from(new Set([...reg, ...Object.keys(f.progress?.mapValue?.fields || {})])).filter(
          (cid) => override.includes(cid) || Boolean(f.progress?.mapValue?.fields?.[cid]?.mapValue?.fields?.completedAt),
        );
        const sentRaw = f.completionEmailsSent?.mapValue?.fields || {};
        const merged: Record<string, any> = {};
        for (const cid of done) {
          const courseName = COURSE_TITLES[cid] || "";
          if (!courseName) { results.push({ uid, cid, skipped: "no-title" }); continue; }
          const prog = f.progress?.mapValue?.fields?.[cid]?.mapValue?.fields;
          const completedAt = prog?.completedAt?.timestampValue || sentRaw[cid]?.timestampValue || undefined;
          let certId = certIdFor(uid, cid);
          const check = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/certificates/${certId}`, { headers: H });
          if (!check.ok) {
            const id = await issueCertificate(token, sa.project_id, { uid, fields: f, courseId: cid, courseName, completedAt });
            certId = id || certId;
          }
          const base = { uid, email, name: firstName, courseId: cid, course: courseName, certId, previouslySentAt: sentRaw[cid]?.timestampValue || null, completedAt: completedAt || null };
          if (!run) { results.push({ ...base, dryRun: true }); continue; }
          const html = completionEmailHtml({ firstName, courseName, certId });
          const sent = await sendZeptoHtml(email, `Congratulations ${firstName}! You completed ${courseName}`, html);
          if (sent.ok) merged[cid] = { timestampValue: now };
          results.push({ ...base, sent: sent.ok, status: sent.status, detail: sent.detail || null });
        }
        if (run && Object.keys(merged).length) {
          await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/users/${uid}?updateMask.fieldPaths=completionEmailsSent`, {
            method: "PATCH",
            headers: { ...H, "Content-Type": "application/json" },
            body: JSON.stringify({ fields: { completionEmailsSent: { mapValue: { fields: { ...sentRaw, ...merged } } } } }),
          });
        }
      }
      return new Response(JSON.stringify({ summary: { run, matches: docs.length, sentCount: run ? results.filter((r: any) => r.sent).length : 0 }, results }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    // Read-only legacy sweep: users missing registration fields and/or an
    // accessCodes doc (profiles created before the onboarding redesign).
    const uUrl = new URL(req.url);
    if (uUrl.searchParams.get("sweep") === "legacy") {
      const t0 = Date.now();
      const uq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
        method: "POST",
        headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "users" }], limit: 1000 } }),
      }).then(r => r.json()) as any;
      if (uq.error) return new Response(JSON.stringify({ error: uq.error }), { status: 500, headers: { "content-type": "application/json" } });
      const rows = (Array.isArray(uq) ? uq : []).filter((x: any) => x.document);
      const flagged: any[] = [];
      const allNonAdmin: string[] = [];
      const byUid: Record<string, any> = {};
      let admins = 0;
      for (const row of rows) {
        const d = row.document;
        const uid = String(d.name || "").split("/").pop();
        const f = d.fields || {};
        if (f.isAdmin?.booleanValue === true) { admins++; continue; }
        allNonAdmin.push(uid);
        const email = g(f.email), cohort = g(f.cohort), ct = g(f.courseType), os = g(f.onboardingStatus);
        const missing: string[] = [];
        if (!email) missing.push("email");
        if (!cohort) missing.push("cohort");
        if (!ct) missing.push("courseType");
        if (!os) missing.push("onboardingStatus");
        if (missing.length) {
          const e: any = {
            uid, name: g(f.fullName) || null, email: email || null, whatsapp: g(f.whatsapp) || null,
            cohort: cohort || null, courseType: ct || null, approvalStatus: g(f.approvalStatus) || null,
            missing, hasAccessCodes: null, ciyaCode: null,
          };
          flagged.push(e);
          byUid[uid] = e;
        }
      }
      const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents`;
      const check = async (uid: string, isFlagged: boolean) => {
        const r = await fetch(`${base}/accessCodes/${encodeURIComponent(uid)}`, { headers: H }).then(x => x.json()) as any;
        const has = !r.error && r.fields && r.fields.ciyaCode;
        if (isFlagged) {
          byUid[uid].hasAccessCodes = !!has;
          if (has) byUid[uid].ciyaCode = g(r.fields.ciyaCode);
        }
        return { uid, has: !!has };
      };
      let codeChecked = 0;
      let timedOut = false;
      for (let i = 0; i < allNonAdmin.length && !timedOut; i += 12) {
        const batch = allNonAdmin.slice(i, i + 12);
        await Promise.all(batch.map(async (uid) => {
          await check(uid, uid in byUid);
          codeChecked++;
        }));
        if (Date.now() - t0 > 8000) timedOut = true;
      }
      const noCodeUnflagged = timedOut ? null : allNonAdmin.filter(uid => {
        const e = flagged.find(f => f.uid === uid);
        return !(e && e.hasAccessCodes);
      }).length;
      return new Response(JSON.stringify({
        totalUsers: rows.length, admins, flaggedCount: flagged.length,
        flagged, codeChecksRun: codeChecked, codeChecksTimedOut: timedOut,
        nonAdminsWithoutAccessCodes: noCodeUnflagged,
      }, null, 1), { headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
    }

    // Latest deployed rulesets: dump services so nothing is mis-filtered.
    const rsList = await fetch(`https://firebaserules.googleapis.com/v1/projects/${sa.project_id}/rulesets?pageSize=25`, { headers: H }).then(r => r.json()) as any;
    if (rsList.error) out.rulesListError = rsList.error;
    const all = rsList.rulesets || [];
    out.rulesetServices = all.map((r: any) => ({ name: r.name, service: r.metadata?.service, created: r.createTime }));
    const newest = all[0];
    if (newest) {
      const full = await fetch(`https://firebaserules.googleapis.com/v1/${newest.name}`, { headers: H }).then(r => r.json()) as any;
      out.ruleset = { name: newest.name, created: newest.createTime, source: (full.source?.files || []).map((f: any) => f.content).join("\n") };
    }

    // FCM v1 API probe: does this project accept Cloud Messaging calls at all?
    try {
      const msgToken = await getAccessToken("https://www.googleapis.com/auth/firebase.messaging");
      const fcmRes = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${msgToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token: "dummy-token-probe-0000", notification: { title: "t", body: "b" } } }),
      });
      const fcmText = await fcmRes.text();
      out.fcmProbe = { status: fcmRes.status, body: fcmText.slice(0, 400) };
    } catch (e: any) {
      out.fcmProbe = { error: String(e?.message || e) };
    }

    // Push diagnostics: which users hold FCM tokens, and their channel prefs.
    const uq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
      method: "POST",
      headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: { from: [{ collectionId: "users" }], limit: 1000 },
      }),
    }).then(r => r.json()) as any;
    const users: any[] = [];
    for (const row of Array.isArray(uq) ? uq : []) {
      const d = row.document;
      if (!d) continue;
      const uid = String(d.name || "").split("/").pop();
      const f = d.fields || {};
      const toks = f.fcmTokens?.mapValue?.fields || {};
      const prefs = f.notificationPrefs?.mapValue?.fields || {};
      const gp = (x: any) => x?.booleanValue === true || x?.booleanValue === false ? x.booleanValue : undefined;
      users.push({
        uid,
        isAdmin: f.isAdmin?.booleanValue === true,
        tokens: Object.keys(toks).length,
        tokenSample: Object.keys(toks).slice(0, 2).map(t => t.slice(-8)),
        prefs: { email: gp(prefs.email), inApp: gp(prefs.inApp), push: gp(prefs.push) },
      });
    }
    out.pushUsers = users;

    // Recent notifications docs via runQuery (ordered by createdAt desc).
    const runq = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
      method: "POST",
      headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "notifications" }],
          orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
          limit: 12,
        },
      }),
    }).then(r => r.json()) as any;
    out.notifications = (Array.isArray(runq) ? runq : []).filter((x: any) => x.document).map((x: any) => {
      const d = x.document;
      const f: any = {};
      for (const k of ["userId", "isRead", "title", "type", "createdAt"]) f[k] = g(d.fields?.[k]);
      return { id: d.name.split("/").pop(), ...f };
    });
    if (runq.error) out.notificationsError = runq.error;

    // Global offline-mode signal + the test broadcast's read receipts.
    const sigRes = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/settings/system_signals`, { headers: H }).then(r => r.json()) as any;
    if (sigRes.error) out.systemSignalsError = sigRes.error;
    else {
      const sf: any = {};
      for (const k of Object.keys(sigRes.fields || {})) sf[k] = g(sigRes.fields[k]);
      out.system_signals = sf;
    }
    const nRes = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/notifications/v7l5XuM1bxjTkiWFD5jk`, { headers: H }).then(r => r.json()) as any;
    if (nRes.error) out.testNotifError = nRes.error;
    else out.testNotif = { id: nRes.name.split('/').pop(), userId: g(nRes.fields?.userId), isRead: g(nRes.fields?.isRead), title: g(nRes.fields?.title), type: g(nRes.fields?.type) };
    const rrRes = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/notifications/v7l5XuM1bxjTkiWFD5jk/readReceipts?pageSize=25`, { headers: H }).then(r => r.json()) as any;
    if (rrRes.error) out.readReceiptsError = rrRes.error;
    else out.readReceipts = (rrRes.documents || []).map((d: any) => ({ id: d.name.split('/').pop(), uid: g(d.fields?.uid), isRead: g(d.fields?.isRead), readAt: g(d.fields?.readAt), updatedAt: g(d.fields?.updatedAt) }));

    // Collection-group sweep across the whole database: any readReceipts
    // subcollection living outside notifications breaks the client's
    // collection-group query under the deployed rules.
    try {
      const cgRes = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents:runQuery`, {
        method: 'POST',
        headers: { ...H, 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'readReceipts', allDescendants: true }], limit: 25 } })
      }).then(r => r.json()) as any;
      if (Array.isArray(cgRes)) {
        out.readReceiptsGroup = cgRes.filter((x: any) => x.document).map((x: any) => (x.document.name.split('/documents/')[1]));
      } else {
        out.readReceiptsGroupError = cgRes;
      }
    } catch (cgErr: any) {
      out.readReceiptsGroupError = String(cgErr?.message || cgErr);
    }

    // Admins docs.
    const ares = await fetch(`https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/${FIRESTORE_DB}/documents/admins?pageSize=10`, { headers: H }).then(r => r.json()) as any;
    out.admins = (ares.documents || []).map((d: any) => {
      const f: any = {};
      for (const k of ["email", "role", "permissions"]) f[k] = g(d.fields?.[k]);
      return { id: d.name.split("/").pop(), ...f };
    });
    if (ares.error) out.adminsError = ares.error;

    return new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json" } });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || "diag failed" }), { status: 500 });
  }
};
