// Project briefs and agreements for the Trutech Business website.
//
// Briefs: clients fill in the "Start a project" form on Tally (shown on the
// website's /start/ page). Tally posts every finished form here (a webhook)
// and it is saved in site_briefs for the admin.
//
// Agreements: the admin prepares an agreement from a brief and sends the
// client a private link (/agreement/#<token>). The page calls this function
// to show the agreement and to sign or decline it. Clients can't read or
// write the tables themselves, and only this function records a signature.
//
//   POST from Tally (FORM_RESPONSE)                 → saves a brief
//   GET  ?a=<token>                                 → the agreement
//   POST { action: "sign", a, name, signature, agree: true }
//                                                   → signs it
//   POST { action: "decline", a, reason? }          → declines it
//
// Tally signs its webhooks when the form's webhook has a signing secret: the
// Tally-Signature header is base64(HMAC-SHA256(secret, body)). The secret is
// the one saved in the admin (Settings → Project briefs), or the
// TALLY_SIGNING_SECRET function secret. Once a secret is saved, unsigned or
// wrongly signed posts are refused. Before that, only posts for the known
// form are accepted.
//
// Deployed with verify_jwt off: Tally can't send a Supabase token, and the
// token in an agreement link is the credential.
import { createClient } from 'npm:@supabase/supabase-js@2.117.2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ORIGINS = [
  'https://ridgevalley111243.github.io',
  'https://trutechwebsite.pages.dev',
  'http://localhost:4321',
  'http://localhost:4599',
];
const allowed = (origin: string) => ORIGINS.includes(origin) || /^https:\/\/[a-z0-9-]+\.trutechwebsite\.pages\.dev$/.test(origin);

// The Tally form(s) whose briefs are accepted before a signing secret is saved.
const FORMS = (Deno.env.get('TALLY_FORM_IDS') ?? 'Ge0WMp').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_BODY = 512 * 1024;
const MAX_SIGNATURE = 400_000;

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': allowed(origin) ? origin : ORIGINS[1],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    Vary: 'Origin',
  };
}

function json(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function savedSecret(name: string): Promise<string | null> {
  const { data } = await db.rpc('site_get_payment_secret', { p_name: name });
  return (data as string) || Deno.env.get(name.toUpperCase()) || null;
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacBase64(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...sig));
}

