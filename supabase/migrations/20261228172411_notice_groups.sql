-- A quién va un aviso: a todos (como hasta ahora), a una persona o a un grupo que crea
-- el admin (p. ej. «Infantil A»). Siempre solo a quien haya aceptado ese tipo de avisos:
-- si alguien de un grupo quita su consentimiento, se le salta.

create table public.notice_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.notice_group_members (
  group_id uuid not null references public.notice_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index notice_group_members_user_id_idx on public.notice_group_members (user_id);

alter table public.notice_groups enable row level security;
alter table public.notice_group_members enable row level security;
revoke all on public.notice_groups, public.notice_group_members from anon, authenticated;
grant select, insert (name), update (name), delete on public.notice_groups to authenticated;
grant select, insert (group_id, user_id), delete on public.notice_group_members to authenticated;

create policy "Admins manage notice groups" on public.notice_groups
  for all to authenticated
  using (public.has_role(array['admin']))
  with check (public.has_role(array['admin']));
create policy "Admins manage notice group members" on public.notice_group_members
  for all to authenticated
  using (public.has_role(array['admin']))
  with check (public.has_role(array['admin']));

-- A quién se mandó cada aviso. Los avisos de antes fueron a todos.
alter table public.notices
  add column audience text not null default 'all' check (audience in ('all', 'user', 'group')),
  add column target_user uuid references auth.users(id) on delete set null,
  add column target_group uuid references public.notice_groups(id) on delete set null,
  add column target_label text check (target_label is null or char_length(target_label) <= 200);

-- Destinatarios de un aviso: quien tenga activado ese tipo en ese momento y, si el aviso
-- es para una persona o un grupo, solo esa persona o los de ese grupo.
create or replace function public.notice_snapshot_recipients(target_notice uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.notices%rowtype;
  total int;
begin
  select * into n from public.notices where id = target_notice;
  if n.id is null then
    raise exception 'Aviso no encontrado';
  end if;
  insert into public.notice_deliveries (notice_id, user_id, email, first_name, unsubscribe_token)
  select target_notice, p.user_id, u.email, coalesce(pr.first_name, ''), p.unsubscribe_token
  from public.notice_preferences p
  join auth.users u on u.id = p.user_id
  left join public.user_profiles pr on pr.user_id = p.user_id
  where ((n.kind = 'club' and p.club) or (n.kind = 'offer' and p.offers))
    and case n.audience
      when 'all' then true
      when 'user' then p.user_id = n.target_user
      when 'group' then exists (
        select 1 from public.notice_group_members m
        where m.group_id = n.target_group and m.user_id = p.user_id)
      else false
    end
  on conflict do nothing;
  get diagnostics total = row_count;
  return total;
end;
$$;

-- Personas para elegir en el panel: con search, quienes han aceptado algún tipo de aviso
-- y cuyo nombre o email lo contiene (máx. 20); con in_group, los de ese grupo.
create or replace function public.notice_people(search text default null, in_group uuid default null)
returns table (user_id uuid, email text, full_name text, club boolean, offers boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  q text := lower(nullif(btrim(coalesce(search, '')), ''));
begin
  if not public.has_role(array['admin']) then
    raise exception 'Solo un administrador puede ver esto.';
  end if;
  if in_group is not null then
    return query
      select m.user_id, u.email::text,
        btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')),
        coalesce(p.club, false), coalesce(p.offers, false)
      from public.notice_group_members m
      join auth.users u on u.id = m.user_id
      left join public.user_profiles pr on pr.user_id = m.user_id
      left join public.notice_preferences p on p.user_id = m.user_id
      where m.group_id = in_group
      order by 3, 2;
  else
    return query
      select p.user_id, u.email::text,
        btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')),
        p.club, p.offers
      from public.notice_preferences p
      join auth.users u on u.id = p.user_id
      left join public.user_profiles pr on pr.user_id = p.user_id
      where (p.club or p.offers)
        and (q is null
          or strpos(lower(u.email::text), q) > 0
          or strpos(lower(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), q) > 0)
      order by 3, 2
      limit 20;
  end if;
end;
$$;

revoke execute on function public.notice_people(text, uuid) from public, anon;
grant execute on function public.notice_people(text, uuid) to authenticated;
