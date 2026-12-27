// Admin: project briefs (from the Tally "Start a project" form) and the
// agreements made from them. Loaded by admin.ts, which passes in its helpers.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AGREEMENT_CSS,
  agreementHtml,
  amounts,
  blankAgreement,
  clausesFor,
  DEFAULT_TERMS,
  draftFromBrief,
  money,
  SERVICES,
  serviceOf,
  TALLY_FORM_ID,
  type Agreement,
  type AgreementDraft,
  type Brief,
  type Clause,
  type Defaults,
  type Party,
} from '../lib/agreements';
import { BRIEFS_URL } from '../lib/content';
import { esc } from '../lib/render';

export type Ctx = {
  sb: SupabaseClient;
  main: () => HTMLElement;
  toast: (message: string, bad?: boolean) => void;
  friendly: (e: unknown) => string;
  route: () => void;
  site: string;
};

const attr = (v: unknown) => esc(String(v ?? ''));
const day = (iso?: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const q = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel)!;
const say = (el: HTMLElement, text: string) => Object.assign(el, { hidden: !text, textContent: text });
export const agreementLink = (site: string, token: string) => `${site}agreement/#${token}`;
export const TALLY_SUBMISSIONS = `https://tally.so/forms/${TALLY_FORM_ID}/submissions`;
export const TALLY_EDIT = `https://tally.so/forms/${TALLY_FORM_ID}/edit`;

const BRIEF_STATUS: Record<string, string> = { new: 'New', read: 'Seen', archived: 'Archived' };
const AG_STATUS: Record<string, [string, string]> = {
  draft: ['Draft', 'muted'],
  sent: ['Waiting for signature', 'warn'],
  signed: ['Signed', 'good'],
  declined: ['Declined', 'warn'],
  cancelled: ['Cancelled', 'muted'],
};
const pill = (status: string) => {
  const [label, tone] = AG_STATUS[status] ?? [status, ''];
  return `<span class="pill ${tone}">${esc(label)}</span>`;
};

/** Agreement defaults and our details, from Settings. */
async function settings(ctx: Ctx): Promise<{ terms: Defaults; party: Party; raw: Record<string, any> }> {
  const { data } = await ctx.sb.from('site_settings').select('data').eq('id', 1).maybeSingle();
  const s: Record<string, any> = data?.data ?? {};
  const a = s.agreements ?? {};
  return {
    raw: s,
    terms: {
      depositPercent: Number.isFinite(Number(a.depositPercent)) ? Number(a.depositPercent) : DEFAULT_TERMS.depositPercent,
      revisions: Number.isFinite(Number(a.revisions)) ? Number(a.revisions) : DEFAULT_TERMS.revisions,
      extraRevisionFee: a.extraRevisionFee == null || a.extraRevisionFee === '' ? null : Number(a.extraRevisionFee),
    },
    party: { brand: 'Trutech Business', owner: s.owner ?? '', location: s.location ?? 'Ghana', phone: s.phone ?? '', email: s.email ?? '', logo: `${ctx.site}brand/leaf-mark.png` },
  };
}

let cssAdded = false;
function addAgreementCss() {
  if (cssAdded) return;
  const style = document.createElement('style');
  style.textContent = AGREEMENT_CSS;
  document.head.append(style);
  cssAdded = true;
}

/** How many briefs haven't been opened yet, for the badge on the Briefs tab. */
export async function updateBriefBadge(sb: SupabaseClient) {
  const badge = document.querySelector<HTMLElement>('[data-brief-badge]');
  if (!badge) return;
  const { count, error } = await sb.from('site_briefs').select('id', { count: 'exact', head: true }).eq('status', 'new');
  badge.hidden = Boolean(error) || !count;
  badge.textContent = String(count ?? '');
}

const notReady = (e: { message?: string; code?: string } | null) =>
  Boolean(e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? '')));
const setupNote =
  '<p class="note-warn">Briefs and agreements aren’t switched on yet: the database update for them (supabase/migrations/…_briefs_agreements.sql) hasn’t been run on Supabase.</p>';

/* ---------- briefs ---------- */

