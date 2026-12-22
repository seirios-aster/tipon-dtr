-- The directory is shared across periods. A processed cutoff keeps its input
-- snapshot so later edits to a shift or rate cannot rewrite a past report.
create table public.tipon_employees (
  client_id uuid not null references public.tipon_clients,
  employee_id text not null check (btrim(employee_id)<>''),
  name text not null check (btrim(name)<>''),
  position text not null default '',
  primary key (client_id,employee_id)
);
create table public.tipon_shifts (
  client_id uuid not null, employee_id text not null, work_date date not null,
  starts text not null, ends text not null, department text not null, remark text not null,
  primary key (client_id,employee_id,work_date),
  foreign key (client_id,employee_id) references public.tipon_employees,
  check ((starts='' and ends='') or (starts<>ends and
     starts ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
);
create table public.tipon_rates (
  client_id uuid not null, employee_id text not null,
  daily_rate text not null, rate_check text not null,
  primary key (client_id,employee_id),
  foreign key (client_id,employee_id) references public.tipon_employees
);
create table public.tipon_ot (
  cutoff_id uuid not null references public.tipon_cutoffs,
  employee_id text not null, work_date date not null,
  approved boolean not null, minutes integer not null check (minutes>0),
  primary key(cutoff_id,employee_id,work_date)
);

insert into public.tipon_employees
select distinct on (client_id,e->>0) client_id,e->>0,e->>1,coalesce(e->>3,'')
from public.tipon_cutoffs cross join lateral jsonb_array_elements(attendance->'employees') e
order by client_id,e->>0,updated_at desc,id;
insert into public.tipon_shifts
select distinct on (client_id,s->>0,s->>1) client_id,s->>0,(s->>1)::date,s->>2,s->>3,s->>4,s->>5
from public.tipon_cutoffs cross join lateral jsonb_array_elements(attendance->'schedules') s
order by client_id,s->>0,s->>1,updated_at desc,id;
insert into public.tipon_rates
select distinct on (c.client_id,r->>0) c.client_id,r->>0,coalesce(r->>2,''),coalesce(r->>3,'')
from public.tipon_cutoffs c join public.tipon_pay p on p.cutoff_id=c.id
cross join lateral jsonb_array_elements(p.details->'rates') r
join public.tipon_employees e on e.client_id=c.client_id and e.employee_id=r->>0 and e.name=r->>1
order by c.client_id,r->>0,c.updated_at desc,c.id;
insert into public.tipon_ot
select id,d->>0,(d->>1)::date,(d->>2)::boolean,(d->>3)::integer
from public.tipon_cutoffs cross join lateral jsonb_array_elements(decisions) d;

do $$
declare rel text;
begin
  foreach rel in array array['tipon_employees','tipon_shifts','tipon_rates','tipon_ot'] loop
    execute format('alter table public.%I enable row level security',rel);
    execute format('revoke all on public.%I from public,anon,authenticated',rel);
    execute format('grant select on public.%I to authenticated',rel);
    execute format('create trigger audit_change after insert or update or delete on public.%I
      for each row execute function tipon_private.record_change()',rel);
  end loop;
end $$;
create policy read_staff_employees on public.tipon_employees for select to authenticated
  using ((select tipon_private.is_admin()) or client_id in (select tipon_private.assigned()));
create policy read_staff_shifts on public.tipon_shifts for select to authenticated
  using ((select tipon_private.is_admin()) or client_id in (select tipon_private.assigned()));
create policy read_admin_rates on public.tipon_rates for select to authenticated
  using ((select tipon_private.is_admin()));
create policy read_assigned_ot on public.tipon_ot for select to authenticated
  using (cutoff_id in (select id from public.tipon_cutoffs));

-- Templates are reusable definitions. Applied shifts keep their actual times.
create table public.tipon_shift_templates (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.tipon_clients,
 name text not null check (name=btrim(name) and length(name) between 1 and 60),
 starts text not null check(starts ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 ends text not null check(ends ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ends<>starts)
);
create unique index tipon_template_name on public.tipon_shift_templates(client_id,lower(name));
alter table public.tipon_shift_templates enable row level security;
revoke all on public.tipon_shift_templates from public,anon,authenticated;
grant select,insert(client_id,name,starts,ends),update(name,starts,ends),delete on public.tipon_shift_templates to authenticated;
create policy read_shifts on public.tipon_shift_templates for select to authenticated
 using ((select tipon_private.is_admin()) or client_id in(select tipon_private.assigned()));
create policy manage_shifts on public.tipon_shift_templates for all to authenticated
 using ((select tipon_private.is_admin())) with check ((select tipon_private.is_admin()));
create trigger audit_change after insert or update or delete on public.tipon_shift_templates
 for each row execute function tipon_private.record_change();

-- RLS applies to each relation. Avoid the REST row limit when loading a roster.
create function public.tipon_roster(p_client uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'templates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'starts',starts,'ends',ends) order by name)
      from public.tipon_shift_templates where client_id=p_client),'[]'),
    'employees',coalesce((select jsonb_agg(jsonb_build_array(employee_id,name,position) order by employee_id)
      from public.tipon_employees where client_id=p_client),'[]'),
    'shifts',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,starts,ends,department,remark) order by work_date,employee_id)
      from public.tipon_shifts where client_id=p_client),'[]'),
    'rates',coalesce((select jsonb_agg(jsonb_build_array(employee_id,daily_rate,rate_check))
      from public.tipon_rates where client_id=p_client),'[]')
  ) from public.tipon_clients where id=p_client
