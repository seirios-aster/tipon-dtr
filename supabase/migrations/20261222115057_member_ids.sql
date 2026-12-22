-- employee_id continues to identify the biometric device record, including
-- leading zeros. Old single-ID records have no known external Member ID.
alter table public.tipon_employees add column member_id text
  check (member_id = btrim(member_id) and member_id <> '');
create unique index tipon_member_per_client on public.tipon_employees(client_id,member_id)
  where member_id is not null;

-- Keep three-element rows for unlinked employees. The fourth element,
-- when present, is the member number. Existing RLS and grants stay in force.
create or replace function public.tipon_roster(p_client uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'templates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'starts',starts,'ends',ends) order by name)
      from public.tipon_shift_templates where client_id=p_client),'[]'),
    'employees',coalesce((select jsonb_agg(jsonb_build_array(employee_id,name,position)
        || case when member_id is null then '[]'::jsonb else jsonb_build_array(member_id) end order by employee_id)
      from public.tipon_employees where client_id=p_client),'[]'),
    'shifts',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,starts,ends,department,remark) order by work_date,employee_id)
      from public.tipon_shifts where client_id=p_client),'[]'),
    'rates',coalesce((select jsonb_agg(jsonb_build_array(employee_id,daily_rate,rate_check))
      from public.tipon_rates where client_id=p_client),'[]')
  ) from public.tipon_clients where id=p_client
$$;


create or replace function tipon_private.write_roster(p_client uuid,p_changes jsonb) returns boolean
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
  end if;
  -- Assignments, manual edits and rate-only imports all depend on the same link.
  if exists(select 1 from jsonb_array_elements(p_changes->'people') p
     left join public.tipon_employees e on e.client_id=p_client and e.employee_id=p->>0
     where e.name is distinct from (p->>1) or e.member_id is distinct from (p->>3)) then
    raise exception 'Employee changed' using errcode='PT409';
  end if;
  for pair in select value from jsonb_array_elements(p_changes->'employees') loop
    prev:=pair->0; r:=pair->1;
    if prev->>3 is not null and (prev->>3) is distinct from (r->>3)
       and (not admin or r->>3 is null) then
      raise exception 'Member ID change requires admin' using errcode='42501';
    end if;
    begin
      insert into public.tipon_employees as e (client_id,employee_id,name,position,member_id)
        values(p_client,r->>0,r->>1,r->>2,r->>3)
      on conflict(client_id,employee_id) do update set
        name=excluded.name,position=excluded.position,member_id=excluded.member_id
      where (jsonb_build_array(e.employee_id,e.name,e.position) ||
         case when e.member_id is null then '[]'::jsonb else jsonb_build_array(e.member_id) end)=prev;
    exception when unique_violation then
      raise exception 'Member ID already linked' using errcode='PT423';
    end;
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

create or replace function tipon_private.process_punches(p_client uuid,p_start date,p_end date,p_id uuid,p_revision integer,p_attendance jsonb,p_expected_rates jsonb default null)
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
     where d.name is distinct from (e->>1) or d.position is distinct from (e->>3)
       or d.member_id is distinct from (e->>4))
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
