// Project briefs and agreements: the services on the "Start a project" form,
// the first draft of an agreement made from a client's brief, and the
// agreement as it is shown and printed. Used by the admin (to prepare
// agreements), the /start/ page and the /agreement/ page, so they all match.

/** The "Start a project" form on Tally (tally.so/r/<id>). */
export const TALLY_FORM_ID = 'Ge0WMp';

export type ServiceKey = 'graphic' | 'logo' | 'website' | 'webapp' | 'store' | 'it';
export type Service = {
  key: ServiceKey;
  /** For links: /start/?service=<slug> */
  slug: string;
  /** The option's wording on the Tally form: pre-selects it. */
  tally: string;
  icon: string;
};

export const SERVICES: Service[] = [
  { key: 'graphic', slug: 'graphic-design', tally: 'Graphic design', icon: 'design' },
  { key: 'logo', slug: 'logo', tally: 'Logo and brand identity', icon: 'brand' },
  { key: 'website', slug: 'website', tally: 'Website', icon: 'web' },
  { key: 'webapp', slug: 'web-app', tally: 'Web app or management system', icon: 'code' },
  { key: 'store', slug: 'online-store', tally: 'Online store and payments', icon: 'growth' },
  { key: 'it', slug: 'it-support', tally: 'IT support or training', icon: 'support' },
];

/** The service a brief or agreement is for, from the form's wording (or a slug). */
export function serviceOf(text: string | null | undefined): Service | null {
  const v = String(text ?? '').trim().toLowerCase();
  if (!v) return null;
  return (
    SERVICES.find((s) => s.tally.toLowerCase() === v || s.slug === v || s.key === v) ??
    SERVICES.find((s) => v.startsWith(s.tally.toLowerCase().split(' ')[0])) ??
    null
  );
}

/** The Tally form's address, with the service chosen in advance. */
export function tallyUrl(service: Service | null, opts: { embed?: boolean; ref?: string } = {}) {
  const params = new URLSearchParams();
  if (opts.embed) {
    params.set('alignLeft', '1');
    params.set('hideTitle', '1');
    params.set('dynamicHeight', '1');
  }
  if (service) params.set('service', service.tally);
  if (opts.ref) params.set('ref', opts.ref);
  const q = params.toString().replace(/\+/g, '%20');
  return `https://tally.so/${opts.embed ? 'embed' : 'r'}/${TALLY_FORM_ID}${q ? `?${q}` : ''}`;
}

/* ---------- briefs ---------- */

export type Answer = { q: string; a: string };
export type Brief = {
  id?: string;
  service: string;
  client_name: string;
  business: string;
  phone: string;
  email: string;
  location: string;
  budget: string;
  deadline: string | null;
  answers: Answer[];
};

export type Defaults = {
  /** Deposit before work starts, in percent (the rest is due before handover). */
  depositPercent: number;
  /** Rounds of revisions included. */
  revisions: number;
  /** Price of each extra round, in GHS, or null to quote it each time. */
  extraRevisionFee: number | null;
};
export const DEFAULT_TERMS: Defaults = { depositPercent: 70, revisions: 2, extraRevisionFee: null };

export type Clause = { title: string; body: string };
export type AgreementDraft = {
  service: string;
  title: string;
  client_name: string;
  client_business: string;
  client_phone: string;
  client_email: string;
  client_location: string;
  scope: string;
  exclusions: string;
  deposit_percent: number;
  revisions: number;
  extra_revision_fee: number | null;
  due_date: string | null;
  clauses: Clause[];
};

/** The answer to the first question whose wording matches. */
const answerTo = (answers: Answer[], re: RegExp) => answers.find((x) => re.test(x.q))?.a?.trim() ?? '';
const yes = (v: string) => /^yes/i.test(v);
const sentence = (s: string) => (s && !/[.!?]$/.test(s) ? `${s}.` : s);
const line = (label: string, value: string) => (value ? `- ${label}: ${sentence(value)}` : '');
const lines = (...items: string[]) => items.filter(Boolean).join('\n');