export async function briefList(ctx: Ctx) {
  const { data, error } = await ctx.sb.from('site_briefs').select('id, service, client_name, business, budget, deadline, status, submitted_at').order('submitted_at', { ascending: false });
  if (error && !notReady(error)) throw error;
  const show = new URLSearchParams(location.hash.split('?')[1] ?? '').get('show');
  const rows = (data ?? []).filter((b: any) => (show === 'archived' ? b.status === 'archived' : b.status !== 'archived'));
  const archived = (data ?? []).filter((b: any) => b.status === 'archived').length;
  ctx.main().innerHTML = `
    <div class="head"><div><h1>Briefs</h1><p class="hint">Project briefs clients send from the Start a project page (${esc(ctx.site)}start/). Open one to turn it into an agreement.</p></div>
      <div class="actions"><a class="btn btn-ghost" href="${TALLY_EDIT}" target="_blank" rel="noopener">Edit the form ↗</a><a class="btn btn-primary" href="#/agreements/new">+ New agreement</a></div></div>
    ${error ? setupNote : ''}
    ${
      rows.length
        ? `<ul class="list">${rows
            .map(
              (b: any) => `<li><a class="row no-thumb" href="#/briefs/${b.id}">
                <span><strong>${esc(b.business || b.client_name || 'Unnamed client')}</strong><small>${esc([b.service, b.business ? b.client_name : '', b.budget, b.deadline ? `needed by ${day(b.deadline)}` : ''].filter(Boolean).join(' · '))} · ${day(b.submitted_at)}</small></span>
                <span class="pills"><span class="pill ${b.status === 'new' ? 'good' : 'muted'}">${BRIEF_STATUS[b.status] ?? b.status}</span></span>
              </a></li>`,
            )
            .join('')}</ul>`
        : `<p class="empty">${show === 'archived' ? 'No archived briefs.' : 'No briefs yet. They appear here as soon as a client sends the form.'}</p>`
    }
    <p class="hint">${show === 'archived' ? '<a href="#/briefs">← Back to briefs</a>' : archived ? `<a href="#/briefs?show=archived">Archived briefs (${archived})</a> · ` : ''}All answers are also kept in Tally: <a href="${TALLY_SUBMISSIONS}" target="_blank" rel="noopener">Tally submissions ↗</a></p>`;
}

export async function briefDetail(ctx: Ctx, id: string) {
  const [{ data: b, error }, { data: ags }] = await Promise.all([
    ctx.sb.from('site_briefs').select('*').eq('id', id).maybeSingle(),
    ctx.sb.from('site_agreements').select('id, number, title, status, total, created_at').eq('brief_id', id).order('created_at', { ascending: false }),
  ]);
  if (error) throw error;
  if (!b) {
    ctx.main().innerHTML = '<p class="error">This brief no longer exists.</p><p><a href="#/briefs">Back to briefs</a></p>';
    return;
  }
  if (b.status === 'new') {
    await ctx.sb.from('site_briefs').update({ status: 'read' }).eq('id', id);
    b.status = 'read';
    updateBriefBadge(ctx.sb);
  }
  const phone = String(b.phone ?? '').replace(/\D/g, '');
  const hello = `Hello ${b.client_name}, thank you for your project brief (${b.service}). `;
  const contact = [
    b.phone ? `<a href="https://wa.me/${attr(phone)}?text=${attr(encodeURIComponent(hello))}" target="_blank" rel="noopener">WhatsApp ${esc(b.phone)}</a>` : '',
    b.email ? `<a href="mailto:${attr(b.email)}">${esc(b.email)}</a>` : '',
    esc(b.location ?? ''),
  ].filter(Boolean);
  const files: { name: string; url: string; size?: number }[] = Array.isArray(b.files) ? b.files : [];
  ctx.main().innerHTML = `
    <a class="crumb" href="#/briefs">← Briefs</a>
    <div class="head"><div><h1>${esc(b.business || b.client_name)}</h1><p class="hint">${esc(b.service || 'Project brief')} · sent ${day(b.submitted_at)}</p></div>
      <span class="pill ${b.status === 'archived' ? 'muted' : ''}">${BRIEF_STATUS[b.status]}</span></div>

    <section class="card panel"><h2>Client</h2>
      <p><strong>${esc(b.client_name)}</strong>${b.business ? `, ${esc(b.business)}` : ''}</p>
      <p>${contact.join(' · ')}</p>
      <dl class="facts">
        <div><dt>Budget</dt><dd>${esc(b.budget || 'Not given')}</dd></div>
        <div><dt>Needed by</dt><dd>${esc(day(b.deadline) || 'Not given')}</dd></div>
      </dl>
    </section>

    <section class="card panel"><h2>Agreement</h2>
      ${
        (ags ?? []).length
          ? `<ul class="list">${(ags ?? [])
              .map((a: any) => `<li><a class="row no-thumb" href="#/agreements/${a.id}"><span><strong>${esc(a.number)} · ${esc(a.title)}</strong><small>${money(Number(a.total))} · ${day(a.created_at)}</small></span><span class="pills">${pill(a.status)}</span></a></li>`)
              .join('')}</ul>`
          : '<p class="hint">Make an agreement from this brief: the scope is filled in from the answers, with your standard terms (deposit, revisions). You add the price and check everything before sending.</p>'
      }
      <div class="actions"><button class="btn btn-primary" type="button" data-make>${(ags ?? []).length ? 'Make another agreement' : 'Create agreement'}</button></div>
      <p class="error" role="alert" data-make-error hidden></p>
    </section>

    <section class="card panel"><h2>Answers</h2>
      <dl class="answers">${(Array.isArray(b.answers) ? b.answers : []).map((x: any) => `<div><dt>${esc(x.q)}</dt><dd>${esc(x.a)}</dd></div>`).join('')}</dl>
    </section>

    ${
      files.length
        ? `<section class="card panel"><h2>Files from the client</h2><ul class="files">${files
            .map((f) => `<li><a href="${attr(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.name)}</a>${f.size ? ` <small class="muted">${Math.max(1, Math.round(f.size / 1024))} KB</small>` : ''}</li>`)
            .join('')}</ul><p class="hint">Download what you need: these links come from Tally and may stop working after a while. The files stay in <a href="${TALLY_SUBMISSIONS}" target="_blank" rel="noopener">Tally submissions</a>.</p></section>`
        : ''
    }

    <form class="card panel" data-notes novalidate><h2>Your notes</h2>
      <div class="field"><label for="b-notes">Only you see these</label><textarea id="b-notes" name="notes" rows="4" maxlength="4000">${attr(b.notes)}</textarea></div>
      <div class="actions"><button class="btn btn-ghost btn-sm" type="submit">Save notes</button>
        <button class="btn btn-ghost btn-sm" type="button" data-archive>${b.status === 'archived' ? 'Move back to briefs' : 'Archive'}</button>
        <button class="btn btn-danger btn-sm" type="button" data-delete>Delete</button></div>
    </form>`;

  q('[data-make]').addEventListener('click', async () => {
    const { terms } = await settings(ctx);
    const draft = draftFromBrief(
      {
        id: b.id,
        service: b.service,
        client_name: b.client_name || 'Client',
        business: b.business,
        phone: b.phone,
        email: b.email,
        location: b.location,
        budget: b.budget,
        deadline: b.deadline,
        answers: Array.isArray(b.answers) ? b.answers : [],
      } satisfies Brief,
      terms,
    );
    const { data, error: err } = await ctx.sb
      .from('site_agreements')
      .insert({ ...clip(draft), brief_id: b.id })
      .select('id')
      .single();
    if (err) return say(q('[data-make-error]'), ctx.friendly(err));
    location.hash = `#/agreements/${data.id}`;
  });
  const notes = q<HTMLFormElement>('[data-notes]');
  notes.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error: err } = await ctx.sb.from('site_briefs').update({ notes: String(new FormData(notes).get('notes') ?? '').trim() }).eq('id', id);
    ctx.toast(err ? ctx.friendly(err) : 'Notes saved.', Boolean(err));
  });
  q('[data-archive]').addEventListener('click', async () => {
    const { error: err } = await ctx.sb.from('site_briefs').update({ status: b.status === 'archived' ? 'read' : 'archived' }).eq('id', id);
    if (err) return ctx.toast(ctx.friendly(err), true);
    location.hash = '#/briefs';
  });
  q('[data-delete]').addEventListener('click', async () => {
    if (!confirm('Delete this brief? Its answers stay in Tally. Agreements made from it are kept.')) return;
    const { error: err } = await ctx.sb.from('site_briefs').delete().eq('id', id);
    if (err) return ctx.toast(ctx.friendly(err), true);
    ctx.toast('Brief deleted.');
    updateBriefBadge(ctx.sb);
    location.hash = '#/briefs';
  });
}

