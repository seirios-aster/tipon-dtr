-- Keep the Auth lookup private. The caller must have a current admin session.
create function tipon_private.timekeeper_candidates(p_search text)
returns table(user_id uuid, email text)
language plpgsql stable security definer set search_path = '' as $$
declare term text := lower(btrim(p_search));
begin
  if auth.uid() is null or not tipon_private.is_admin() then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if term is null or length(term) not between 2 and 254 then return; end if;
  return query
    select u.id, lower(u.email)
    from auth.users u
    where u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and length(u.email) between 3 and 254 and position('@' in u.email)>1
      and strpos(lower(u.email), term)>0
      and not exists (
        select 1 from public.tipon_staff s
        where s.user_id=u.id or s.email=lower(u.email)
      )
    order by lower(u.email)=term desc, strpos(lower(u.email), term), lower(u.email)
    limit 10;
end $$;

create function public.tipon_search_timekeepers(p_search text)
returns table(user_id uuid, email text)
language sql stable security invoker set search_path = '' as $$
  select * from tipon_private.timekeeper_candidates(p_search)
$$;

-- Recheck eligibility on submit and pin the selection to the same Auth identity.
-- Existing staff RLS and the bind_staff trigger also apply to this insert.
create function public.tipon_add_timekeeper(p_user_id uuid, p_email text)
returns void language plpgsql security invoker set search_path = '' as $$
declare bound uuid;
begin
  insert into public.tipon_staff(email)
    select c.email from tipon_private.timekeeper_candidates(p_email) c
    where c.user_id=p_user_id and c.email=p_email
    returning user_id into bound;
  if bound is null or bound is distinct from p_user_id then
    raise exception 'Account no longer eligible' using errcode='PT409';
  end if;
end $$;

revoke all on function tipon_private.timekeeper_candidates(text),
  public.tipon_search_timekeepers(text), public.tipon_add_timekeeper(uuid,text) from public, anon;
grant execute on function tipon_private.timekeeper_candidates(text),
  public.tipon_search_timekeepers(text), public.tipon_add_timekeeper(uuid,text) to authenticated;
