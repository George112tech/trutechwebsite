-- Rebuild the site on Cloudflare Pages when its content changes.
--
-- Pages are static, so settings such as contact details are baked in at build
-- time (the browser also redraws them straight away; see src/scripts/contact.ts).
-- Every 2 minutes a cron job compares site_content_version() with the version
-- of the last successful rebuild. When they differ, and nothing has been edited
-- for 2 minutes (so a burst of edits makes one build), it calls the Cloudflare
-- Pages deploy hook saved in the admin. Nothing happens until a hook is saved.

create extension if not exists pg_net;

create table if not exists private.site_rebuild (
  id int primary key default 1 check (id = 1),
  built_version text,      -- content version of the last rebuild Cloudflare accepted
  pending_version text,    -- content version of the request in flight
  request_id bigint,       -- pg_net request id
  requested_at timestamptz,
  status int,              -- HTTP status of the last request; null while waiting, 0 if no reply
  error text
);
insert into private.site_rebuild (id) values (1) on conflict do nothing;

create or replace function private.site_rebuild_tick(p_force boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_hook text;
  v_row private.site_rebuild%rowtype;
  v_res record;
  v_msg text;
  v_current text;
  v_last_edit timestamptz;
begin
  select value into v_hook from private.site_secrets where key = 'cloudflare_deploy_hook';
  if v_hook is null then return; end if;
  select * into v_row from private.site_rebuild where id = 1 for update;

  -- Collect the reply to the last request.
  if v_row.request_id is not null and v_row.status is null then
    select status_code, error_msg, content into v_res from net._http_response where id = v_row.request_id;
    if found then
      begin
        v_msg := v_res.content::jsonb -> 'errors' -> 0 ->> 'message'; -- Cloudflare's own explanation
      exception when others then
        v_msg := null;
      end;
      update private.site_rebuild set
        status = coalesce(v_res.status_code, 0),
        error = case when v_res.status_code between 200 and 299 then null
                     else left(coalesce(v_msg, v_res.error_msg, 'Cloudflare answered ' || v_res.status_code), 300) end,
        built_version = case when v_res.status_code between 200 and 299 then pending_version else built_version end
      where id = 1 returning * into v_row;
    elsif v_row.requested_at < now() - interval '10 minutes' then
      update private.site_rebuild set status = 0, error = 'No reply from Cloudflare' where id = 1 returning * into v_row;
    else
      return; -- still waiting
    end if;
  end if;

  v_current := public.site_content_version();
  if v_current is not distinct from v_row.built_version and not p_force then return; end if;

  if not p_force then
    -- After a failed request, try again an hour later (or when "Rebuild now" is pressed).
    if v_row.status is not null and v_row.status not between 200 and 299 and v_row.requested_at > now() - interval '1 hour' then
      return;
    end if;
    -- Wait until editing has stopped for 2 minutes.
    select greatest(
      (select max(updated_at) from public.site_projects),
      (select updated_at from public.site_settings where id = 1)
    ) into v_last_edit;
    if v_last_edit > now() - interval '2 minutes' then return; end if;
  end if;

  update private.site_rebuild set
    request_id = net.http_post(url := v_hook, body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb),
    pending_version = v_current,
    requested_at = now(),
    status = null,
    error = null
  where id = 1;
end;
$$;
revoke all on function private.site_rebuild_tick(boolean) from public, anon, authenticated;

-- Admin: save, remove and check the deploy hook, and start a rebuild.
create or replace function public.site_set_deploy_hook(p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text := trim(coalesce(p_url, ''));
begin
  if not private.is_site_admin() then raise exception 'Admin access only'; end if;
  if v_url !~ '^https://api\.cloudflare\.com/client/v4/pages/webhooks/deploy_hooks/[A-Za-z0-9-]{8,100}$' then
    raise exception 'That isn’t a Cloudflare deploy hook: it starts with https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/';
  end if;
  insert into private.site_secrets (key, value, updated_at) values ('cloudflare_deploy_hook', v_url, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  -- Rebuild once with the new hook, which also shows it works.
  update private.site_rebuild set built_version = null, request_id = null, status = null, error = null where id = 1;
  perform private.site_rebuild_tick(true);
end;
$$;

create or replace function public.site_remove_deploy_hook() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_site_admin() then raise exception 'Admin access only'; end if;
  delete from private.site_secrets where key = 'cloudflare_deploy_hook';
  update private.site_rebuild set built_version = null, pending_version = null, request_id = null, requested_at = null, status = null, error = null where id = 1;
end;
$$;

create or replace function public.site_rebuild_now() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_site_admin() then raise exception 'Admin access only'; end if;
  if not exists (select 1 from private.site_secrets where key = 'cloudflare_deploy_hook') then
    raise exception 'Add your Cloudflare deploy hook first';
  end if;
  -- Collect the reply to the last request (this may start a rebuild itself).
  perform private.site_rebuild_tick(false);
  if exists (select 1 from private.site_rebuild where id = 1 and request_id is not null and status is null) then
    return; -- a rebuild request is already on its way
  end if;
  perform private.site_rebuild_tick(true);
end;
$$;

create or replace function public.site_rebuild_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row private.site_rebuild%rowtype;
  v_hook private.site_secrets%rowtype;
begin
  if not private.is_site_admin() then raise exception 'Admin access only'; end if;
  perform private.site_rebuild_tick(false); -- picks up the latest reply
  select * into v_row from private.site_rebuild where id = 1;
  select * into v_hook from private.site_secrets where key = 'cloudflare_deploy_hook';
  return jsonb_build_object(
    'set', v_hook.key is not null,
    'last4', right(v_hook.value, 4),
    'requested_at', v_row.requested_at,
    'waiting', v_row.request_id is not null and v_row.status is null,
    'status', v_row.status,
    'error', v_row.error,
    'up_to_date', v_row.built_version is not distinct from public.site_content_version()
  );
end;
$$;

revoke all on function public.site_set_deploy_hook(text), public.site_remove_deploy_hook(), public.site_rebuild_now(), public.site_rebuild_status() from public, anon;
grant execute on function public.site_set_deploy_hook(text), public.site_remove_deploy_hook(), public.site_rebuild_now(), public.site_rebuild_status() to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'site-cloudflare-rebuild';
select cron.schedule('site-cloudflare-rebuild', '*/2 * * * *', 'select private.site_rebuild_tick()');