/** Keeps text within the database's limits. */
function clip(d: AgreementDraft) {
  return {
    ...d,
    title: d.title.slice(0, 160) || 'Project',
    client_name: d.client_name.slice(0, 160) || 'Client',
    client_business: d.client_business.slice(0, 160),
    client_phone: d.client_phone.slice(0, 40),
    client_email: d.client_email.slice(0, 254),
    client_location: d.client_location.slice(0, 160),
    service: d.service.slice(0, 120),
    scope: d.scope.slice(0, 8000),
    exclusions: d.exclusions.slice(0, 4000),
  };
}

/* ---------- agreements ---------- */

export async function agreementList(ctx: Ctx) {
  const { data, error } = await ctx.sb.from('site_agreements').select('id, number, title, client_name, client_business, status, total, created_at, signed_at').order('created_at', { ascending: false });
  if (error && !notReady(error)) throw error;
  ctx.main().innerHTML = `
    <div class="head"><div><h1>Agreements</h1><p class="hint">Agreements you send to clients to sign online. Made from a brief, or from scratch.</p></div>
      <a class="btn btn-primary" href="#/agreements/new">+ New agreement</a></div>
    ${error ? setupNote : ''}
    ${
      (data ?? []).length
        ? `<ul class="list">${(data ?? [])
            .map(
              (a: any) => `<li><a class="row no-thumb" href="#/agreements/${a.id}">
                <span><strong>${esc(a.title)}</strong><small>${esc(a.number)} · ${esc(a.client_business || a.client_name)} · ${money(Number(a.total))} · ${a.signed_at ? `signed ${day(a.signed_at)}` : day(a.created_at)}</small></span>
                <span class="pills">${pill(a.status)}</span></a></li>`,
            )
            .join('')}</ul>`
        : '<p class="empty">No agreements yet. Open a brief and choose “Create agreement”, or start a new one.</p>'
    }`;
}

type Row = Agreement & { id?: string; token?: string; number?: string; status: string; brief_id?: string | null; expires_at?: string | null; viewed_at?: string | null; decline_reason?: string | null; signed_ip?: string | null };

