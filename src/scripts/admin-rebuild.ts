// Admin → Settings: the Cloudflare Pages deploy hook. With one saved, Supabase
// rebuilds the site by itself a few minutes after content changes
// (supabase/migrations/20261228120000_cloudflare_rebuild.sql).
import type { Ctx } from './admin-briefs';
import { esc } from '../lib/render';

export type RebuildStatus = {
  set: boolean;
  last4?: string | null;
  requested_at?: string | null;
  waiting?: boolean;
  status?: number | null;
  error?: string | null;
  up_to_date?: boolean;
};

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Null when the database update for rebuilds hasn't been run. */
export async function rebuildStatus(ctx: Ctx): Promise<RebuildStatus | null> {
  const { data, error } = await ctx.sb.rpc('site_rebuild_status');
  return error ? null : (data as RebuildStatus);
}

function stateLine(r: RebuildStatus) {
  if (!r.set) return '<span class="pill muted">Not connected</span>';
  if (r.waiting) return `<span class="pill">Asking Cloudflare to rebuild…</span>`;
  if (r.status != null && (r.status < 200 || r.status > 299))
    return `<span class="pill bad">Last rebuild request failed</span> ${esc(r.error ?? '')}${r.requested_at ? ` · ${when(r.requested_at)}` : ''}. Check the hook in Cloudflare, then save it again.`;
  const last = r.requested_at ? `Last rebuild started ${when(r.requested_at)}.` : '';
  return r.up_to_date
    ? `<span class="pill good">Connected · up to date</span> ${last}`
    : `<span class="pill good">Connected</span> ${last} Your latest changes will be rebuilt within a few minutes.`;
}

export function rebuildSettings(r: RebuildStatus) {
  return `
    <section class="card panel" data-rebuild><h2>Automatic site updates</h2>
      <p class="hint">Contact details, socials and site text show on the site as soon as you save. With Cloudflare connected, the site is also rebuilt a few minutes after you stop editing, so search engines and link previews get the new details too. No code change needed.</p>
      <p class="hint" data-rebuild-state>${stateLine(r)}</p>
      <form class="paykey" data-rebuild-form novalidate>
        <div class="field"><label for="cf-hook">Cloudflare deploy hook${r.set ? ` <span class="muted">(saved · ends in ${esc(r.last4 ?? '')})</span>` : ''}</label>
          <input id="cf-hook" name="hook" type="url" autocomplete="off" spellcheck="false" placeholder="https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/…" />
          <p class="hint">In Cloudflare: Workers &amp; Pages → your site → Settings → Builds → Deploy hooks → Add deploy hook. Name it “Admin”, choose the <strong>main</strong> branch, save, then copy the address it shows and paste it here. It's kept on the server and never shown again.</p>
        </div>
        <p class="error" role="alert" data-rebuild-error hidden></p>
        <div class="actions">
          <button class="btn btn-ghost btn-sm" type="submit">${r.set ? 'Replace hook' : 'Connect'}</button>
          ${r.set ? '<button class="btn btn-ghost btn-sm" type="button" data-rebuild-now>Rebuild now</button><button class="btn btn-ghost btn-sm" type="button" data-rebuild-remove>Disconnect</button>' : ''}
        </div>
      </form>
    </section>`;
}

export function wireRebuild(ctx: Ctx) {
  const box = ctx.main().querySelector<HTMLElement>('[data-rebuild]');
  if (!box) return;
  const form = box.querySelector<HTMLFormElement>('[data-rebuild-form]')!;
  const err = box.querySelector<HTMLElement>('[data-rebuild-error]')!;
  const say = (text: string) => Object.assign(err, { hidden: !text, textContent: text });
  // Redraws whichever card is on the page now (it's replaced on each redraw).
  const redraw = async () => {
    const r = await rebuildStatus(ctx);
    const current = ctx.main().querySelector<HTMLElement>('[data-rebuild]');
    if (!r || !current) return;
    current.outerHTML = rebuildSettings(r);
    wireRebuild(ctx);
  };
  // Pick up Cloudflare's reply a few seconds after a request.
  const later = () => setTimeout(() => redraw().catch(() => {}), 4000);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = String(new FormData(form).get('hook') ?? '').trim();
    if (!url) return say('Paste the deploy hook address from Cloudflare.');
    const { error } = await ctx.sb.rpc('site_set_deploy_hook', { p_url: url });
    if (error) return say(ctx.friendly(error));
    ctx.toast('Cloudflare connected. Rebuilding the site now.');
    await redraw();
    later();
  });
  box.querySelector('[data-rebuild-now]')?.addEventListener('click', async () => {
    const { error } = await ctx.sb.rpc('site_rebuild_now');
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.toast('Rebuild started. The site updates in a minute or two.');
    await redraw();
    later();
  });
  box.querySelector('[data-rebuild-remove]')?.addEventListener('click', async () => {
    if (!confirm('Disconnect Cloudflare? The site will only be rebuilt when the code changes. You can also delete the hook in Cloudflare.')) return;
    const { error } = await ctx.sb.rpc('site_remove_deploy_hook');
    if (error) return ctx.toast(ctx.friendly(error), true);
    ctx.toast('Cloudflare disconnected.');
    await redraw();
  });
}
