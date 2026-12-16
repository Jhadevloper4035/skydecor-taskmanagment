import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

const LOGO_CID = 'skydecor-welcome-logo';
const logoPath = fileURLToPath(new URL('../assets/skydecor-email-logo.png', import.meta.url));

function logoAttachment() {
  return { filename: 'skydecor-logo.png', path: logoPath, cid: LOGO_CID, contentType: 'image/png' };
}

function escapeHtml(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function roleLabel(role) {
  return String(role || 'Team member').split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

export function buildWelcomeEmail({ name, email, role, phone, designation, department, timezone, reportingPerson, passwordSetupUrl }) {
  const reportingDetails = reportingPerson ? `${reportingPerson.name} (${roleLabel(reportingPerson.role)})${reportingPerson.email ? ` · ${reportingPerson.email}` : ''}` : 'Not assigned';
  const details = [
    ['Name', name], ['Email', email], ['Account type', roleLabel(role)],
    ['Reporting person', reportingDetails], ['Department', department], ['Designation', designation], ['Mobile number', phone], ['Timezone', timezone],
  ].filter(([, value]) => value);
  const rows = details.map(([label, value]) => `<tr><td style="padding:11px 16px;border-bottom:1px solid #e8eef4;color:#66778a;font-size:14px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:11px 16px;border-bottom:1px solid #e8eef4;color:#1e3145;font-size:14px;font-weight:600;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`).join('');
  const signInUrl = `${env.webUrl}/auth/sign-in`;
  const text = [
    `Welcome to Skydecor Task Management, ${name}.`, '',
    'Your account details:', ...details.map(([label, value]) => `${label}: ${value}`), '',
    `Set or change your password: ${passwordSetupUrl}`,
    'Request a verification code at this link, then choose your password.',
    `Sign in: ${signInUrl}`, '',
    'Your password is never sent by email. Do not share your password or verification code. If you were not expecting this account, contact your administrator.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Welcome to Skydecor Task Management</title></head>
<body style="margin:0;padding:0;background:#edf2f7;font-family:Arial,Helvetica,sans-serif;color:#1e3145;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your account is ready. Set your password to get started.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf2f7;"><tr><td align="center" style="padding:28px 12px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td align="center" style="background:#1f3042;padding:24px 28px;text-align:center;"><img src="cid:${LOGO_CID}" width="180" alt="Skydecor" style="display:block;width:180px;max-width:100%;height:auto;margin:0 auto;color:#ffffff;font-weight:bold;font-size:20px;"></td></tr>
      <tr><td style="padding:32px 28px 12px;"><p style="margin:0 0 12px;color:#1683c5;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">Your account is ready</p><h1 style="margin:0 0 14px;color:#1c3044;font-size:25px;line-height:1.3;">Welcome to Skydecor, ${escapeHtml(name)}</h1><p style="margin:0;color:#56687a;font-size:15px;line-height:1.6;">Your Task Management account is ready. Review your details below, then set your password to sign in.</p></td></tr>
      <tr><td style="padding:18px 28px 0;"><h2 style="margin:0 0 12px;color:#1c3044;font-size:16px;">Your account details</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e1e9f0;">${rows}</table></td></tr>
      <tr><td style="padding:26px 28px 0;"><a href="${escapeHtml(passwordSetupUrl)}" style="display:inline-block;padding:14px 24px;background:#087bb9;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;border-radius:6px;">Set or change password</a><p style="margin:14px 0 0;color:#56687a;font-size:14px;line-height:1.6;">You’ll receive a verification code before choosing a password. Already set one? <a href="${escapeHtml(signInUrl)}" style="color:#087bb9;">Sign in</a>.</p></td></tr>
      <tr><td style="padding:24px 28px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf6fc;border-left:3px solid #087bb9;"><tr><td style="padding:14px 16px;color:#38566d;font-size:13px;line-height:1.6;"><strong>Keep your account secure.</strong> We never send your password by email. Do not share your password or verification code.</td></tr></table></td></tr>
      <tr><td style="padding:20px 28px;background:#f8fafc;color:#738294;font-size:12px;line-height:1.6;">This is an automated message from Skydecor Task Management. If you were not expecting an account, please contact your administrator.</td></tr>
    </table>
  </td></tr></table>
</body></html>`;

  return { text, html, attachments: [logoAttachment()] };
}

export function buildPasswordResetEmail(code) {
  const text = `Your Skydecor Task Management password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email. Never share your code.`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your password reset code</title></head>
<body style="margin:0;padding:0;background:#edf2f7;font-family:Arial,Helvetica,sans-serif;color:#1e3145;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Use your verification code to reset your password.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf2f7;"><tr><td align="center" style="padding:28px 12px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td align="center" style="background:#1f3042;padding:24px 28px;text-align:center;"><img src="cid:${LOGO_CID}" width="180" alt="Skydecor" style="display:block;width:180px;max-width:100%;height:auto;margin:0 auto;color:#ffffff;font-weight:bold;font-size:20px;"></td></tr>
      <tr><td style="padding:32px 28px 12px;"><p style="margin:0 0 12px;color:#1683c5;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">Password reset</p><h1 style="margin:0 0 14px;color:#1c3044;font-size:25px;line-height:1.3;">Your verification code</h1><p style="margin:0;color:#56687a;font-size:15px;line-height:1.6;">Use the code below to reset your Skydecor Task Management password. Select and copy the code, then return to the reset page.</p></td></tr>
      <tr><td align="center" style="padding:20px 28px 8px;"><table role="presentation" cellspacing="0" cellpadding="0" style="background:#edf6fc;border:1px solid #d2e8f5;border-radius:8px;"><tr><td align="center" style="padding:18px 32px;"><span style="color:#087bb9;font-family:Arial,Helvetica,sans-serif;font-size:32px;line-height:1.2;font-weight:bold;letter-spacing:4px;user-select:all;">${escapeHtml(code)}</span></td></tr></table><p style="margin:14px 0 0;color:#56687a;font-size:14px;">This code expires in <strong>10 minutes</strong>.</p></td></tr>
      <tr><td style="padding:24px 28px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf6fc;border-left:3px solid #087bb9;"><tr><td style="padding:14px 16px;color:#38566d;font-size:13px;line-height:1.6;"><strong>Keep your account secure.</strong> Never share your verification code. If you did not request a password reset, you can ignore this email.</td></tr></table></td></tr>
      <tr><td style="padding:20px 28px;background:#f8fafc;color:#738294;font-size:12px;line-height:1.6;">This is an automated message from Skydecor Task Management.</td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { text, html, attachments: [logoAttachment()] };
}

export function buildNotificationEmail({ title, body, category, actionUrl, actionLabel }) {
  const lines = String(body || '').split(/\r?\n/);
  const message = lines.map((line) => {
    const meet = line.match(/^Google Meet:\s*(\S+)\s*$/);
    if (meet) {
      try {
        const url = new URL(meet[1]);
        if (url.protocol === 'https:' && url.hostname === 'meet.google.com' && !url.username && !url.password) {
          return `Google Meet: <a href="${escapeHtml(url.href)}" style="color:#087bb9;">${escapeHtml(url.href)}</a>`;
        }
      } catch { /* Render invalid links as plain text. */ }
    }
    return escapeHtml(line);
  }).join('<br>');
  const text = `${title}\n\n${body || ''}\n\n${actionLabel}: ${actionUrl}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#edf2f7;font-family:Arial,Helvetica,sans-serif;color:#1e3145;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf2f7;"><tr><td align="center" style="padding:28px 12px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td align="center" style="background:#1f3042;padding:24px 28px;"><img src="cid:${LOGO_CID}" width="180" alt="Skydecor" style="display:block;width:180px;max-width:100%;height:auto;margin:0 auto;color:#ffffff;font-weight:bold;"></td></tr>
      <tr><td style="padding:32px 28px 12px;"><p style="margin:0 0 12px;color:#1683c5;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">${category === 'task' ? 'Task notification' : category === 'meeting' ? 'Meeting notification' : 'Account notification'}</p><h1 style="margin:0;color:#1c3044;font-size:25px;line-height:1.3;">${escapeHtml(title)}</h1></td></tr>
      <tr><td style="padding:12px 28px 0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e1e9f0;"><tr><td style="padding:18px;color:#38566d;font-size:15px;line-height:1.7;overflow-wrap:anywhere;">${message}</td></tr></table></td></tr>
      <tr><td style="padding:26px 28px 32px;"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:14px 24px;background:#087bb9;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;border-radius:6px;">${escapeHtml(actionLabel)}</a></td></tr>
      <tr><td style="padding:20px 28px;background:#f8fafc;color:#738294;font-size:12px;line-height:1.6;">This is an automated message from Skydecor Task Management. Sign in to view the latest details.</td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { text, html, attachments: [logoAttachment()] };
}