export async function agreementDetail(ctx: Ctx, id: string) {
  addAgreementCss();
  const { terms, party, raw } = await settings(ctx);
  let a: Row;
  if (id === 'new') {
    const service = new URLSearchParams(location.hash.split('?')[1] ?? '').get('service') ?? '';
    a = { ...blankAgreement(serviceOf(service)?.tally ?? '', terms), total: 0, start_date: null, status: 'draft' };
  } else {
    const { data, error } = await ctx.sb.from('site_agreements').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) {
      ctx.main().innerHTML = '<p class="error">This agreement no longer exists.</p><p><a href="#/agreements">Back to agreements</a></p>';
      return;
    }
    a = data as Row;
  }
  if (a.status === 'draft') return editor(ctx, a, party, raw.owner ?? '', terms);
  return viewer(ctx, a, party);
}

/** The agreement once it's sent: the link, its state and what can still be done. */
function viewer(ctx: Ctx, a: Row, party: Party) {
  const link = agreementLink(ctx.site, a.token!);
  const phone = String(a.client_phone ?? '').replace(/\D/g, '');
  const invite = `Hello ${a.client_name}, here is the agreement for “${a.title}” (${a.number}). Please read it and sign it online: ${link}`;
  const m = amounts(a);
  const state =
    a.status === 'sent'
      ? `<p class="hint">Sent ${day(a.sent_at)}${a.viewed_at ? ` · opened by the client ${day(a.viewed_at)}` : ' · not opened yet'}${a.expires_at ? ` · link works until ${day(a.expires_at)}` : ''}</p>`
      : a.status === 'signed'
        ? `<p class="hint">Signed by ${esc(a.signed_name ?? "")} on ${day(a.signed_at)}${a.signed_ip ? ` · from IP address ${esc(a.signed_ip)}` : ''}. Collect the deposit of <strong>${money(m.deposit)}</strong> (${m.pct}%) before you start.</p>`
        : a.status === 'declined'
          ? `<p class="note-warn">Declined ${day(a.declined_at)}.${a.decline_reason ? ` What should change: “${esc(a.decline_reason)}”` : ''}</p>`
          : '<p class="hint">Cancelled. The client sees that it was cancelled.</p>';
  ctx.main().innerHTML = `
    <a class="crumb" href="#/agreements">← Agreements</a>
    <div class="head"><div><h1>${esc(a.title)}</h1><p class="hint">${esc(a.number ?? "")} · ${esc(a.client_business || a.client_name)}</p></div>${pill(a.status)}</div>
    <section class="card panel"><h2>Private link</h2>
      ${state}
      ${
        a.status === 'cancelled'
          ? ''
          : `<div class="linkbox"><code data-link>${esc(link)}</code>
        <div class="actions"><button class="btn btn-primary btn-sm" type="button" data-copy-link>Copy link</button>
          ${a.status === 'sent' ? `<a class="btn btn-ghost btn-sm" href="https://wa.me/${attr(phone)}?text=${attr(encodeURIComponent(invite))}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}
          <a class="btn btn-ghost btn-sm" href="${attr(link)}" target="_blank" rel="noopener">${a.status === 'signed' ? 'Open and download PDF' : 'Open'}</a></div></div>`
      }
      <div class="actions">
        ${a.status === 'sent' || a.status === 'declined' ? '<button class="btn btn-ghost btn-sm" type="button" data-edit>Edit and send again</button>' : ''}
        ${a.status === 'signed' ? '<button class="btn btn-primary btn-sm" type="button" data-client-link>Make a client work link</button>' : ''}
        ${a.status !== 'cancelled' ? '<button class="btn btn-danger btn-sm" type="button" data-cancel>Cancel agreement</button>' : ''}
        ${a.status === 'cancelled' && !a.signed_at ? '<button class="btn btn-danger btn-sm" type="button" data-delete>Delete</button>' : ''}
      </div>
      ${a.status === 'sent' ? '<p class="hint">“Edit and send again” takes the link back while you edit: the client can’t sign until you send it again.</p>' : ''}
      ${a.status === 'signed' ? '<p class="hint">A signed agreement is kept as a record and can’t be changed. To change the terms, cancel it and make a new one.</p>' : ''}
      ${a.brief_id ? `<p class="hint"><a href="#/briefs/${a.brief_id}">Open the brief</a></p>` : ''}
    </section>
    <section class="card panel"><h2>The agreement</h2><div class="agreement ag-preview">${agreementHtml(a, party)}</div></section>`;

  const main = ctx.main();
  main.querySelector('[data-copy-link]')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      ctx.toast('Link copied.');
    } catch {
      getSelection()?.selectAllChildren(q('[data-link]'));
      ctx.toast('Select the link and copy it.');
    }
  });
  main.querySelector('[data-edit]')?.addEventListener('click', async () => {
    const { error } = await ctx.sb.from('site_agreements').update({ status: 'draft', sent_at: null }).eq('id', a.id!);
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.route();
  });
  main.querySelector('[data-cancel]')?.addEventListener('click', async () => {
    if (!confirm(a.status === 'signed' ? 'Cancel this signed agreement? It stays as a record, marked cancelled.' : 'Cancel this agreement? The client won’t be able to sign it.')) return;
    const { error } = await ctx.sb.from('site_agreements').update({ status: 'cancelled' }).eq('id', a.id!);
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.toast('Agreement cancelled.');
    ctx.route();
  });
  main.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!confirm('Delete this agreement for good?')) return;
    const { error } = await ctx.sb.from('site_agreements').delete().eq('id', a.id!);
    if (error) return ctx.toast(ctx.friendly(error), true);
    location.hash = '#/agreements';
  });
  main.querySelector('[data-client-link]')?.addEventListener('click', async () => {
    const { data, error } = await ctx.sb
      .from('site_deliveries')
      .insert({ client_name: a.client_name.slice(0, 120), client_phone: phone || null, title: a.title, message: '', kind: 'review', allow_download: false })
      .select('id')
      .single();
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.toast('Client work link made. Add the files when the first draft is ready.');
    location.hash = `#/clients/${data.id}`;
  });
}

