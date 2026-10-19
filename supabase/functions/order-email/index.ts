// order-email: the "order confirmed" email, sent by the database when a payment
// creates an order (see 20261019040000_order_dispatch.sql).
//
// Deploy: Supabase Dashboard → Edge Functions → Deploy a new function → name it
// "order-email" → paste this file → turn OFF "Verify JWT" (the database calls it with
// a secret header instead). Uses the BREVO_API_KEY secret your partner emails use.

const WEBHOOK_SECRET = 'a3beb467ebd291059374783d16bc734246f9819938fa0785efc31e7c149d2928';
const SENDER = { name: 'Hemera', email: 'hemerasupport@gmail.com' };

type Line = { name?: string; qty?: number; price?: number; store_name?: string };

const naira = (kobo: number) => '₦' + Math.round(kobo / 100).toLocaleString('en-NG');
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) return new Response('Forbidden', { status: 403 });

  const apiKey = Deno.env.get('BREVO_API_KEY');
  if (!apiKey) return new Response('BREVO_API_KEY is not set', { status: 500 });

  const p = await req.json().catch(() => null);
  if (!p?.email || !p?.ref) return new Response('Missing email or ref', { status: 400 });

  const isFood = p.service === 'echop';
  const lines: Line[] = Array.isArray(p.lines) ? p.lines : [];
  const rows = lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 0">${esc(l.qty ?? 1)} × ${esc(l.name ?? 'Item')}${
          l.store_name ? `<br><span style="color:#888;font-size:12px">${esc(l.store_name)}</span>` : ''
        }</td><td style="padding:6px 0;text-align:right">${l.price ? '₦' + Number(l.price * (l.qty ?? 1)).toLocaleString('en-NG') : ''}</td></tr>`,
    )
    .join('');

  const subject = isFood ? `Order #${p.ref} confirmed` : `Pickup #${p.ref} confirmed`;
  const intro = isFood
    ? `We've received your payment and sent your order to the kitchens.`
    : `We've received your payment. A laundry partner near you will take your pickup shortly.`;

  const html = `<!doctype html><html><body style="margin:0;background:#f6f4ee;font-family:Arial,Helvetica,sans-serif;color:#0B1020">
  <div style="max-width:520px;margin:0 auto;padding:24px">
    <div style="font-family:Georgia,serif;font-size:28px;font-weight:700">Hem<span style="color:#E23A2E;font-style:italic">era</span></div>
    <div style="background:#fff;border-radius:14px;padding:22px;margin-top:16px">
      <h1 style="font-size:20px;margin:0 0 8px">${esc(subject)}</h1>
      <p style="margin:0 0 16px;color:#444">Hi ${esc(p.name || 'there')}, ${esc(intro)}</p>
      ${rows ? `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>` : ''}
      <p style="margin:16px 0 0;font-size:15px"><strong>Total paid: ${naira(Number(p.total_kobo) || 0)}</strong></p>
      ${p.address ? `<p style="margin:8px 0 0;color:#555;font-size:13px">Delivery: ${esc(p.address)}</p>` : ''}
      ${p.slot ? `<p style="margin:4px 0 0;color:#555;font-size:13px">Time: ${esc(p.slot)}</p>` : ''}
      <p style="margin:16px 0 0;color:#555;font-size:13px">You can follow every step in the Hemera app.</p>
    </div>
    <p style="color:#888;font-size:12px;margin-top:16px">Questions? Reply to this email or write to hemerasupport@gmail.com.</p>
  </div></body></html>`;

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: SENDER, to: [{ email: p.email, name: p.name || undefined }], subject, htmlContent: html }),
  });
  const text = await res.text();
  return new Response(text, { status: res.ok ? 200 : 502, headers: { 'Content-Type': 'application/json' } });
});
