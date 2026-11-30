/**
 * Branded CIYA login-details email, built in code. This overrides whatever
 * template is stored in ZeptoMail: both sends (beginner welcome + paid
 * approval) go out as raw HTML through the /v1.1/email endpoint, so this
 * file is the single source of truth for what students receive.
 * One template serves beginner, Advanced and Masterclass alike; the real
 * course title is always injected (never a generic label).
 */

export interface LoginEmailOpts {
  variant: "beginner" | "paid";
  fullName: string;
  toEmail: string;
  tempPassword: string;
  ciyaCode: string;
  courseTitle?: string;
  cohort?: string;
  appUrl: string;
}

const esc = (v: string) =>
  String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const firstName = (fullName: string) => String(fullName || "").trim().split(/\s+/)[0] || "there";

export function buildLoginEmailHtml(opts: LoginEmailOpts): { subject: string; html: string; text: string } {
  const paid = opts.variant === "paid";
  const course = String(opts.courseTitle || "").trim() || "your CIYA course";
  const name = firstName(opts.fullName);
  const year = new Date().getFullYear();
  const badge = paid ? "PAYMENT CONFIRMED" : "WELCOME TO CIYA";
  const badgeBg = paid ? "#f59e0b" : "#14b8a6";
  const badgeColor = paid ? "#78350f" : "#042f2e";
  const headline = paid ? `Payment confirmed, ${esc(name)}!` : `Welcome to CIY Academy, ${esc(name)}!`;
  const intro = paid
    ? `We have confirmed your payment for <strong>${esc(course)}</strong>. Your account is ready, and your login details are below.`
    : `Your account for <strong>${esc(course)}</strong> has been created, and your login details are right here in this email.`;

  const subject = paid
    ? `Payment confirmed: your CIYA login details for ${course}`
    : `Your CIYA login details for ${course}`;

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#e8f0ef;font-family:Arial,Helvetica,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your CIYA login details for ${esc(course)}: temporary password and access code inside.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#e8f0ef;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(2,6,23,0.12);">

<!-- Header -->
<tr><td style="background-color:#020617;padding:30px 40px 22px 40px;text-align:center;">
  <div style="font-size:30px;font-weight:bold;letter-spacing:6px;color:#ffffff;">CIYA</div>
  <div style="font-size:10px;letter-spacing:3px;color:#5eead4;margin-top:6px;">CREATE IT YOURSELF ACADEMY</div>
  <div style="height:3px;width:64px;background-color:#f59e0b;margin:14px auto 0 auto;border-radius:2px;">&nbsp;</div>
</td></tr>

<!-- Body -->
<tr><td style="padding:34px 40px 8px 40px;background-color:#ffffff;">
  <span style="display:inline-block;background-color:${badgeBg};color:${badgeColor};font-size:11px;font-weight:bold;letter-spacing:2px;padding:7px 14px;border-radius:999px;">${badge}</span>
  <h1 style="margin:16px 0 0 0;font-size:24px;line-height:1.3;color:#0f172a;">${headline}</h1>
  <p style="margin:12px 0 0 0;font-size:15px;line-height:1.65;color:#334155;">${intro}</p>
</td></tr>

<!-- Login details card -->
<tr><td style="padding:20px 40px 0 40px;background-color:#ffffff;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;">
    <tr><td style="padding:18px 22px 6px 22px;">
      <div style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#0f766e;text-transform:uppercase;">Your login details</div>
    </td></tr>
    <tr><td style="padding:4px 22px 0 22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="padding:8px 0;font-size:13px;color:#475569;width:150px;">Email address</td>
          <td style="padding:8px 0;font-size:13px;color:#0f172a;font-weight:bold;">${esc(opts.toEmail)}</td>
        </tr>
        <tr>
          <td style="padding:8px 0;font-size:13px;color:#475569;">Temporary password</td>
          <td style="padding:8px 0;"><span style="display:inline-block;background-color:#0f172a;color:#5eead4;font-family:'Courier New',Courier,monospace;font-size:14px;font-weight:bold;letter-spacing:1px;padding:7px 12px;border-radius:8px;">${esc(opts.tempPassword)}</span></td>
        </tr>
        <tr>
          <td style="padding:10px 0 16px 0;font-size:13px;color:#475569;vertical-align:top;">CIYA access code</td>
          <td style="padding:10px 0 16px 0;"><span style="display:inline-block;background-color:#fef3c7;border:1px solid #fcd34d;color:#78350f;font-family:'Courier New',Courier,monospace;font-size:14px;font-weight:bold;letter-spacing:2px;padding:7px 12px;border-radius:8px;">${esc(opts.ciyaCode)}</span><div style="font-size:12px;color:#92400e;margin-top:6px;line-height:1.5;">This code unlocks <strong>${esc(course)}</strong>. Only you and the academy admin can see it.</div></td>
        </tr>
      </table>
    </td></tr>
  </table>
</td></tr>

<!-- Next steps -->
<tr><td style="padding:22px 40px 0 40px;background-color:#ffffff;">
  <div style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#0f172a;text-transform:uppercase;">What to do next</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;">
    <tr><td style="padding:6px 0;font-size:14px;line-height:1.6;color:#334155;"><strong style="color:#0d9488;">1.</strong>&nbsp; Install the CIYA app on your phone (or open it if it is already installed).</td></tr>
    <tr><td style="padding:6px 0;font-size:14px;line-height:1.6;color:#334155;"><strong style="color:#0d9488;">2.</strong>&nbsp; Sign in with your email address and the temporary password above.</td></tr>
    <tr><td style="padding:6px 0;font-size:14px;line-height:1.6;color:#334155;"><strong style="color:#0d9488;">3.</strong>&nbsp; Set your own permanent password right away. The dashboard stays locked until you do.</td></tr>
    <tr><td style="padding:6px 0;font-size:14px;line-height:1.6;color:#334155;"><strong style="color:#0d9488;">4.</strong>&nbsp; Enter your CIYA access code to unlock <strong>${esc(course)}</strong> and start learning.</td></tr>
  </table>
</td></tr>

<!-- CTA -->
<tr><td style="padding:26px 40px 30px 40px;background-color:#ffffff;text-align:center;">
  <a href="${esc(opts.appUrl)}" style="display:inline-block;background-color:#f59e0b;color:#78350f;font-size:14px;font-weight:bold;letter-spacing:1px;text-decoration:none;padding:14px 34px;border-radius:999px;">Open CIYA</a>
  <p style="margin:14px 0 0 0;font-size:12px;line-height:1.6;color:#64748b;">Keep this email safe. You will need your CIYA access code again.</p>
</td></tr>

<!-- Footer -->
<tr><td style="background-color:#020617;padding:24px 40px;text-align:center;">
  <div style="font-size:12px;color:#5eead4;font-weight:bold;letter-spacing:1px;">Create It Yourself Academy (CIYA)</div>
  <div style="font-size:11px;color:#64748b;margin-top:8px;line-height:1.6;">Bridging the digital skill gap in Nigeria and Africa, one youth at a time.<br />&copy; ${year} Create It Yourself Academy (CIYA). All rights reserved.</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = paid
    ? `Payment confirmed, ${name}! We have confirmed your payment for ${course}. Your CIYA login details: Email: ${opts.toEmail} | Temporary password: ${opts.tempPassword} | CIYA access code: ${opts.ciyaCode} (unlocks ${course}). Install the CIYA app, sign in with the temporary password, set your own permanent password (the dashboard stays locked until you do), then enter your access code to unlock the course. ${opts.appUrl}`
    : `Welcome to CIY Academy, ${name}! Your account for ${course} has been created. Your CIYA login details: Email: ${opts.toEmail} | Temporary password: ${opts.tempPassword} | CIYA access code: ${opts.ciyaCode} (unlocks ${course}). Install the CIYA app, sign in with the temporary password, set your own permanent password (the dashboard stays locked until you do), then enter your access code to unlock the course. ${opts.appUrl}`;

  return { subject, html, text };
}
