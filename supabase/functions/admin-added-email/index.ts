// Sends "You've been added as an admin on Hemera" when a row is added to public.admins.
// Called by the database (trigger admins_added_email_trg, via pg_net) with { admin_id }.
// No secret needed: the function only emails an admin row added in the last 15 minutes,
// and admin_email_log makes sure it goes out once.
// Uses the same Brevo secrets as vendor-lifecycle-email: BREVO_API_KEY, SENDER_EMAIL, SENDER_NAME, REPLY_TO_EMAIL.
// Optional: ADMIN_SITE_URL (e.g. https://admin.example.com) adds a "Sign in" button.
// Deploy: supabase functions deploy admin-added-email --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SUPPORT_EMAIL = 'hemerasupport@gmail.com';
const C = { page: '#F5F3EE', card: '#FFFFFF', border: '#F0E9E0', red: '#E23A2E', dark: '#1A1A1A', text: '#4A4642', muted: '#8A8580' };
const FONT = "'Poppins', 'Segoe UI', Helvetica, Arial, sans-serif";

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Superadmin (full access)',
  food_admin: 'Food Domain Admin', laundry_admin: 'Laundry Domain Admin', eplan_admin: 'E-Plan Domain Admin',
  finance_admin: 'Finance Admin', support_admin: 'Support Admin', vendor_manager: 'Vendor Manager',
};
const SECTION_LABELS: Record<string, string> = {
  'echop.partners': 'Restaurants (E-Chop partners)', 'echop.stores': 'Restaurant stores', 'echop.orders': 'E-Chop orders',
  'echop.dispatch': 'E-Chop dispatch', 'echop.products': 'Food products', 'echop.product_requests': 'Product requests',
  'echop.promotions': 'Food promotions', 'ewash.partners': 'Laundry partners', 'ewash.orders': 'E-Wash orders',
  'ewash.dispatch': 'E-Wash dispatch', 'ewash.subscriptions': 'E-Wash subscriptions', 'eplan.plans': 'E-Plan orders',
  'eplan.meals': 'E-Plan meals', 'eplan.payments': 'E-Plan payments', 'finance.payments': 'Payments',
  'finance.customer_withdrawals': 'Customer withdrawals', 'finance.partner_withdrawals': 'Partner withdrawals',
  'finance.earnings': 'Hemera earnings', 'support.customers': 'Customer management', 'support.chat': 'Support chat',
  'support.notifications': 'Notifications',
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type AdminRow = {
  id: string; email: string; full_name: string | null; role: string; roles: string[] | null;
  scopes: string[] | null; status: string; invited_by: string | null; created_at: string | null;
};

function build(a: AdminRow, inviterName: string | null, siteUrl: string | null) {
  const first = (a.full_name ?? '').trim().split(/\s+/)[0] || 'there';
  const isSuper = a.role === 'superadmin';
  const roles = isSuper ? ['superadmin'] : (a.roles?.length ? a.roles : [a.role]);
  const roleText = roles.map((r) => ROLE_LABELS[r] ?? r);
  const sections = isSuper ? [] : [...new Set((a.scopes ?? []).map((p) => p.split('.').slice(0, 2).join('.')))]
    .map((k) => SECTION_LABELS[k]).filter(Boolean) as string[];
  const invited = a.status === 'invited';
  const by = inviterName ? ` by ${inviterName}` : '';

  const subject = "You've been added as an admin on Hemera";
  const intro = `Hi ${first}, you've been added as an admin on the Hemera dashboard${by}.`;
  const signIn = invited
    ? 'We\'ve sent you a separate email with a link to set your password. Open it to sign in for the first time.'
    : 'Your account is ready. The person who added you will share your sign-in password with you. Please change it after you sign in.';

  const p = (h: string) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};">${h}</p>`;
  const list = (title: string, items: string[]) => items.length ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;background:${C.page};border-radius:14px;">
        <tr><td style="padding:16px 20px 8px;">
          <p style="margin:0 0 10px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:1px;color:${C.muted};">${title}</p>
          ${items.map((i) => `<p style="margin:0 0 8px;font-family:${FONT};font-size:14px;line-height:20px;color:${C.dark};"><span style="color:${C.red};font-weight:700;">•</span>&nbsp; ${esc(i)}</p>`).join('')}
        </td></tr>
      </table>` : '';
  const button = siteUrl ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;"><tr>
        <td style="background:${C.red};border-radius:12px;"><a href="${esc(siteUrl)}/login" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">Open the admin dashboard</a></td>
      </tr></table>` : '';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">
<title>${esc(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet">
<style>@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap');</style>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">You now have access to the Hemera admin dashboard.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};"><tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
    <tr><td style="padding:0 4px 20px;">
      <span style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:700;color:${C.dark};">Hem<span style="color:${C.red};font-style:italic;">era</span></span>
      <span style="font-family:${FONT};font-size:10px;font-weight:600;letter-spacing:3px;color:${C.muted};padding-left:6px;">ADMIN</span>
    </td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:20px;overflow:hidden;">
      <div style="height:4px;background:${C.red};font-size:0;line-height:0;">&nbsp;</div>
      <div style="padding:32px 28px 12px;">
        <h1 style="margin:0 0 18px;font-family:${FONT};font-size:22px;line-height:30px;font-weight:700;color:${C.dark};">Welcome to the Hemera team</h1>
        ${p(esc(intro))}
        ${list(roleText.length > 1 ? 'YOUR ROLES' : 'YOUR ROLE', roleText)}
        ${list('WHAT YOU CAN MANAGE', sections)}
        ${p(esc(signIn))}
        ${button}
        ${p(`Questions? Contact <a href="mailto:${SUPPORT_EMAIL}" style="color:${C.red};text-decoration:none;font-weight:600;">${SUPPORT_EMAIL}</a>.`)}
        <p style="margin:8px 0 20px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};">Best regards,<br><strong style="color:${C.dark};">The Hemera Team</strong></p>
      </div>
    </td></tr>
    <tr><td style="padding:20px 4px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">
      You're receiving this because you were added as an admin on Hemera. If you weren't expecting it, contact ${SUPPORT_EMAIL}.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;

  const text = [
    'Welcome to the Hemera team', '', intro, '',
    `${roleText.length > 1 ? 'Your roles' : 'Your role'}: ${roleText.join(', ')}`,
    ...(sections.length ? ['', 'What you can manage:', ...sections.map((s) => `- ${s}`)] : []),
    '', signIn, ...(siteUrl ? ['', `Sign in: ${siteUrl}/login`] : []),
    '', `Questions? Contact ${SUPPORT_EMAIL}.`, '', 'Best regards,', 'The Hemera Team',
  ].join('\n');

  return { subject, html, text, first };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let adminId = '';
  try { adminId = String((await req.json())?.admin_id ?? ''); } catch { return json(400, { error: 'invalid_json' }); }
  if (!/^[0-9a-f-]{36}$/i.test(adminId)) return json(400, { error: 'bad_admin_id' });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: a, error } = await db.from('admins').select('*').eq('id', adminId).maybeSingle<AdminRow>();
  if (error || !a?.email) return json(200, { skipped: 'no_admin' });
  if (a.created_at && Date.now() - new Date(a.created_at).getTime() > 15 * 60 * 1000) return json(200, { skipped: 'too_old' });

  const { error: claimErr } = await db.from('admin_email_log').insert({ admin_id: a.id });
  if (claimErr) {
    if (claimErr.code === '23505') return json(200, { skipped: 'already_sent' });
    console.error('[admin-email] claim failed', claimErr);
    return json(500, { error: 'claim_failed' });
  }
  const release = () => db.from('admin_email_log').delete().eq('admin_id', a.id);

  try {
    let inviter: string | null = null;
    if (a.invited_by) {
      const { data: inv } = await db.from('admins').select('full_name').eq('id', a.invited_by).maybeSingle<{ full_name: string | null }>();
      inviter = inv?.full_name?.trim() || null;
    }
    const site = (Deno.env.get('ADMIN_SITE_URL') ?? '').replace(/\/+$/, '') || null;
    const mail = build(a, inviter, site);
    const sender = Deno.env.get('SENDER_EMAIL') ?? SUPPORT_EMAIL;

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': Deno.env.get('BREVO_API_KEY') ?? '', 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: Deno.env.get('SENDER_NAME') ?? 'Hemera', email: sender },
        to: [{ email: a.email, name: mail.first }],
        replyTo: { email: Deno.env.get('REPLY_TO_EMAIL') ?? sender, name: 'Hemera Support' },
        subject: mail.subject, htmlContent: mail.html, textContent: mail.text, tags: ['admin-added'],
      }),
    });
    if (!res.ok) {
      console.error('[admin-email] provider error', res.status, await res.text());
      await release();
      return json(502, { error: 'send_failed' });
    }
    const sent = await res.json().catch(() => ({}));
    await db.from('admin_email_log').update({ provider_id: sent?.messageId ?? null }).eq('admin_id', a.id);
    return json(200, { sent: true, to: a.email });
  } catch (e) {
    console.error('[admin-email] unexpected', e);
    await release();
    return json(500, { error: 'unexpected' });
  }
});
