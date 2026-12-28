-- Por dónde va cada aviso: email y notificación (como hasta ahora), solo email o solo
-- notificación. «Solo notificación» solo llega a quien la tiene activada en algún móvil.
alter table public.notices
  add column channels text not null default 'both' check (channels in ('both', 'email', 'push'));

-- Destinatarios de un aviso: quien tenga activado ese tipo, dentro de la persona o el grupo
-- elegidos y, si va solo como notificación, con algún móvil apuntado.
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
    and (n.channels <> 'push' or exists (
      select 1 from public.push_subscriptions s where s.user_id = p.user_id))
  on conflict do nothing;
  get diagnostics total = row_count;
  return total;
end;
$$;

-- Para el panel antes de enviar: a cuántos llegaría un aviso de ese tipo (people) y
-- cuántos de ellos tienen la notificación activada en algún móvil (with_push).
create or replace function public.notice_reach(notice_kind text, target_type text default 'all', target_id uuid default null)
returns table (people int, with_push int)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.has_role(array['admin']) then
    raise exception 'Solo un administrador puede ver esto.';
  end if;
  return query
    with r as (
      select p.user_id from public.notice_preferences p
      where ((notice_kind = 'club' and p.club) or (notice_kind = 'offer' and p.offers))
        and case target_type
          when 'all' then true
          when 'user' then p.user_id = target_id
          when 'group' then exists (
            select 1 from public.notice_group_members m
            where m.group_id = target_id and m.user_id = p.user_id)
          else false
        end
    )
    select count(*)::int,
      (count(*) filter (where exists (
        select 1 from public.push_subscriptions s where s.user_id = r.user_id)))::int
    from r;
end;
$$;

revoke execute on function public.notice_reach(text, text, uuid) from public, anon;
grant execute on function public.notice_reach(text, text, uuid) to authenticated;
