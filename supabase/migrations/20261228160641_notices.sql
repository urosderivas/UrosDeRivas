-- Avisos a las familias por email y notificación en el móvil (push), desde la pestaña
-- «Avisos» del panel (solo admin).
--
-- Dos tipos, cada uno con su consentimiento (la publicidad necesita uno aparte, LSSI art. 21):
--   'club'  avisos del club (horarios, regalos de Navidad, recogidas…)
--   'offer' ofertas de patrocinadores
-- Cada familia los activa en «Mi cuenta» y se da de baja ahí o con el enlace de cada email.
-- El envío lo hace la función send-notice (con la clave de servicio): estas tablas solo
-- dejan leer al admin, salvo lo propio de cada usuario.

-- Qué avisos quiere recibir cada usuario. Sin fila = ninguno.
create table public.notice_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  club boolean not null default false,
  offers boolean not null default false,
  -- Para el enlace «Darme de baja» de los emails, que funciona sin iniciar sesión
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at timestamptz not null default now()
);

alter table public.notice_preferences enable row level security;
revoke all on public.notice_preferences from anon, authenticated;
grant select (user_id, club, offers, updated_at), insert (user_id, club, offers) on public.notice_preferences to authenticated;
grant update (club, offers) on public.notice_preferences to authenticated;

create policy "Own notice preferences or admin" on public.notice_preferences
  for select to authenticated using (user_id = (select auth.uid()) or public.has_role(array['admin']));
create policy "Users create their own notice preferences" on public.notice_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users edit their own notice preferences" on public.notice_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.touch_notice_preferences()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger notice_preferences_touch
  before update on public.notice_preferences
  for each row execute function public.touch_notice_preferences();

revoke execute on function public.touch_notice_preferences() from public, anon, authenticated;

-- Baja desde el enlace del email, sin sesión: solo apaga el tipo indicado de esa persona.
create or replace function public.notice_unsubscribe(token uuid, kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_rows int;
begin
  if kind = 'club' then
    update public.notice_preferences set club = false where unsubscribe_token = token;
  elsif kind = 'offer' then
    update public.notice_preferences set offers = false where unsubscribe_token = token;
  else
    return false;
  end if;
  get diagnostics found_rows = row_count;
  return found_rows > 0;
end;
$$;

revoke execute on function public.notice_unsubscribe(uuid, text) from public;
grant execute on function public.notice_unsubscribe(uuid, text) to anon, authenticated;

-- Móviles y navegadores donde cada usuario ha activado las notificaciones.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth text not null check (char_length(auth) between 1 and 100),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select (id, endpoint, created_at) on public.push_subscriptions to authenticated;

create policy "Own push subscriptions" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- Guardar o quitar el dispositivo actual. Si otro usuario inicia sesión en el mismo
-- navegador, el dispositivo pasa a ser suyo (el navegador da la misma dirección).
create or replace function public.save_push_subscription(sub_endpoint text, sub_p256dh text, sub_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Inicia sesión para activar los avisos.';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ((select auth.uid()), sub_endpoint, sub_p256dh, sub_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end;
$$;

create or replace function public.delete_push_subscription(sub_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions
  where endpoint = sub_endpoint and user_id = (select auth.uid());
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- Claves VAPID con las que el servidor firma las notificaciones. Las crea la función
-- send-notice la primera vez que hacen falta y solo ella las lee (clave de servicio):
-- la privada no sale nunca del servidor. Si se borran, se crean otras y cada móvil
-- tiene que volver a activar las notificaciones.
create table public.push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

-- Plantillas de avisos para reutilizar.
create table public.notice_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  kind text not null default 'club' check (kind in ('club', 'offer')),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 4000),
  image_url text check (image_url is null or image_url ~ '^https://'),
  link_url text check (link_url is null or link_url ~ '^(https://|/)'),
  link_label text check (link_label is null or char_length(link_label) <= 60),
  updated_at timestamptz not null default now()
);

alter table public.notice_templates enable row level security;
revoke all on public.notice_templates from anon, authenticated;
grant select, insert, update, delete on public.notice_templates to authenticated;

create policy "Admins manage notice templates" on public.notice_templates
  for all to authenticated
  using (public.has_role(array['admin']))
  with check (public.has_role(array['admin']));

-- Avisos enviados y a quién (los crea y rellena la función send-notice).
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('club', 'offer')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 4000),
  image_url text,
  link_url text,
  link_label text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.notice_deliveries (
  notice_id uuid not null references public.notices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text,
  first_name text not null default '',
  unsubscribe_token uuid not null,
  -- pending: falta mandarlo; sent / failed: email enviado o no; none: sin email
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed', 'none')),
  push_sent int not null default 0,
  push_failed int not null default 0,
  done boolean not null default false,
  -- Cuándo lo cogió un envío: así dos envíos a la vez no mandan dos veces lo mismo
  claimed_at timestamptz,
  primary key (notice_id, user_id)
);