/** What will be done, in plain words, from the client's answers. */
function scopeFor(key: ServiceKey | null, b: Brief): { title: string; scope: string; exclusions: string } {
  const a = (re: RegExp) => answerTo(b.answers, re);
  const who = b.business || b.client_name;
  switch (key) {
    case 'graphic': {
      const items = a(/what do you need designed/i);
      const count = a(/how many designs/i);
      const printing = a(/arrange the printing/i);
      return {
        title: `Graphic design${items ? `: ${items.split(',')[0].trim().toLowerCase()}${items.includes(',') ? ' and more' : ''}` : ''} for ${who}`,
        scope: lines(
          line('Designs', `${items || 'as described in the brief'}${count ? ` (${count} design${count === '1' ? '' : 's'} or pages)` : ''}`),
          line('Used for', a(/where will the designs/i)),
          line('Sizes', a(/what sizes/i)),
          line('Style', a(/which styles/i)),
          line('Brand materials', a(/brand colours, fonts or a logo/i)),
          line('Content', a(/is your content ready/i)),
          line('Files delivered', a(/which files/i)),
          yes(printing) ? line('Printing', `${a(/how many printed copies/i) || 'the agreed number of'} copies, arranged by {brand}`) : '',
        ),
        exclusions: lines(
          yes(printing) ? '' : '- Printing.',
          '- Stock photos or fonts that have to be bought.',
          '- Writing the text from scratch, unless agreed above.',
          '- New designs or extra sizes not listed above.',
        ),
      };
    }
    case 'logo': {
      const pack = a(/which package/i);
      return {
        title: `${pack.startsWith('Full brand kit') ? 'Brand identity' : 'Logo design'} for ${a(/business name, exactly/i) || who}`,
        scope: lines(
          line('Package', pack),
          line('Business name on the logo', a(/business name, exactly/i)),
          line('Tagline', a(/tagline/i)),
          line('New or redesign', a(/new logo or a redesign/i)),
          line('Logo style', a(/logo style/i)),
          line('Brand words', a(/three words/i)),
          line('Colours to use', a(/colours you like/i)),
          line('Colours to avoid', a(/colours to avoid/i)),
          '- Logo files delivered: PNG (with a transparent background), JPG, PDF and SVG, in full colour, black and white.',
          /guide|kit/i.test(pack) ? '- A brand guide: the colours, fonts and how to use the logo.' : '',
          /kit/i.test(pack) ? '- Business card, letterhead and social media templates in the new brand.' : '',
        ),
        exclusions: lines('- Trademark searches or registration.', '- Printing.', '- Items not listed in the package above.'),
      };
    }
    case 'website': {
      const kind = a(/kind of website/i);
      const domain = a(/have a domain name/i);
      const hosting = a(/hosting and a business email/i);
      return {
        title: `${kind ? kind.replace(/ website$/i, '') + ' website' : 'Website'} for ${who}`,
        scope: lines(
          line('Type', kind),
          line('Main goal', a(/main goal/i)),
          line('Pages', a(/which pages/i)),
          line('Features', a(/which features/i)),
          line('Content', a(/content ready/i)),
          line('Domain name', yes(domain) ? a(/your domain name/i) || 'the Client’s existing domain' : /help me get/i.test(domain) ? '{brand} registers one in the Client’s name' : domain),
          line('Hosting and business email', /set them up/i.test(hosting) ? 'set up by {brand}' : hosting),
          line('After launch', a(/update the website after launch/i)),
          '- The website works well on phones and computers, with basic search engine setup.',
          '- A short guide or training session on updating it.',
        ),
        exclusions: lines(
          '- Domain name, hosting and business email fees, unless they are included in the total.',
          '- Writing content and taking photos, unless agreed above.',
          '- Paid plugins, themes or outside services.',
          '- New pages or features not listed above, and maintenance after the support period.',
        ),
      };
    }
    case 'webapp':
      return {
        title: `Management system for ${who}`,
        scope: lines(
          line('What it does', a(/what problem should the system solve/i)),
          line('Replaces', a(/how do you do this today/i)),
          line('Users', `${a(/who will use it/i)}${a(/how many people/i) ? ` (about ${a(/how many people/i)} people)` : ''}`),
          line('Parts', a(/which parts do you need/i)),
          line('Devices', a(/which devices/i)),
          line('Works without internet', a(/without internet/i)),
          line('Payments', a(/accept payments/i)),
          yes(a(/existing data/i)) ? '- Bringing in the Client’s existing data from digital files.' : '',
          yes(a(/training for your staff/i)) ? '- Training for the Client’s staff.' : '',
          '- Secure logins, with each person seeing only what their role allows.',
        ),
        exclusions: lines(
          '- Hosting, SMS and payment provider fees, unless they are included in the total.',
          '- Typing in records that only exist on paper.',
          '- New parts or features not listed above.',
        ),
      };
    case 'store':
      return {
        title: `Online store for ${who}`,
        scope: lines(
          line('Products', `${a(/what do you sell/i)}${a(/how many products/i) ? ` (${a(/how many products/i)} products to start)` : ''}`),
          line('Payments', a(/how should customers pay/i)),
          line('Orders', a(/how do customers get their orders/i)),
          line('Stock tracking', a(/stock tracking/i)),
          line('Business and payment account', a(/registered business/i)),
          '- An admin area to add products and manage orders.',
        ),
        exclusions: lines(
          '- Payment provider fees (Paystack and others take their own fee from each payment).',
          '- Domain name and hosting fees, unless they are included in the total.',
          '- Product photos and adding products beyond the number above.',
        ),
      };
    case 'it': {
      const need = a(/^what do you need\?/i);
      const training = /training/i.test(need);
      return {
        title: `${training ? 'ICT training' : need || 'IT support'} for ${who}`,
        scope: lines(
          line('Service', need),
          training ? line('Topics', a(/topics should the training cover/i)) : line('Details', a(/^tell me more/i)),
          training ? line('Level', a(/trainees' level|trainees’ level/i)) : '',
          training ? line('Length', a(/how long should the training/i)) : '',
          training ? line('Certificates', a(/certificates/i)) : '',
          line('Where', a(/where should the work happen/i)),
          line(training ? 'Number of trainees' : 'Number of devices', a(/how many devices or people/i)),
        ),
        exclusions: training
          ? lines('- Venue, computers and internet for the training, unless agreed above.', '- Extra sessions not listed above.')
          : lines(
              '- Replacement parts and software licences: quoted separately and only bought with the Client’s approval.',
              '- Recovering data from badly damaged drives, which can’t be guaranteed.',
            ),
      };
    }
    default:
      return {
        title: `Project for ${who}`,
        scope: b.answers
          .filter((x) => !/name|whatsapp|email|town|city|describes you|budget|hear about|permission|anything else/i.test(x.q))
          .map((x) => `- ${x.q.replace(/\?$/, '')}: ${sentence(x.a)}`)
          .join('\n'),
        exclusions: '- Anything not listed above.',
      };
  }
}

const SITE_WORK = new Set<ServiceKey>(['website', 'webapp', 'store']);

/** The clauses after the scope. {placeholders} are filled in when shown. */
export function clausesFor(key: ServiceKey | null): Clause[] {
  const it = key === 'it';
  const site = key !== null && SITE_WORK.has(key);
  const handover = site ? 'before the website or system goes live' : it ? 'when the work is completed' : 'before the final files are handed over';
  const clauses: Clause[] = [
    {
      title: 'Timeline',
      body: 'Work starts once the deposit is paid and {brand} has the content and information it needs. Planned start: {start}. Planned delivery: {due}.\n\nIf content, feedback or approvals arrive late, the delivery date moves back by the same time.',
    },
    {
      title: 'Fees and payment',
      body: `The total fee is {total}.\n- Deposit, before work starts: {depositPercent}% ({deposit}).\n- Balance, ${handover}: {balancePercent}% ({balance}).\n\nPayments are made by Mobile Money or bank transfer to the details {brand} gives, or through a payment link from {brand}. Costs of outside services, such as printing, domain names, hosting, paid plugins, stock images, SMS or payment provider fees, are not included unless the scope lists them.`,
    },
    it
      ? {
          title: 'Changes to the job',
          body: 'If the job turns out to be bigger than described, for example a part needs replacing, {brand} explains the extra cost and waits for the Client’s approval before going ahead.',
        }
      : {
          title: 'Revisions',
          body: 'The fee includes {revisions} rounds of revisions. A round is one list of changes sent together. More rounds, or changes to the agreed scope, are charged separately{extraRound}.',
        },
    it
      ? {
          title: 'The Client’s part',
          body: 'The Client backs up important data before handing over a device and gives {brand} the access it needs. {brand} works with care, but isn’t responsible for data lost from a device that was already failing.',
        }
      : {
          title: 'The Client’s part',
          body: 'The Client provides the content, information, access and approvals needed, on time, and replies to drafts within 5 working days. The Client confirms they have the right to use the logos, photos, text and data they provide.',
        },
  ];
  if (!it) {
    clauses.push({
      title: 'Approval and delivery',
      body: site
        ? 'Progress is shared through a private link. Approving the work through the link, WhatsApp or email confirms it is accepted. The website or system goes live once it is approved and the balance is paid.'
        : 'Drafts are shared through a private link. Approving the work through the link, WhatsApp or email confirms it is accepted. The final files are released once the balance is paid.',
    });
  }
  if (key === 'graphic') {
    clauses.push({
      title: 'Printing',
      body: 'Printed colours can look slightly different from a screen. Before anything is printed, the Client checks and approves a final proof, including spelling, names, dates and numbers. {brand} isn’t responsible for mistakes in a proof the Client approved.',
    });
  }
  const ownership =
    'When the fee is paid in full, the Client owns the final approved work made for them. {brand} keeps its drafts, unused ideas and its own tools, templates and reusable code, which the Client may use as part of this project. Fonts, stock images, plugins and other outside materials stay under their own licences.';
  clauses.push({
    title: 'Ownership',
    body:
      key === 'logo'
        ? `${ownership}\n\n{brand} doesn’t check or guarantee that the logo can be registered as a trademark.`
        : site
          ? `${ownership}\n\nThe domain name, hosting and other accounts are set up in the Client’s name where possible, and the Client owns their data.`
          : it
            ? 'Training materials stay the property of {brand}; trainees may keep their copies for their own use.'
            : ownership,
  });
  clauses.push({
    title: 'Support',
    body: site
      ? '{brand} fixes errors in the delivered work free of charge for 30 days after launch. Maintenance, hosting management and new features after that are by separate agreement.'
      : it
        ? 'If the same fault comes back within 14 days because of the work done, {brand} fixes it free of charge.'
        : '{brand} keeps the final files for 12 months and sends them again free of charge if needed.',
  });
  clauses.push(
    {
      title: 'Portfolio and confidentiality',
      body: '{brand} may show the finished work in its portfolio and on social media, unless the Client asks in writing not to. Both parties keep each other’s confidential information private. Personal data {brand} handles for the Client is used only for this work, in line with Ghana’s Data Protection Act, 2012 (Act 843).',
    },
    {
      title: 'Cancellation',
      body: 'Either party can end this agreement by telling the other in writing; WhatsApp or email counts. The deposit isn’t refundable once work has started, and work completed up to then is charged.',
    },
    {
      title: 'Liability',
      body: '{brand} works with reasonable care and skill. It isn’t responsible for problems caused by outside services, by changes made by others, or for indirect losses such as lost profits. Its total liability is limited to the amount paid under this agreement.',
    },
    {
      title: 'General',
      body: 'This agreement, with the Terms on the {brand} website, is the whole agreement for this project; where they differ, this agreement applies. Changes must be agreed in writing; WhatsApp or email counts. This agreement is governed by the laws of Ghana.\n\nBoth parties agree to sign electronically. An electronic signature on this agreement has the same effect as a handwritten one (Electronic Transactions Act, 2008, Act 772).',
    },
  );
  return clauses;
}

/** The first draft of an agreement from a client's brief. */
export function draftFromBrief(b: Brief, terms: Defaults = DEFAULT_TERMS): AgreementDraft {
  const service = serviceOf(b.service);
  const { title, scope, exclusions } = scopeFor(service?.key ?? null, b);
  return {
    service: service?.tally ?? b.service ?? '',
    title: title.slice(0, 160),
    client_name: b.client_name,
    client_business: b.business,
    client_phone: b.phone,
    client_email: b.email,
    client_location: b.location,
    scope,
    exclusions,
    deposit_percent: terms.depositPercent,
    revisions: terms.revisions,
    extra_revision_fee: terms.extraRevisionFee,
    due_date: b.deadline,
    clauses: clausesFor(service?.key ?? null),
  };
}

/** A blank agreement, for a client who didn't fill in the form. */
export function blankAgreement(serviceText: string, terms: Defaults = DEFAULT_TERMS): AgreementDraft {
  return draftFromBrief(
    { service: serviceText, client_name: '', business: '', phone: '', email: '', location: '', budget: '', deadline: null, answers: [] },
    terms,
  );
}

/* ---------- showing an agreement ---------- */

export type Agreement = AgreementDraft & {
  number?: string;
  status?: string;
  total: number | string;
  start_date: string | null;
  owner_name?: string;
  sent_at?: string | null;
  signed_name?: string | null;
  signature?: string | null;
  signed_at?: string | null;
  signed_hash?: string | null;
  declined_at?: string | null;
  decline_reason?: string | null;
};

const escHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const longDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

/** The amounts, worked out from the total and the deposit percentage. */
export function amounts(a: Pick<Agreement, 'total' | 'deposit_percent'>) {
  const total = Math.round(Number(a.total || 0) * 100) / 100;
  const pct = Math.min(100, Math.max(0, Number(a.deposit_percent ?? 0)));
  const deposit = Math.round(total * pct) / 100;
  return { total, pct, deposit, balance: Math.round((total - deposit) * 100) / 100 };
}

/** A clause's text with its {placeholders} filled in. */
export function fillAgreement(text: string, a: Agreement, brand = 'Trutech Business') {
  const m = amounts(a);
  const fee = a.extra_revision_fee == null || a.extra_revision_fee === ('' as unknown) ? null : Number(a.extra_revision_fee);
  const vars: Record<string, string> = {
    brand,
    client: a.client_business || a.client_name,
    total: money(m.total),
    deposit: money(m.deposit),
    balance: money(m.balance),
    depositPercent: String(m.pct),
    balancePercent: String(100 - m.pct),
    revisions: String(a.revisions ?? 0),
    extraRound: fee != null && Number.isFinite(fee) ? `, at ${money(fee)} per round` : '',
    start: longDate(a.start_date) || 'when the deposit is paid',
    due: longDate(a.due_date) || 'as agreed',
  };
  return text.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
}

/** Plain text with "- " lines as a list and blank lines between paragraphs, as safe HTML. */
export function textHtml(text: string) {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const rows = block.split('\n').map((r) => r.trim()).filter(Boolean);
      if (rows.length && rows.every((r) => r.startsWith('- '))) return `<ul>${rows.map((r) => `<li>${escHtml(r.slice(2))}</li>`).join('')}</ul>`;
      const out: string[] = [];
      let list: string[] = [];
      const flush = () => {
        if (list.length) out.push(`<ul>${list.map((r) => `<li>${escHtml(r)}</li>`).join('')}</ul>`);
        list = [];
      };
      for (const r of rows) {
        if (r.startsWith('- ')) list.push(r.slice(2));
        else {
          flush();
          out.push(`<p>${escHtml(r)}</p>`);
        }
      }
      flush();
      return out.join('');
    })
    .join('');
}