$$;

-- Each pair is [previous row or null, next row]. Compare only changed rows.
-- An employee created with shifts or a workbook import commits atomically.
create function tipon_private.write_roster(p_client uuid,p_changes jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare pair jsonb; r jsonb; prev jsonb; admin boolean := tipon_private.is_admin();
begin
  if not admin and not exists(select 1 from public.tipon_assignments
      where client_id=p_client and email=tipon_private.identity_email()) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not admin and jsonb_array_length(p_changes->'rates')>0 then
    raise exception 'Admin only' using errcode='42501';
  end if;
  perform 1 from public.tipon_clients where id=p_client for update;
  if not found then raise exception 'Client unavailable' using errcode='PT409'; end if;
  if p_changes ? 'template' then
    perform 1 from public.tipon_shift_templates where client_id=p_client
      and id=(p_changes->'template'->>'id')::uuid and starts=p_changes->'template'->>'starts'
      and ends=p_changes->'template'->>'ends' and name=p_changes->'template'->>'name' for share;
    if not found then raise exception 'Shift template changed' using errcode='PT409'; end if;
    if exists(select 1 from jsonb_array_elements(p_changes->'people') p
       left join public.tipon_employees e on e.client_id=p_client and e.employee_id=p->>0
       where e.name is distinct from (p->>1)) then
      raise exception 'Employee changed' using errcode='PT409';
    end if;
  end if;
  for pair in select value from jsonb_array_elements(p_changes->'employees') loop
    prev:=pair->0; r:=pair->1;
    insert into public.tipon_employees as e values(p_client,r->>0,r->>1,r->>2)
    on conflict(client_id,employee_id) do update set name=excluded.name,position=excluded.position
      where jsonb_build_array(e.employee_id,e.name,e.position)=prev;
    if not found then raise exception 'Employee changed' using errcode='PT409'; end if;
  end loop;
  for pair in select value from jsonb_array_elements(p_changes->'shifts') loop
    prev:=pair->0; r:=pair->1;
    insert into public.tipon_shifts as s values(p_client,r->>0,(r->>1)::date,r->>2,r->>3,r->>4,r->>5)
    on conflict(client_id,employee_id,work_date) do update set starts=excluded.starts,ends=excluded.ends,
      department=excluded.department,remark=excluded.remark
      where jsonb_build_array(s.employee_id,s.work_date,s.starts,s.ends,s.department,s.remark)=prev;
    if not found then raise exception 'Shift changed' using errcode='PT409'; end if;
  end loop;
  if exists(select from public.tipon_shifts a join public.tipon_shifts b
    on (b.client_id,b.employee_id,b.work_date)=(a.client_id,a.employee_id,a.work_date+1)
    where a.client_id=p_client and a.ends<a.starts and b.starts<>'' and b.starts<a.ends)
  then raise exception 'Overlap' using errcode='PT422'; end if;
  for pair in select value from jsonb_array_elements(p_changes->'rates') loop
    prev:=pair->0; r:=pair->1;
    insert into public.tipon_rates as t values(p_client,r->>0,r->>1,r->>2)
    on conflict(client_id,employee_id) do update set daily_rate=excluded.daily_rate,rate_check=excluded.rate_check
      where jsonb_build_array(t.employee_id,t.daily_rate,t.rate_check)=prev;
    if not found then raise exception 'Rate changed' using errcode='PT409'; end if;
  end loop;
  -- A changed name may mean a reused device ID. Never silently transfer pay.
  update public.tipon_rates t set rate_check='Verify rate after name change'
    from jsonb_array_elements(p_changes->'employees') patch
    where t.client_id=p_client and t.employee_id=patch->1->>0 and t.daily_rate<>''
    and patch->0->>1 is not null and patch->0->>1<>patch->1->>1;
  return true;
end $$;
create function public.tipon_write_roster(p_client uuid,p_changes jsonb) returns boolean
language sql security invoker set search_path='' as $$
  select tipon_private.write_roster(p_client,p_changes)
$$;

-- Per-client defaults are independent of attendance snapshots.
create table public.tipon_time_rules (
 client_id uuid primary key references public.tipon_clients,
 grace integer not null check(grace between 0 and 60),
 ot_step integer not null check(ot_step in (1,15,30,60))
);
alter table public.tipon_time_rules enable row level security;
revoke all on public.tipon_time_rules from public,anon,authenticated;
grant select on public.tipon_time_rules to authenticated;
create policy assigned_rules on public.tipon_time_rules for all to authenticated
  using ((select tipon_private.is_admin()) or client_id in (select tipon_private.assigned()))
  with check ((select tipon_private.is_admin()) or client_id in (select tipon_private.assigned()));
create trigger audit_change after insert or update on public.tipon_time_rules
 for each row execute function tipon_private.record_change();

create function tipon_private.set_time(p_client uuid,p_grace integer,p_step integer,p_previous jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not tipon_private.is_admin() and not exists(select 1 from public.tipon_assignments
    where client_id=p_client and email=tipon_private.identity_email()) then
    raise exception 'Access denied' using errcode='42501';
 end if;
 insert into public.tipon_time_rules as t values(p_client,p_grace,p_step)
 on conflict(client_id) do update set grace=excluded.grace,ot_step=excluded.ot_step
   where jsonb_build_array(t.grace,t.ot_step)=p_previous;
 if not found then raise exception 'Time rules changed' using errcode='PT409'; end if;
 return true;
end $$;
create function public.tipon_set_time(p_client uuid,p_grace integer,p_step integer,p_previous jsonb)
returns boolean language sql security invoker set search_path='' as $$
 select tipon_private.set_time(p_client,p_grace,p_step,p_previous)
$$;

-- Retire the bulk write path. Existing imports and their historical pay data stay in place.
revoke execute on function public.tipon_save(uuid,date,date,uuid,integer,jsonb,jsonb,jsonb) from authenticated;
revoke insert,update on public.tipon_cutoffs,public.tipon_pay from authenticated;

create function tipon_private.reviewed(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.tipon_cutoffs c where id=p_id and
    (tipon_private.is_admin() or exists(select from public.tipon_assignments a where a.client_id=c.client_id
       and a.email=tipon_private.identity_email()))
    and (exists(select from public.tipon_ot where cutoff_id=c.id)
         or exists(select from public.tipon_pay where cutoff_id=c.id and jsonb_typeof(details->'rules')='object')))
$$;
create function public.tipon_period(p_client uuid,p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select to_jsonb(c) || jsonb_build_object(
   'reviewed',tipon_private.reviewed(c.id),
   'decisions',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,approved,minutes))
      from public.tipon_ot where cutoff_id=c.id),'[]'),
   'pay',(select details from public.tipon_pay where cutoff_id=c.id))
   from public.tipon_cutoffs c where c.id=p_id and c.client_id=p_client