create index notice_deliveries_pending_idx on public.notice_deliveries (notice_id) where not done;

alter table public.notices enable row level security;
alter table public.notice_deliveries enable row level security;
revoke all on public.notices, public.notice_deliveries from anon, authenticated;
grant select on public.notices to authenticated;
grant select (notice_id, email_status, push_sent, push_failed, done) on public.notice_deliveries to authenticated;

create policy "Admins read notices" on public.notices
  for select to authenticated using (public.has_role(array['admin']));
create policy "Admins read notice deliveries" on public.notice_deliveries
  for select to authenticated using (public.has_role(array['admin']));

-- Destinatarios de un aviso: quien tenga activado ese tipo en ese momento.
-- Solo la llama la función send-notice (clave de servicio).
create or replace function public.notice_snapshot_recipients(target_notice uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  notice_kind text;
  total int;
begin
  select kind into notice_kind from public.notices where id = target_notice;
  if notice_kind is null then
    raise exception 'Aviso no encontrado';
  end if;
  insert into public.notice_deliveries (notice_id, user_id, email, first_name, unsubscribe_token)
  select target_notice, p.user_id, u.email, coalesce(pr.first_name, ''), p.unsubscribe_token
  from public.notice_preferences p
  join auth.users u on u.id = p.user_id
  left join public.user_profiles pr on pr.user_id = p.user_id
  where (notice_kind = 'club' and p.club) or (notice_kind = 'offer' and p.offers)
  on conflict do nothing;
  get diagnostics total = row_count;
  return total;
end;
$$;

-- Siguiente tanda de destinatarios por mandar. Una tanda cogida hace menos de 5 minutos
-- no la coge otro envío; si el envío se cortó, pasado ese tiempo se puede volver a coger.
create or replace function public.notice_claim_batch(target_notice uuid, batch_size int)
returns table (user_id uuid, email text, first_name text, unsubscribe_token uuid)
language sql
security definer
set search_path = ''
as $$
  update public.notice_deliveries d
  set claimed_at = now()
  where d.notice_id = target_notice
    and d.user_id in (
      select x.user_id from public.notice_deliveries x
      where x.notice_id = target_notice and not x.done
        and (x.claimed_at is null or x.claimed_at < now() - interval '5 minutes')
      order by x.user_id
      limit least(greatest(batch_size, 1), 50)
      for update skip locked
    )
  returning d.user_id, d.email, d.first_name, d.unsubscribe_token;
$$;

-- Cuántas familias y móviles recibirían cada tipo, para el panel antes de enviar.
create or replace function public.notice_audience()
returns table (kind text, people int, devices int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_role(array['admin']) then
    raise exception 'Solo un administrador puede ver esto.';
  end if;
  return query
    select k.kind,
      (select count(*)::int from public.notice_preferences p
        where (k.kind = 'club' and p.club) or (k.kind = 'offer' and p.offers)),
      (select count(*)::int from public.push_subscriptions s
        join public.notice_preferences p on p.user_id = s.user_id
        where (k.kind = 'club' and p.club) or (k.kind = 'offer' and p.offers))
    from (values ('club'), ('offer')) as k(kind);
end;
$$;

revoke execute on function public.notice_snapshot_recipients(uuid) from public, anon, authenticated;
grant execute on function public.notice_snapshot_recipients(uuid) to service_role;
revoke execute on function public.notice_claim_batch(uuid, int) from public, anon, authenticated;
grant execute on function public.notice_claim_batch(uuid, int) to service_role;
revoke execute on function public.notice_audience() from public, anon;
grant execute on function public.notice_audience() to authenticated;