async function sha256Hex(text: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- briefs (Tally webhook) ---------- */

type TallyOption = { id?: string; text?: string };
type TallyFile = { name?: string; url?: string; mimeType?: string; size?: number };
type TallyField = { key?: string; label?: string; type?: string; value?: unknown; options?: TallyOption[] };

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** A field's answer as text: chosen options by their wording, numbers and dates as they are. */
function answerText(f: TallyField): string {
  const v = f.value;
  if (v === null || v === undefined || v === '') return '';
  const options = new Map((f.options ?? []).map((o) => [String(o.id), String(o.text ?? '')]));
  if (Array.isArray(v)) {
    return v
      .map((x) => (typeof x === 'string' && options.has(x) ? options.get(x)! : typeof x === 'object' && x ? '' : String(x)))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof v === 'string' && options.has(v)) return options.get(v)!;
  if (typeof v === 'object') return '';
  return String(v);
}

function httpsUrl(v: unknown) {
  try {
    const u = new URL(String(v));
    return u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

/** The brief to save, from Tally's FORM_RESPONSE payload. */
export function parseTally(payload: any) {
  const data = payload?.data ?? {};
  const fields: TallyField[] = Array.isArray(data.fields) ? data.fields : [];
  const answers: { q: string; a: string }[] = [];
  const files: { name: string; url: string; size: number; type: string }[] = [];
  const hidden: Record<string, string> = {};
  const find: Record<string, string> = {};
  let deadline: string | null = null;

  for (const f of fields) {
    const label = clip(f.label, 300);
    const type = String(f.type ?? '');
    if (type === 'HIDDEN_FIELDS') {
      hidden[label.toLowerCase()] = clip(f.value, 200);
      continue;
    }
    // Tally adds one true/false field per checkbox option; the list itself is enough.
    if (type === 'CHECKBOXES' && typeof f.value === 'boolean') continue;
    if (type === 'FILE_UPLOAD') {
      for (const file of (Array.isArray(f.value) ? f.value : []) as TallyFile[]) {
        const url = httpsUrl(file?.url);
        if (url && files.length < 20) files.push({ name: clip(file.name, 200) || 'File', url, size: Number(file.size) || 0, type: clip(file.mimeType, 100) });
      }
      continue;
    }
    if (type === 'SIGNATURE' || type === 'PAYMENT') continue;
    const a = answerText(f).trim().slice(0, 4000);
    if (!a || !label) continue;
    if (answers.length < 120) answers.push({ q: label, a });

    if (type === 'INPUT_EMAIL' && !find.email) find.email = a;
    else if (type === 'INPUT_PHONE_NUMBER' && !find.phone) find.phone = a;
    else if (type === 'INPUT_DATE' && !deadline && /^\d{4}-\d{2}-\d{2}$/.test(a)) deadline = a;
    if (/what can i help|which service|what do you need help/i.test(label) && !find.service) find.service = a;
    else if (/full name|your name/i.test(label) && !find.name) find.name = a;
    else if (/business or organi[sz]ation|company name/i.test(label) && !find.business) find.business = a;
    else if (/town|city|location/i.test(label) && !find.location) find.location = a;
    else if (/budget/i.test(label) && !find.budget) find.budget = a;
  }

  const submitted = Date.parse(String(data.createdAt ?? payload?.createdAt ?? ''));
  return {
    submission_id: clip(data.submissionId ?? data.responseId, 120) || null,
    form_id: clip(data.formId, 60),
    service: clip(find.service || hidden.service, 120),
    client_name: clip(find.name, 160),
    business: clip(find.business, 160),
    phone: clip(find.phone, 40),
    email: clip(find.email, 254),
    location: clip(find.location, 160),
    budget: clip(find.budget, 120),
    deadline,
    answers,
    files,
    submitted_at: Number.isFinite(submitted) ? new Date(submitted).toISOString() : new Date().toISOString(),
  };
}

async function tallyWebhook(req: Request, raw: string, payload: any) {
  const secret = await savedSecret('tally_signing_secret');
  if (secret) {
    const given = req.headers.get('tally-signature') ?? '';
    if (!given || !sameText(given, await hmacBase64(secret, raw))) return json(req, 401, { error: 'bad_signature' });
  } else if (!FORMS.includes(String(payload?.data?.formId ?? ''))) {
    return json(req, 403, { error: 'unknown_form' });
  }
  if (payload?.eventType !== 'FORM_RESPONSE') return json(req, 200, { ok: true, ignored: true });

  const brief = parseTally(payload);
  if (!brief.submission_id) return json(req, 400, { error: 'no_submission' });
  // Tally sends again when it doesn't hear back: the same brief is saved once.
  const { error } = await db.from('site_briefs').upsert(brief, { onConflict: 'submission_id', ignoreDuplicates: true });
  if (error) throw error;
  return json(req, 200, { ok: true });
}

/* ---------- agreements ---------- */

const AGREEMENT_COLUMNS =
  'id, number, status, service, title, client_name, client_business, client_phone, client_email, client_location, scope, exclusions, total, deposit_percent, revisions, extra_revision_fee, start_date, due_date, clauses, owner_name, sent_at, viewed_at, expires_at, signed_name, signature, signed_at, signed_hash, declined_at, decline_reason, created_at';

async function findAgreement(token: unknown) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const { data, error } = await db.from('site_agreements').select(AGREEMENT_COLUMNS).eq('token', token).maybeSingle();
  if (error) throw error;
  // Drafts aren't shared yet.
  if (!data || data.status === 'draft') return null;
  return data as Record<string, any>;
}

const expired = (a: Record<string, any>) => a.status === 'sent' && a.expires_at && new Date(a.expires_at) < new Date();

/** What the client agreed to, exactly: fingerprinted when they sign. */
export function agreementContent(a: Record<string, any>) {
  const keys = [
    'number', 'title', 'service', 'client_name', 'client_business', 'client_phone', 'client_email', 'client_location',
    'scope', 'exclusions', 'total', 'deposit_percent', 'revisions', 'extra_revision_fee', 'start_date', 'due_date',
    'clauses', 'owner_name', 'sent_at',
  ];
  return JSON.stringify(keys.map((k) => [k, a[k] ?? null]));
}

async function ownerWhatsapp(): Promise<string> {
  const { data } = await db.from('site_settings').select('data').eq('id', 1).maybeSingle();
  return String(data?.data?.whatsapp ?? '').replace(/\D/g, '');
}

async function getAgreement(req: Request, token: string | null) {
  const a = await findAgreement(token);
  if (!a) return json(req, 404, { error: 'not_found' });
  if (expired(a)) return json(req, 410, { error: 'expired' });
  if (!a.viewed_at) {
    a.viewed_at = new Date().toISOString();
    await db.from('site_agreements').update({ viewed_at: a.viewed_at }).eq('id', a.id).is('viewed_at', null);
  }
  const { id: _id, ...shown } = a;
  return json(req, 200, { agreement: shown, whatsapp: await ownerWhatsapp() });
}

/** A drawn signature: a PNG image, as the page's canvas makes it. */
function pngDataUrl(v: unknown) {
  if (typeof v !== 'string' || v.length > MAX_SIGNATURE) return false;
  const m = v.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return false;
  try {
    const head = atob(m[1].slice(0, 12));
    return head.startsWith('\x89PNG');
  } catch {
    return false;
  }
}

async function signAgreement(req: Request, body: Record<string, unknown>) {
  const a = await findAgreement(body.a);
  if (!a) return json(req, 404, { error: 'not_found' });
  if (a.status !== 'sent') return json(req, 409, { error: a.status === 'signed' ? 'already_signed' : 'not_open' });
  if (expired(a)) return json(req, 410, { error: 'expired' });

  const name = String(body.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 160) return json(req, 400, { error: 'bad_name' });
  if (body.agree !== true) return json(req, 400, { error: 'not_agreed' });
  if (!pngDataUrl(body.signature)) return json(req, 400, { error: 'bad_signature' });

  const signedAt = new Date().toISOString();
  const hash = await sha256Hex(`${agreementContent(a)}|${name}|${signedAt}`);
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || null;
  const { data, error } = await db
    .from('site_agreements')
    .update({
      status: 'signed',
      signed_name: name,
      signature: body.signature,
      signed_at: signedAt,
      signed_ip: ip,
      signed_agent: (req.headers.get('user-agent') ?? '').slice(0, 300) || null,
      signed_hash: hash,
    })
    .eq('id', a.id)
    .eq('status', 'sent')
    .select('id');
  if (error) throw error;
  if (!data?.length) return json(req, 409, { error: 'not_open' });
  return json(req, 200, { ok: true, signed_at: signedAt, signed_hash: hash, whatsapp: await ownerWhatsapp() });
}

async function declineAgreement(req: Request, body: Record<string, unknown>) {
  const a = await findAgreement(body.a);
  if (!a) return json(req, 404, { error: 'not_found' });
  if (a.status !== 'sent') return json(req, 409, { error: 'not_open' });
  const reason = String(body.reason ?? '').trim().slice(0, 2000);
  const { data, error } = await db
    .from('site_agreements')
    .update({ status: 'declined', declined_at: new Date().toISOString(), decline_reason: reason || null })
    .eq('id', a.id)
    .eq('status', 'sent')
    .select('id');
  if (error) throw error;
  if (!data?.length) return json(req, 409, { error: 'not_open' });
  return json(req, 200, { ok: true, whatsapp: await ownerWhatsapp() });
}

/* ---------- server ---------- */

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  try {
    if (req.method === 'GET') return await getAgreement(req, new URL(req.url).searchParams.get('a'));
    if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' });
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json(req, 413, { error: 'too_large' });
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(req, 400, { error: 'bad_request' });
    }
    if (!body || typeof body !== 'object') return json(req, 400, { error: 'bad_request' });
    if (req.headers.has('tally-signature') || 'eventType' in body) return await tallyWebhook(req, raw, body);
    if (body.action === 'sign') return await signAgreement(req, body);
    if (body.action === 'decline') return await declineAgreement(req, body);
    return json(req, 400, { error: 'bad_request' });
  } catch (e) {
    console.error(e);
    return json(req, 500, { error: 'server_error' });
  }
}

Deno.serve(handle);
