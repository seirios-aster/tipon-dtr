-- One Tipon organization. No access is implied by a valid Auth token alone.
create schema if not exists tipon_private;
revoke all on schema tipon_private from public, anon, authenticated;
grant usage on schema tipon_private to authenticated;

create table public.tipon_staff (
  email text primary key check (email = lower(btrim(email)) and length(email) between 3 and 254 and position('@' in email)>1),
  is_admin boolean not null default false,
  user_id uuid unique not null references auth.users(id) on delete cascade
);
create table public.tipon_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and length(name) between 1 and 60)
);
create unique index tipon_clients_name on public.tipon_clients(lower(name));
create table public.tipon_assignments (
  client_id uuid not null references public.tipon_clients,
  email text not null references public.tipon_staff on delete cascade,
  primary key (client_id,email)
);
create index tipon_assignments_email on public.tipon_assignments(email);
create table public.tipon_cutoffs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.tipon_clients,
  starts date not null,
  ends date not null check (ends >= starts and ends - starts <= 10048),
  revision integer not null check (revision > 0),
  attendance jsonb not null check (
    jsonb_typeof(attendance)='object' and attendance ?& array['employees','schedules','punches','settings']
    and jsonb_typeof(attendance->'employees')='array' and jsonb_array_length(attendance->'employees') between 1 and 10049
    and jsonb_typeof(attendance->'schedules')='array' and jsonb_array_length(attendance->'schedules') between 1 and 10049
    and jsonb_typeof(attendance->'punches')='array' and jsonb_array_length(attendance->'punches') <= 10000
    and jsonb_typeof(attendance->'settings')='object' and octet_length(attendance::text) <= 12000000),
  decisions jsonb not null default '[]' check (jsonb_typeof(decisions)='array' and jsonb_array_length(decisions)<=10049),
  updated_at timestamptz not null default now(),
  unique(client_id,starts,ends)
);
-- No compensation fields on the shared attendance record.
create table public.tipon_pay (
  cutoff_id uuid primary key references public.tipon_cutoffs,
  details jsonb not null check (jsonb_typeof(details)='object' and octet_length(details::text)<=2000000)
);
create table public.tipon_history (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  actor uuid, resource text not null, action text not null,
  previous jsonb, current_record jsonb
);
create index tipon_history_recent on public.tipon_history(happened_at desc);

-- Limit identity resolution to the caller's verified, current Auth account.
create function tipon_private.identity_email() returns text language sql stable
security definer set search_path = '' as $$
  select s.email from auth.users u
    join public.tipon_staff s on s.user_id=u.id and s.email=lower(u.email)
    join auth.sessions a on a.user_id=u.id and a.id = ((select auth.jwt())->>'session_id')::uuid
    where u.id = (select auth.uid())
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
$$;
create function tipon_private.is_admin() returns boolean language sql stable
security definer set search_path = '' as $$
  select exists(select from public.tipon_staff
    where email=(select tipon_private.identity_email()) and is_admin)
$$;
create function tipon_private.assigned() returns setof uuid language sql stable
security invoker set search_path = '' as $$
  select client_id from public.tipon_assignments where email=(select tipon_private.identity_email())
$$;

alter table public.tipon_staff enable row level security;
alter table public.tipon_clients enable row level security;
alter table public.tipon_assignments enable row level security;
alter table public.tipon_cutoffs enable row level security;
alter table public.tipon_pay enable row level security;
alter table public.tipon_history enable row level security;
revoke all on public.tipon_staff,public.tipon_clients,public.tipon_assignments,
 public.tipon_cutoffs,public.tipon_pay,public.tipon_history from public,anon,authenticated;
grant select on public.tipon_staff,public.tipon_clients,public.tipon_assignments,
 public.tipon_cutoffs,public.tipon_pay,public.tipon_history to authenticated;
grant insert(email), delete on public.tipon_staff to authenticated;
grant insert(name) on public.tipon_clients to authenticated;
grant insert,delete on public.tipon_assignments to authenticated;
grant insert,update on public.tipon_cutoffs,public.tipon_pay to authenticated;

create policy staff_visible on public.tipon_staff for select to authenticated
  using ((select tipon_private.is_admin()) or email=(select tipon_private.identity_email()));
create policy enroll_timekeeper on public.tipon_staff for insert to authenticated
  with check ((select tipon_private.is_admin()) and not is_admin);
create policy revoke_timekeeper on public.tipon_staff for delete to authenticated
  using ((select tipon_private.is_admin()) and not is_admin);
create policy assignments_visible on public.tipon_assignments for select to authenticated
  using ((select tipon_private.is_admin()) or email=(select tipon_private.identity_email()));
