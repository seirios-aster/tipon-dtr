alter table public.tipon_staff add column expires_at timestamptz;
create or replace function tipon_private.identity_email() returns text language sql stable
security definer set search_path = '' as $$
  select s.email from auth.users u
    join public.tipon_staff s on s.user_id=u.id and s.email=lower(u.email)
    join auth.sessions a on a.user_id=u.id and a.id = ((select auth.jwt())->>'session_id')::uuid
    where u.id = (select auth.uid())
    and (a.not_after is null or a.not_after>now())
    and (s.expires_at is null or s.expires_at>now())
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
$$;