$$;

-- One normalized import per period. An explicit replacement invalidates old
-- decisions. Capture the rate at processing time even on timekeeper imports.
create function tipon_private.process_punches(p_client uuid,p_start date,p_end date,p_id uuid,p_revision integer,p_attendance jsonb,p_expected_rates jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; admin boolean:=tipon_private.is_admin(); rates jsonb;
begin
 if not admin and not exists(select 1 from public.tipon_assignments where client_id=p_client
      and email=tipon_private.identity_email()) then
   raise exception 'Access denied' using errcode='42501';
 end if;
 perform 1 from public.tipon_clients where id=p_client for update;
 if not found or jsonb_array_length(p_attendance->'punches')<1 then
   raise exception 'Missing punches or client' using errcode='PT422';
 end if;
 if exists(select employee_id from public.tipon_employees where client_id=p_client
     except select e->>0 from jsonb_array_elements(p_attendance->'employees') e)
   or exists(select employee_id,work_date from public.tipon_shifts
     where client_id=p_client and work_date between p_start-2 and p_end+2 and starts<>''
     except select s->>0,(s->>1)::date from jsonb_array_elements(p_attendance->'schedules') s)
   or exists(select from jsonb_array_elements(p_attendance->'employees') e
     left join public.tipon_employees d on d.client_id=p_client and d.employee_id=e->>0
     where d.name is distinct from (e->>1) or d.position is distinct from (e->>3))
   or exists(select from jsonb_array_elements(p_attendance->'schedules') s
     left join public.tipon_shifts d on d.client_id=p_client and d.employee_id=s->>0 and d.work_date=(s->>1)::date
     where jsonb_build_array(coalesce(d.starts,''),coalesce(d.ends,''),coalesce(d.department,''),coalesce(d.remark,''))
           is distinct from (s - 0 - 0)) then
   raise exception 'Schedule or directory changed' using errcode='PT409';
 end if;
 if p_id is null and p_revision=0 then
   insert into public.tipon_cutoffs(client_id,starts,ends,revision,attendance)
     values(p_client,p_start,p_end,1,p_attendance) returning id into saved;
 else
   select id into saved from public.tipon_cutoffs where id=p_id and revision=p_revision
     and client_id=p_client and starts=p_start and ends=p_end for update;
   if saved is null then raise exception 'Revision changed' using errcode='PT409'; end if;
   if not admin and tipon_private.reviewed(saved) then
     raise exception 'Admin review exists' using errcode='42501';
   end if;
   delete from public.tipon_ot where cutoff_id=saved;
   update public.tipon_cutoffs set revision=revision+1, attendance=p_attendance,decisions='[]' where id=saved;
 end if;
 select jsonb_agg(jsonb_build_array(e->>0,e->>1,coalesce(r.daily_rate,''),coalesce(r.rate_check,'')) order by seq) into rates
 from jsonb_array_elements(p_attendance->'employees') with ordinality as entries(e,seq)
 left join public.tipon_rates r on r.client_id=p_client and r.employee_id=e->>0;
 if admin and p_expected_rates is distinct from rates then
   raise exception 'Rate changed' using errcode='PT409';
 end if;
 insert into public.tipon_pay(cutoff_id,details)
 values(saved,jsonb_build_object('rates',rates,'rules',null))
 on conflict(cutoff_id) do update set details=excluded.details;
 return saved;
end $$;
create function public.tipon_process(p_client uuid,p_start date,p_end date,p_id uuid,p_revision integer,p_attendance jsonb,p_expected_rates jsonb default null)
returns uuid language sql security invoker set search_path='' as $$
 select tipon_private.process_punches(p_client,p_start,p_end,p_id,p_revision,p_attendance,p_expected_rates)
$$;

-- Admin actions update one decision or the estimate rules, never attendance.
create function tipon_private.review(p_client uuid,p_id uuid,p_revision integer,p_change jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare rev integer; d date; emp text;
begin
 if not tipon_private.is_admin() then raise exception 'Admin only' using errcode='42501'; end if;
 update public.tipon_cutoffs set revision=revision+1 where id=p_id and client_id=p_client
  and revision=p_revision returning revision into rev;
 if rev is null then raise exception 'Revision changed' using errcode='PT409'; end if;
 if p_change ? 'rules' and jsonb_typeof(p_change->'rules') in ('null','object') then
   update public.tipon_pay set details=jsonb_set(details,'{rules}',p_change->'rules') where cutoff_id=p_id;
   if not found then raise exception 'Missing pay data' using errcode='PT422'; end if;
 elsif p_change ? 'approved' then
   d:=(p_change->>'date')::date; emp:=p_change->>'employee';
   if not exists(select from public.tipon_cutoffs c cross join lateral jsonb_array_elements(c.attendance->'schedules') s
      where c.id=p_id and d between c.starts and c.ends and s->>0=emp and (s->>1)::date=d)
    then raise exception 'Unknown shift' using errcode='PT422'; end if;
   if p_change->>'approved' is null then
     delete from public.tipon_ot where cutoff_id=p_id and employee_id=emp and work_date=d;
   else
     insert into public.tipon_ot values(p_id,emp,d,(p_change->>'approved')::boolean,(p_change->>'minutes')::integer)
      on conflict(cutoff_id,employee_id,work_date) do update set approved=excluded.approved,minutes=excluded.minutes;
   end if;
 else raise exception 'Unknown change' using errcode='PT422';
 end if;
 return rev;
end $$;
create function public.tipon_review(p_client uuid,p_id uuid,p_revision integer,p_change jsonb)
returns integer language sql security invoker set search_path='' as $$
 select tipon_private.review(p_client,p_id,p_revision,p_change)
$$;
-- Avoid duplicating the whole file in audit history for revision-only updates.
drop trigger audit_change on public.tipon_cutoffs;
create trigger audit_change after insert or update of attendance or delete on public.tipon_cutoffs
 for each row execute function tipon_private.record_change();

do $$
declare f regprocedure;
begin
 foreach f in array array[
  'public.tipon_roster(uuid)'::regprocedure,
  'tipon_private.set_time(uuid,integer,integer,jsonb)'::regprocedure,
  'public.tipon_set_time(uuid,integer,integer,jsonb)'::regprocedure,
  'public.tipon_period(uuid,uuid)'::regprocedure,
  'tipon_private.reviewed(uuid)'::regprocedure,
  'tipon_private.write_roster(uuid,jsonb)'::regprocedure,
  'public.tipon_write_roster(uuid,jsonb)'::regprocedure,
  'tipon_private.process_punches(uuid,date,date,uuid,integer,jsonb,jsonb)'::regprocedure,
  'public.tipon_process(uuid,date,date,uuid,integer,jsonb,jsonb)'::regprocedure,
  'tipon_private.review(uuid,uuid,integer,jsonb)'::regprocedure,
  'public.tipon_review(uuid,uuid,integer,jsonb)'::regprocedure
 ] loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