export type Party = { brand: string; owner: string; location: string; phone: string; email: string; logo?: string };

/** The whole agreement as HTML: parties, project, scope, clauses and signatures. */
export function agreementHtml(a: Agreement, us: Party) {
  const fill = (s: string) => fillAgreement(s, a, us.brand);
  const m = amounts(a);
  const client = [a.client_business ? `${escHtml(a.client_name)}, for ${escHtml(a.client_business)}` : escHtml(a.client_name), a.client_location, a.client_phone, a.client_email]
    .filter(Boolean)
    .map((x, i) => (i === 0 ? `<strong>${x}</strong>` : escHtml(String(x))))
    .join('<br />');
  const ours = [`<strong>${escHtml(us.brand)}</strong>`, us.owner ? `Represented by ${escHtml(us.owner)}` : '', us.location, us.phone, us.email]
    .filter(Boolean)
    .map((x, i) => (i < 2 ? x : escHtml(String(x))))
    .join('<br />');
  const sections: Clause[] = [
    { title: 'What will be done', body: a.scope || '- As described in the brief.' },
    ...(a.exclusions.trim() ? [{ title: 'Not included', body: a.exclusions }] : []),
    ...a.clauses.filter((c) => c.title.trim() || c.body.trim()),
  ];
  const signedUs = a.sent_at
    ? `<p class="sig-name">${escHtml(a.owner_name || us.owner)}</p><p class="muted">Signed electronically for ${escHtml(us.brand)}, ${escHtml(longDate(a.sent_at))}</p>`
    : '<p class="muted">Signed when the agreement is sent.</p>';
  const signedThem = a.signed_at
    ? `${a.signature ? `<img class="sig-img" src="${escHtml(a.signature)}" alt="Signature of ${escHtml(a.signed_name ?? '')}" />` : ''}<p class="sig-name">${escHtml(a.signed_name ?? '')}</p><p class="muted">Signed electronically, ${escHtml(longDate(a.signed_at))} at ${escHtml(new Date(a.signed_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</p>`
    : '<p class="muted">Not signed yet.</p>';
  return `
    <header class="ag-head">
      <div class="ag-letterhead">
        <div class="ag-brand">
          ${us.logo ? `<span class="ag-logo"><img src="${escHtml(us.logo)}" alt="" width="26" height="20" /></span>` : ''}
          <span class="ag-brand-name">${escHtml(us.brand)}</span>
        </div>
        ${a.number ? `<p class="ag-docno">Ref ${escHtml(a.number)}</p>` : ''}
      </div>
      <h1 class="ag-doctype">Service Agreement</h1>
      <p class="ag-doc-title">${escHtml(a.title)}</p>
      ${a.service ? `<p class="muted ag-doc-sub">${escHtml(a.service)}</p>` : ''}
    </header>
    <div class="ag-parties">
      <div><p class="ag-label">Between</p><p>${ours}</p></div>
      <div><p class="ag-label">And the Client</p><p>${client}</p></div>
    </div>
    <dl class="ag-summary">
      <div><dt>Total fee</dt><dd>${money(m.total)}</dd></div>
      <div><dt>Deposit (${m.pct}%)</dt><dd>${money(m.deposit)}</dd></div>
      <div><dt>Balance (${100 - m.pct}%)</dt><dd>${money(m.balance)}</dd></div>
      <div><dt>Delivery</dt><dd>${escHtml(longDate(a.due_date) || 'As agreed')}</dd></div>
    </dl>
    <ol class="ag-clauses">${sections
      .map((c) => `<li><h2>${escHtml(fill(c.title))}</h2>${textHtml(fill(c.body))}</li>`)
      .join('')}</ol>
    <div class="ag-signs">
      <div class="ag-sign"><p class="ag-label">For ${escHtml(us.brand)}</p>${signedUs}</div>
      <div class="ag-sign"><p class="ag-label">The Client</p>${signedThem}</div>
    </div>
    ${a.signed_hash ? `<p class="ag-hash muted">Document fingerprint (SHA-256): <code>${escHtml(a.signed_hash)}</code></p>` : ''}`;
}