create policy assign_staff on public.tipon_assignments for insert to authenticated
  with check ((select tipon_private.is_admin()));
create policy remove_assignment on public.tipon_assignments for delete to authenticated
  using ((select tipon_private.is_admin()));
create policy clients_visible on public.tipon_clients for select to authenticated
  using ((select tipon_private.is_admin()) or id in (select tipon_private.assigned()));
create policy add_client on public.tipon_clients for insert to authenticated
  with check ((select tipon_private.is_admin()));
create policy cutoffs_visible on public.tipon_cutoffs for select to authenticated
  using ((select tipon_private.is_admin()) or client_id in (select tipon_private.assigned()));
create policy add_cutoff on public.tipon_cutoffs for insert to authenticated
  with check ((select tipon_private.is_admin()) or
    (client_id in (select tipon_private.assigned()) and decisions='[]'));
create policy edit_cutoff on public.tipon_cutoffs for update to authenticated
  using ((select tipon_private.is_admin()) or
    (client_id in (select tipon_private.assigned()) and decisions='[]'))
  with check ((select tipon_private.is_admin()) or
    (client_id in (select tipon_private.assigned()) and decisions='[]'));
create policy manage_pay on public.tipon_pay for all to authenticated
  using ((select tipon_private.is_admin())) with check ((select tipon_private.is_admin()));
create policy review_history on public.tipon_history for select to authenticated
  using ((select tipon_private.is_admin()));

-- Bind a staff grant to the original user ID. Reusing an address never transfers access.
create function tipon_private.bind_staff() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not tipon_private.is_admin() then
    raise exception 'Staff administration requires admin access' using errcode='42501';
  end if;
  select id into new.user_id from auth.users where lower(email)=new.email
    and email_confirmed_at is not null and deleted_at is null;
  if new.user_id is null then raise exception 'Verified staff account required' using errcode='PT422'; end if;
  return new;
end $$;
create trigger bind_staff before insert on public.tipon_staff
  for each row execute function tipon_private.bind_staff();

create function tipon_private.check_revision() returns trigger language plpgsql
security invoker set search_path = '' as $$
begin
  if tg_op='INSERT' then
    if new.revision<>1 then raise exception 'Invalid first revision'; end if;
  elsif (new.id,new.client_id,new.starts,new.ends) is distinct from
        (old.id,old.client_id,old.starts,old.ends) or new.revision<>old.revision+1 then
    raise exception 'Invalid cutoff revision';
  end if;
  new.updated_at=now();
  return new;
end $$;
create trigger check_revision before insert or update on public.tipon_cutoffs
  for each row execute function tipon_private.check_revision();

-- Audit snapshots are append-only to application roles. A null actor is a database operator.
create function tipon_private.record_change() returns trigger language plpgsql
security definer set search_path = '' as $$
begin
  insert into public.tipon_history(actor,resource,action,previous,current_record)
    values(auth.uid(),tg_table_name,tg_op,to_jsonb(old),to_jsonb(new));
  return null;
end $$;
do $$
declare relation text;
begin
  foreach relation in array array['tipon_staff','tipon_assignments','tipon_clients','tipon_cutoffs','tipon_pay']
  loop
    execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function tipon_private.record_change()',relation);
  end loop;
end $$;
revoke all on all functions in schema tipon_private from public,anon,authenticated;
grant execute on function tipon_private.identity_email(), tipon_private.is_admin(), tipon_private.assigned() to authenticated;

-- Save both halves in one transaction. Never merge a stale edit into another person's review.
create function public.tipon_save(p_client uuid,p_start date,p_end date,p_id uuid,p_revision integer,
  p_attendance jsonb,p_decisions jsonb,p_pay jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare saved uuid;
begin
  if p_id is null and p_revision=0 then
    insert into public.tipon_cutoffs(client_id,starts,ends,revision,attendance,decisions)
      values(p_client,p_start,p_end,1,p_attendance,p_decisions) returning id into saved;
  else
    update public.tipon_cutoffs set revision=revision+1, attendance=p_attendance,decisions=p_decisions
      where id=p_id and revision=p_revision and client_id=p_client and starts=p_start and ends=p_end
      returning id into saved;
    if saved is null then raise exception 'Reload cutoff or check access' using errcode='PT409'; end if;
  end if;
  if p_pay is not null then
    insert into public.tipon_pay(cutoff_id,details) values(saved,p_pay)
      on conflict(cutoff_id) do update set details=excluded.details;
  end if;
  return saved;
end $$;
revoke all on function public.tipon_save(uuid,date,date,uuid,integer,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.tipon_save(uuid,date,date,uuid,integer,jsonb,jsonb,jsonb) to authenticated;
insert into public.tipon_clients(name) values('Froneri');