const clauseRow = (c: Clause, i: number) => `<div class="clause" data-clause>
    <div class="clause-head"><span class="clause-no">${i + 1}</span>
      <input name="c-title" value="${attr(c.title)}" maxlength="120" aria-label="Clause title" placeholder="Clause title" />
      <button class="btn btn-ghost btn-sm" type="button" data-up aria-label="Move up">↑</button>
      <button class="btn btn-ghost btn-sm" type="button" data-down aria-label="Move down">↓</button>
      <button class="btn btn-ghost btn-sm" type="button" data-remove-clause>Remove</button></div>
    <textarea class="autosize" name="c-body" rows="3" maxlength="4000" aria-label="Clause text">${attr(c.body)}</textarea>
  </div>`;

/** The draft editor, with a live preview of what the client will see. */
function editor(ctx: Ctx, a: Row, party: Party, owner: string, terms: Defaults) {
  const isNew = !a.id;
  const today = new Date().toISOString().slice(0, 10);
  ctx.main().innerHTML = `
    <a class="crumb" href="${a.brief_id ? `#/briefs/${a.brief_id}` : '#/agreements'}">← ${a.brief_id ? 'Brief' : 'Agreements'}</a>
    <div class="head"><div><h1>${isNew ? 'New agreement' : esc(a.title)}</h1><p class="hint">${a.number ? `${esc(a.number)} · ` : ''}Draft: the client can’t see it until you send it.</p></div>${pill('draft')}</div>
    ${a.declined_at ? `<p class="note-warn">The client declined the last version${a.decline_reason ? `: “${esc(a.decline_reason)}”` : '.'}</p>` : ''}
    <form data-agreement-form novalidate>
      <section class="card panel"><h2>Project</h2>
        <div class="two">
          <div class="field"><label for="g-service">Service</label><select id="g-service" name="service"><option value="">Other</option>${SERVICES.map((s) => `<option${s.tally === a.service ? ' selected' : ''}>${esc(s.tally)}</option>`).join('')}</select></div>
          <div class="field"><label for="g-title">Title</label><textarea class="grow" rows="1" id="g-title" name="title" maxlength="160" required>${attr(a.title)}</textarea></div>
        </div>
        ${isNew ? '<p class="hint">Changing the service fills in the standard clauses for it.</p>' : ''}
      </section>

      <section class="card panel"><h2>Client</h2>
        <div class="two">
          <div class="field"><label for="g-name">Client’s full name</label><input id="g-name" name="client_name" maxlength="160" required value="${attr(a.client_name)}" /></div>
          <div class="field"><label for="g-business">Business or organisation <span class="muted">(optional)</span></label><input id="g-business" name="client_business" maxlength="160" value="${attr(a.client_business)}" /></div>
          <div class="field"><label for="g-phone">WhatsApp number</label><input id="g-phone" name="client_phone" inputmode="tel" maxlength="40" value="${attr(a.client_phone)}" placeholder="e.g. +233 20 123 4567" /></div>
          <div class="field"><label for="g-email">Email <span class="muted">(optional)</span></label><input id="g-email" name="client_email" type="email" maxlength="254" value="${attr(a.client_email)}" /></div>
          <div class="field"><label for="g-location">Town or city <span class="muted">(optional)</span></label><input id="g-location" name="client_location" maxlength="160" value="${attr(a.client_location)}" /></div>
        </div>
      </section>

      <section class="card panel"><h2>Price and dates</h2>
        <div class="two">
          <div class="field"><label for="g-total">Total fee (GHS)</label><input id="g-total" name="total" type="number" inputmode="decimal" min="0" max="10000000" step="0.01" required value="${attr(Number(a.total) || '')}" placeholder="e.g. 1500" /></div>
          <div class="field"><label for="g-deposit">Deposit before work starts (%)</label><input id="g-deposit" name="deposit_percent" type="number" inputmode="numeric" min="0" max="100" step="1" value="${attr(a.deposit_percent)}" /><p class="hint" data-split></p></div>
          <div class="field"><label for="g-revisions">Revision rounds included</label><input id="g-revisions" name="revisions" type="number" inputmode="numeric" min="0" max="20" step="1" value="${attr(a.revisions)}" /></div>
          <div class="field"><label for="g-extra">Each extra round (GHS) <span class="muted">(optional)</span></label><input id="g-extra" name="extra_revision_fee" type="number" inputmode="decimal" min="0" max="1000000" step="0.01" value="${attr(a.extra_revision_fee ?? '')}" placeholder="Leave empty to quote it each time" /></div>
          <div class="field"><label for="g-start">Planned start <span class="muted">(optional)</span></label><input id="g-start" name="start_date" type="date" value="${attr(a.start_date ?? '')}" /></div>
          <div class="field"><label for="g-due">Planned delivery <span class="muted">(optional)</span></label><input id="g-due" name="due_date" type="date" value="${attr(a.due_date ?? '')}" /></div>
        </div>
      </section>

      <section class="card panel"><h2>What will be done</h2>
        <div class="field"><label for="g-scope">Scope</label><textarea class="autosize" id="g-scope" name="scope" rows="6" maxlength="8000">${attr(a.scope)}</textarea>
          <p class="hint">Start a line with “- ” for a list. Leave an empty line between paragraphs.</p></div>
        <div class="field"><label for="g-exclusions">Not included</label><textarea class="autosize" id="g-exclusions" name="exclusions" rows="3" maxlength="4000">${attr(a.exclusions)}</textarea></div>
      </section>

      <section class="card panel"><h2>Terms</h2>
        <p class="hint">Words in curly brackets are filled in for you: {total}, {deposit}, {balance}, {depositPercent}, {balancePercent}, {revisions}, {extraRound}, {start}, {due}, {client}, {brand}.</p>
        <div data-clauses>${a.clauses.map(clauseRow).join('')}</div>
        <div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-add-clause>+ Add clause</button>
          <button class="btn btn-ghost btn-sm" type="button" data-reset-clauses>Use the standard terms for this service</button></div>
      </section>

      <section class="card panel"><h2>Sending</h2>
        <div class="two">
          <div class="field"><label for="g-owner">Your name, as it is signed</label><input id="g-owner" name="owner_name" maxlength="160" value="${attr(a.owner_name || owner)}" placeholder="Your full name" />
            <p class="hint">Sending the agreement signs it for ${esc(party.brand)} with this name.</p></div>
          <div class="field"><label for="g-expires">Link stops working on <span class="muted">(optional)</span></label><input id="g-expires" name="expires_at" type="date" min="${today}" value="${attr(a.expires_at ? a.expires_at.slice(0, 10) : '')}" /></div>
        </div>
      </section>

      <p class="error" role="alert" data-error hidden></p>
      <div class="actions sticky-actions"><button class="btn btn-primary" type="submit" data-send>Save and send</button>
        <button class="btn btn-ghost" type="button" data-save>Save draft</button>
        ${isNew ? '' : '<button class="btn btn-danger" type="button" data-delete>Delete draft</button>'}</div>
    </form>
    <section class="card panel"><h2>Preview: what the client sees</h2><div class="agreement ag-preview" data-preview></div></section>`;

  const form = q<HTMLFormElement>('[data-agreement-form]');
  const list = q('[data-clauses]');
  const number = (v: FormDataEntryValue | null) => (String(v ?? '').trim() === '' ? null : Number(v));

  const read = () => {
    const d = new FormData(form);
    const text = (k: string) => String(d.get(k) ?? '').trim();
    const line = (k: string) => text(k).replace(/\s+/g, ' ');
    const expires = text('expires_at');
    return {
      service: text('service'),
      title: line('title'),
      client_name: line('client_name'),
      client_business: line('client_business'),
      client_phone: line('client_phone'),
      client_email: line('client_email'),
      client_location: line('client_location'),
      total: Math.round((Number(d.get('total')) || 0) * 100) / 100,
      deposit_percent: Math.round(Number(d.get('deposit_percent')) || 0),
      revisions: Math.round(Number(d.get('revisions')) || 0),
      extra_revision_fee: number(d.get('extra_revision_fee')),
      start_date: text('start_date') || null,
      due_date: text('due_date') || null,
      scope: text('scope'),
      exclusions: text('exclusions'),
      clauses: [...list.querySelectorAll<HTMLElement>('[data-clause]')]
        .map((el) => ({ title: q<HTMLInputElement>('[name="c-title"]', el).value.trim(), body: q<HTMLTextAreaElement>('[name="c-body"]', el).value.trim() }))
        .filter((c) => c.title || c.body),
      owner_name: line('owner_name'),
      expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
    };
  };
  const problem = (r: ReturnType<typeof read>, sending: boolean) => {
    if (!r.title) return 'Add a title.';
    if (!r.client_name) return 'Add the client’s name.';
    if (!(r.deposit_percent >= 0 && r.deposit_percent <= 100)) return 'The deposit must be between 0 and 100%.';
    if (!(r.revisions >= 0 && r.revisions <= 20)) return 'Revision rounds: between 0 and 20.';
    if (r.extra_revision_fee != null && !(r.extra_revision_fee >= 0)) return 'The fee for an extra round can’t be negative.';
    if (r.start_date && r.due_date && r.due_date < r.start_date) return 'The delivery date is before the start date.';
    if (sending) {
      if (!(r.total > 0)) return 'Add the total fee before sending.';
      if (!r.scope) return 'Describe what will be done before sending.';
      if (!r.owner_name) return 'Add your name: it signs the agreement for Trutech Business.';
      if (r.expires_at && r.expires_at < new Date().toISOString()) return 'The link would already have stopped working: pick a later date.';
    }
    return '';
  };
  const preview = () => {
    const r = read();
    q('[data-preview]').innerHTML = agreementHtml({ ...a, ...r, sent_at: null }, party);
    const m = amounts(r);
    q('[data-split]').textContent = r.total > 0 ? `Deposit ${money(m.deposit)} · balance ${money(m.balance)} (${100 - m.pct}%)` : `The balance (${100 - m.pct}%) is due before handover.`;
  };
  const renumber = () => list.querySelectorAll('.clause-no').forEach((n, i) => (n.textContent = String(i + 1)));

  form.addEventListener('input', preview);
  q<HTMLSelectElement>('[name="service"]', form).addEventListener('change', (e) => {
    const s = serviceOf((e.target as HTMLSelectElement).value);
    if (isNew || confirm('Replace the terms with the standard ones for this service? Your changes to the terms are lost.')) {
      list.innerHTML = clausesFor(s?.key ?? null).map(clauseRow).join('');
      if (isNew) {
        const fresh = blankAgreement(s?.tally ?? '', terms);
        const ex = q<HTMLTextAreaElement>('[name="exclusions"]', form);
        if (!ex.value.trim() || confirm('Also use the standard “Not included” list for this service?')) ex.value = fresh.exclusions;
      }
      preview();
    }
  });
  list.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    const row = btn?.closest<HTMLElement>('[data-clause]');
    if (!btn || !row) return;
    if (btn.matches('[data-remove-clause]')) row.remove();
    if (btn.matches('[data-up]') && row.previousElementSibling) row.previousElementSibling.before(row);
    if (btn.matches('[data-down]') && row.nextElementSibling) row.nextElementSibling.after(row);
    renumber();
    preview();
  });
  q('[data-add-clause]').addEventListener('click', () => {
    list.insertAdjacentHTML('beforeend', clauseRow({ title: '', body: '' }, list.children.length));
    q<HTMLInputElement>('[data-clause]:last-child [name="c-title"]', list).focus();
  });
  q('[data-reset-clauses]').addEventListener('click', () => {
    if (!confirm('Replace the terms with the standard ones for this service? Your changes to the terms are lost.')) return;
    list.innerHTML = clausesFor(serviceOf(read().service)?.key ?? null).map(clauseRow).join('');
    preview();
  });

  const error = q('[data-error]');
  async function save(sending: boolean) {
    const r = read();
    const bad = problem(r, sending);
    if (bad) return say(error, bad);
    if (sending && !confirm(`Send agreement for ${money(r.total)} to ${r.client_name}? You sign it for Trutech Business as ${r.owner_name}. You can take it back to edit until the client signs.`)) return;
    say(error, '');
    const row = { ...r, ...(sending ? { status: 'sent', sent_at: new Date().toISOString() } : {}) };
    const res = a.id
      ? await ctx.sb.from('site_agreements').update(row).eq('id', a.id).eq('status', 'draft').select('id').maybeSingle()
      : await ctx.sb.from('site_agreements').insert(row).select('id').single();
    if (res.error) return say(error, ctx.friendly(res.error));
    if (!res.data) return say(error, 'This agreement changed somewhere else. Reload the page.');
    ctx.toast(sending ? 'Agreement sent. Share the link with the client.' : 'Draft saved.');
    if (!a.id) location.hash = `#/agreements/${res.data.id}`;
    else ctx.route();
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    save(true);
  });
  q('[data-save]').addEventListener('click', () => save(false));
  ctx.main().querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!confirm('Delete this draft?')) return;
    const { error: err } = await ctx.sb.from('site_agreements').delete().eq('id', a.id!);
    if (err) return say(error, ctx.friendly(err));
    location.hash = a.brief_id ? `#/briefs/${a.brief_id}` : '#/agreements';
  });
  preview();
}