/** Styles for agreementHtml, shared by the admin preview and the client's page. */
export const AGREEMENT_CSS = `
.agreement { line-height: 1.6; }
.agreement .muted { color: var(--text-muted); }
.agreement .ag-head { margin: 0 0 30px; }
.agreement .ag-letterhead { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-bottom: 14px; border-bottom: 2px solid var(--text); }
.agreement .ag-brand { display: inline-flex; align-items: center; gap: 12px; }
.agreement .ag-logo { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 999px; background: #161616; flex: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.agreement .ag-logo img { width: 26px; height: auto; display: block; }
.agreement .ag-brand-name { font-family: var(--font-display); font-weight: 800; font-size: 1.3rem; letter-spacing: -0.01em; color: var(--text); }
.agreement .ag-docno { margin: 0; font-size: .78rem; letter-spacing: .05em; text-transform: uppercase; font-weight: 700; color: var(--text-muted); white-space: nowrap; }
.agreement .ag-doctype { text-align: center; margin: 24px 0 6px; font-size: clamp(1.5rem, 3.2vw, 2.1rem); letter-spacing: .05em; text-transform: uppercase; font-weight: 800; line-height: 1.1; }
.agreement .ag-doc-title { text-align: center; margin: 0; font-size: 1.15rem; font-weight: 600; }
.agreement .ag-doc-sub { text-align: center; margin: 4px 0 0; }
.agreement .ag-parties { display: grid; gap: 16px; margin: 28px 0; }
@media (min-width: 640px) { .agreement .ag-parties { grid-template-columns: 1fr 1fr; } }
.agreement .ag-parties > div, .agreement .ag-sign { padding: 16px 18px; border: 1px solid var(--border); border-radius: 14px; }
.agreement .ag-label { margin: 0 0 6px; font-size: .78rem; text-transform: uppercase; letter-spacing: .06em; color: var(--text-muted); font-weight: 700; }
.agreement .ag-parties p:last-child { margin: 0; }
.agreement .ag-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin: 0 0 28px; }
.agreement .ag-summary div { padding: 14px 16px; border-radius: 14px; background: var(--surface); }
.agreement .ag-summary dt { font-size: .8rem; color: var(--text-muted); }
.agreement .ag-summary dd { margin: 2px 0 0; font-weight: 700; font-size: 1.05rem; }
.agreement .ag-clauses { padding-left: 1.4em; margin: 0; }
.agreement .ag-clauses > li { margin: 0 0 20px; padding-left: 4px; }
.agreement .ag-clauses > li::marker { font-weight: 700; color: var(--accent); }
.agreement .ag-clauses h2 { font-size: 1.05rem; margin: 0 0 6px; }
.agreement .ag-clauses p { margin: 0 0 8px; }
.agreement .ag-clauses ul { margin: 0 0 8px; padding-left: 1.2em; }
.agreement .ag-signs { display: grid; gap: 16px; margin-top: 28px; }
@media (min-width: 640px) { .agreement .ag-signs { grid-template-columns: 1fr 1fr; } }
.agreement .sig-img { display: block; max-width: 260px; max-height: 110px; margin: 4px 0; background: #fff; border-radius: 8px; }
.agreement .sig-name { margin: 0; font-weight: 700; font-size: 1.1rem; }
.agreement .ag-hash { margin-top: 18px; font-size: .78rem; word-break: break-all; }
@media print {
  .agreement { color: #000; }
  .agreement .muted, .agreement .ag-label, .agreement .ag-summary dt { color: #444; }
  .agreement .ag-clauses > li::marker { color: #000; }
  .agreement .ag-brand-name, .agreement .ag-doctype, .agreement .ag-doc-title { color: #000; }
  .agreement .ag-letterhead { border-bottom-color: #000; }
  .agreement .ag-logo { background: #161616; }
  .agreement .ag-summary div { background: #f2f2f2; }
  .agreement .ag-parties > div, .agreement .ag-sign { border-color: #bbb; }
  .agreement .ag-head, .agreement .ag-clauses > li, .agreement .ag-sign { break-inside: avoid; }
}`;
