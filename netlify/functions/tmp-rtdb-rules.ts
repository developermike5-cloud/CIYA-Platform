/** TEMPORARY: applies the admin delete rules to the live RTDB (rules REST API), cleans a stray test path, then is removed. */
import crypto from "crypto";

const RTDB_URL = "https://gen-lang-client-0862975917-default-rtdb.europe-west1.firebasedatabase.app";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email";
const REQUIRED_KEY = "ca18f5d3b8f09faebf7ae4cb7c089497";
const ORPHANS = ["buzz_messages/group_1796051007521_esyxc", "buzz_comments/group_1796051007521_esyxc"];

const ADMIN_WRITE = "auth != null && (auth.uid === 'a26a8d1a-84d2-4baf-9e14-c8c2dec6a164' || auth.token.email === 'developermike5@gmail.com' || auth.token.email === 'superadmin@mailto.plus')";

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

export default async (req: Request) => {
  const url = new URL(req.url);
  if (url.searchParams.get("key") !== REQUIRED_KEY) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });
  try {
    const token = await getAccessToken();
    const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    if (req.method === "GET") {
      const live = await fetch(`${RTDB_URL}/.settings/rules.json`, { headers: H }).then((r) => r.json());
      return new Response(JSON.stringify({ ok: true, liveKeys: Object.keys(live.rules || {}) }), { headers: { "Content-Type": "application/json" } });
    }
    if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST to apply, GET to inspect" }), { status: 405 });

    // Read the LIVE rules so nothing else on the database is disturbed.
    const liveRes = await fetch(`${RTDB_URL}/.settings/rules.json`, { headers: H });
    if (!liveRes.ok) return new Response(JSON.stringify({ stage: "read live rules", status: liveRes.status, body: (await liveRes.text()).slice(0, 300) }), { status: 500 });
    const live = await liveRes.json();
    const rules = live.rules || {};

    // Admins may rewrite a whole buzz group subtree when deleting the group.
    rules.buzz_messages = rules.buzz_messages || {};
    rules.buzz_messages.$groupId = rules.buzz_messages.$groupId || {};
    rules.buzz_messages.$groupId[".write"] = ADMIN_WRITE;
    rules.buzz_comments = rules.buzz_comments || {};
    rules.buzz_comments.$groupId = rules.buzz_comments.$groupId || {};
    rules.buzz_comments.$groupId[".write"] = ADMIN_WRITE;

    const put = await fetch(`${RTDB_URL}/.settings/rules.json`, { method: "PUT", headers: H, body: JSON.stringify({ rules }) });
    const putBody = await put.text();
    if (!put.ok) return new Response(JSON.stringify({ stage: "put rules", status: put.status, body: putBody.slice(0, 400) }), { status: 500 });

    const cleaned: Record<string, number> = {};
    for (const path of ORPHANS) {
      const del = await fetch(`${RTDB_URL}/${path}.json`, { method: "DELETE", headers: H });
      cleaned[path] = del.status;
    }

    const verify = await fetch(`${RTDB_URL}/.settings/rules.json`, { headers: H }).then((r) => r.json());
    return new Response(JSON.stringify({
      ok: true,
      buzzMessagesWrite: verify.rules?.buzz_messages?.$groupId?.[".write"]?.slice(0, 60) || null,
      buzzCommentsWrite: verify.rules?.buzz_comments?.$groupId?.[".write"]?.slice(0, 60) || null,
      cleaned,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), { status: 500 });
  }
};