/* ---------- settings ---------- */

/** Settings: the Tally webhook, its signing secret and the standard terms. */
export function briefSettings(s: Record<string, any>, tally: { set: boolean; last4?: string; updated_at?: string } | undefined) {
  const a = s.agreements ?? {};
  return `
    <section class="card panel" data-brief-settings><h2>Project briefs and agreements</h2>
      <p class="hint">Clients fill in the project brief on the Start a project page. Tally sends each brief here through a webhook.</p>
      <div class="field"><span class="label">Webhook address</span>
        <div class="linkbox"><code data-hook>${esc(BRIEFS_URL)}</code><div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-copy-brief-hook>Copy</button></div></div>
        <p class="hint">Already added to the form in Tally (<a href="${TALLY_EDIT}" target="_blank" rel="noopener">form</a> → Integrations → Webhooks).</p></div>
      <form class="paykey" data-tally-secret novalidate>
        <div class="field"><span class="label">Webhook signing secret</span>
          <p class="hint"><span class="pill ${tally?.set ? 'good' : 'muted'}">${tally?.set ? `Saved · ends in ${esc(tally.last4 ?? '')}${tally.updated_at ? ` · ${day(tally.updated_at)}` : ''}` : 'Not added yet'}</span>
          Proves a brief really comes from your Tally form. Choose “Make a secret”, copy it, then in Tally edit the webhook, paste it in <strong>Signing secret</strong> and save.</p>
          <div class="linkbox" data-new-secret hidden><code></code><div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-copy-secret>Copy</button></div></div>
        </div>
        <p class="error" role="alert" data-key-error hidden></p>
        <div class="actions"><button class="btn btn-ghost btn-sm" type="submit">${tally?.set ? 'Make a new secret' : 'Make a secret'}</button>${tally?.set ? '<button class="btn btn-ghost btn-sm" type="button" data-remove-tally>Remove</button>' : ''}</div>
        <p class="note-warn">Once a secret is saved, briefs without it are refused: add it in Tally straight away.</p>
      </form>
      <form data-terms novalidate>
        <h3>Standard terms for new agreements</h3>
        <div class="two">
          <div class="field"><label for="t-deposit">Deposit (%)</label><input id="t-deposit" name="depositPercent" type="number" min="0" max="100" step="1" value="${attr(a.depositPercent ?? DEFAULT_TERMS.depositPercent)}" /></div>
          <div class="field"><label for="t-revisions">Revision rounds included</label><input id="t-revisions" name="revisions" type="number" min="0" max="20" step="1" value="${attr(a.revisions ?? DEFAULT_TERMS.revisions)}" /></div>
          <div class="field"><label for="t-extra">Each extra round (GHS) <span class="muted">(optional)</span></label><input id="t-extra" name="extraRevisionFee" type="number" min="0" step="0.01" value="${attr(a.extraRevisionFee ?? '')}" placeholder="Quote it each time" /></div>
        </div>
        <p class="error" role="alert" data-terms-error hidden></p>
        <div class="actions"><button class="btn btn-ghost btn-sm" type="submit">Save terms</button></div>
      </form>
    </section>`;
}

export function wireBriefSettings(ctx: Ctx) {
  const box = ctx.main().querySelector<HTMLElement>('[data-brief-settings]');
  if (!box) return;
  const copy = async (text: string, el: HTMLElement, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast(`${what} copied.`);
    } catch {
      getSelection()?.selectAllChildren(el);
      ctx.toast(`Select the ${what.toLowerCase()} and copy it.`);
    }
  };
  q('[data-copy-brief-hook]', box).addEventListener('click', () => copy(BRIEFS_URL, q('[data-hook]', box), 'Webhook address'));
  const secretForm = q<HTMLFormElement>('[data-tally-secret]', box);
  secretForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const { error } = await ctx.sb.rpc('site_set_payment_secret', { p_name: 'tally_signing_secret', p_secret: secret });
    if (error) return say(q('[data-key-error]', secretForm), ctx.friendly(error));
    const shown = q('[data-new-secret]', secretForm);
    shown.hidden = false;
    q('code', shown).textContent = secret;
    q('[data-copy-secret]', shown).onclick = () => copy(secret, q('code', shown), 'Secret');
    ctx.toast('Secret saved. Now paste it in Tally.');
  });
  secretForm.querySelector('[data-remove-tally]')?.addEventListener('click', async () => {
    if (!confirm('Remove the signing secret? Also remove it from the webhook in Tally.')) return;
    const { error } = await ctx.sb.rpc('site_remove_payment_secret', { p_name: 'tally_signing_secret' });
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.toast('Signing secret removed.');
    ctx.route();
  });
  const terms = q<HTMLFormElement>('[data-terms]', box);
  terms.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(terms);
    const depositPercent = Math.round(Number(d.get('depositPercent')));
    const revisions = Math.round(Number(d.get('revisions')));
    const extra = String(d.get('extraRevisionFee') ?? '').trim();
    const problem = q('[data-terms-error]', terms);
    if (!(depositPercent >= 0 && depositPercent <= 100)) return say(problem, 'The deposit must be between 0 and 100%.');
    if (!(revisions >= 0 && revisions <= 20)) return say(problem, 'Revision rounds: between 0 and 20.');
    if (extra && !(Number(extra) >= 0)) return say(problem, 'The fee for an extra round can’t be negative.');
    const { data: latest, error: readError } = await ctx.sb.from('site_settings').select('data').eq('id', 1).single();
    if (readError) return say(problem, ctx.friendly(readError));
    const { error } = await ctx.sb
      .from('site_settings')
      .update({ data: { ...latest.data, agreements: { depositPercent, revisions, extraRevisionFee: extra ? Number(extra) : null } } })
      .eq('id', 1);
    if (error) return say(problem, ctx.friendly(error));
    say(problem, '');
    ctx.toast('Standard terms saved. They apply to new agreements.');
  });
}
