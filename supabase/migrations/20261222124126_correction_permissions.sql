-- Delegation is local to an assignment. Removing it also removes every grant.
alter table public.tipon_assignments
 add column can_submit boolean not null default true,
 add column can_track boolean not null default true,
 add column can_review boolean not null default false,
 add column can_apply boolean not null default false,
 add column can_audit boolean not null default false;
grant update(can_submit,can_track,can_review,can_apply,can_audit) on public.tipon_assignments to authenticated;
create policy edit_correction_permissions on public.tipon_assignments for update to authenticated
 using ((select tipon_private.is_admin())) with check ((select tipon_private.is_admin()));

create table public.tipon_correction_requests (
 id uuid primary key default gen_random_uuid(),
 cutoff_id uuid not null references public.tipon_cutoffs,
 import_revision integer not null,
 employee_id text not null, work_date date not null,
 kind text not null, reason text not null,
 in_min integer not null, out_min integer not null,
 requester_id uuid not null, requester text not null,
 created_at timestamptz not null default now(),
 status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Withdrawn')),
 reviewer text, reviewer_id uuid, decided_at timestamptz, rejection text,
 decision_revision integer,
 check (status not in ('Approved','Rejected') or reviewer_id<>requester_id)
);
create unique index tipon_request_open on public.tipon_correction_requests(cutoff_id,import_revision,employee_id,work_date)
 where status='Pending';
create index tipon_request_cutoff on public.tipon_correction_requests(cutoff_id,created_at desc);
alter table public.tipon_correction_requests enable row level security;
revoke all on public.tipon_correction_requests from public,anon,authenticated;
create policy requests_private on public.tipon_correction_requests for select to authenticated
 using ((select tipon_private.is_admin()));
create trigger audit_change after insert or update on public.tipon_correction_requests
 for each row execute function tipon_private.record_change();

-- Only the submitter sees their own status by default. A reviewer needs the
-- reason for other open requests. Historical identities require audit access.
create function tipon_private.requests(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with access as (
  select c.id,c.import_revision,coalesce(a.can_track,false) track,coalesce(a.can_review,false) review,
    tipon_private.is_admin() or coalesce(a.can_audit,false) audit,auth.uid() uid
  from public.tipon_cutoffs c left join public.tipon_assignments a
    on a.client_id=c.client_id and a.email=tipon_private.identity_email()
  where c.id=p_id and (a.email is not null or tipon_private.is_admin())
 )
 select coalesce(jsonb_agg(
   jsonb_build_object('id',q.id,'employee_id',q.employee_id,'work_date',q.work_date,'kind',q.kind,
    'in_min',q.in_min,'out_min',q.out_min,'reason',q.reason,'created_at',q.created_at,
    'mine',q.requester_id=a.uid,'status',q.status,'decided_at',q.decided_at,'rejection',q.rejection,
    'archived',q.import_revision<>a.import_revision) ||
    case when a.audit then jsonb_build_object('requester',q.requester,'reviewer',q.reviewer)
         when a.review and q.requester_id<>a.uid and q.status='Pending' then jsonb_build_object('requester',q.requester)
         else '{}'::jsonb end order by q.created_at desc),'[]')
 from access a join public.tipon_correction_requests q on q.cutoff_id=a.id
 where a.audit or (a.track and q.requester_id=a.uid)
   or (a.review and q.requester_id<>a.uid and q.import_revision=a.import_revision and q.status='Pending')
$$;
revoke all on function tipon_private.requests(uuid) from public,anon,authenticated;
grant execute on function tipon_private.requests(uuid) to authenticated;
create or replace function tipon_private.corrections(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when tipon_private.is_admin() or exists(
   select from public.tipon_assignments a where a.client_id=c.client_id
     and a.email=tipon_private.identity_email() and a.can_audit) then
   (select coalesce(jsonb_agg(to_jsonb(h) || jsonb_build_object('archived',h.import_revision<>c.import_revision)
           order by h.revision),'[]') from public.tipon_corrections h where h.cutoff_id=c.id)
 when c.client_id in (select tipon_private.assigned()) then
   (select coalesce(jsonb_agg(jsonb_build_object('employee_id',h.employee_id,'work_date',h.work_date,
        'in_min',h.in_min,'out_min',h.out_min)),'[]') from (
      select distinct on (employee_id,work_date) * from public.tipon_corrections
      where cutoff_id=c.id and import_revision=c.import_revision order by employee_id,work_date,revision desc
   ) h where h.kind<>'Undo')
 end from public.tipon_cutoffs c where c.id=p_id
$$;
create or replace function tipon_private.reviewed(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.tipon_cutoffs c where id=p_id and
    (tipon_private.is_admin() or exists(select from public.tipon_assignments a where a.client_id=c.client_id
       and a.email=tipon_private.identity_email()))
    and (c.attendance->'outage'='true'::jsonb
         or exists(select from public.tipon_corrections h where h.cutoff_id=c.id and h.import_revision=c.import_revision)
         or exists(select from public.tipon_correction_requests q where q.cutoff_id=c.id
              and q.import_revision=c.import_revision and q.status='Pending')
         or exists(select from public.tipon_ot where cutoff_id=c.id)
         or exists(select from public.tipon_pay where cutoff_id=c.id and jsonb_typeof(details->'rules')='object')))
$$;
create or replace function public.tipon_period(p_client uuid,p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select to_jsonb(c) || jsonb_build_object(
   'reviewed',tipon_private.reviewed(c.id),
   'corrections',tipon_private.corrections(c.id),
   'requests',tipon_private.requests(c.id),
   'decisions',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,approved,minutes))
      from public.tipon_ot where cutoff_id=c.id),'[]'),
   'pay',(select details from public.tipon_pay where cutoff_id=c.id))
   from public.tipon_cutoffs c where c.id=p_id and c.client_id=p_client
$$;

-- IDs belong to the receiving system. A template UUID is only an internal
-- reference, and cannot stand in for a missing numeric ID.
alter table public.tipon_shift_templates add column schedule_id text
 check (schedule_id ~ '^[1-9][0-9]{0,14}$');
create unique index tipon_schedule_id_per_client on public.tipon_shift_templates(client_id,schedule_id)
 where schedule_id is not null;
grant insert(schedule_id),update(schedule_id) on public.tipon_shift_templates to authenticated;
alter table public.tipon_shifts add column template_id uuid references public.tipon_shift_templates(id) on delete restrict;
create index tipon_shifts_template on public.tipon_shifts(template_id);

create or replace function public.tipon_roster(p_client uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'templates',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'starts',starts,'ends',ends) || case when schedule_id is null then '{}'::jsonb else jsonb_build_object('schedule_id',schedule_id) end order by name)
      from public.tipon_shift_templates where client_id=p_client),'[]'),
    'employees',coalesce((select jsonb_agg(jsonb_build_array(employee_id,name,position)
        || case when member_id is null then '[]'::jsonb else jsonb_build_array(member_id) end order by employee_id)
      from public.tipon_employees where client_id=p_client),'[]'),
    'shifts',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,starts,ends,department,remark) || case when template_id is null then '[]'::jsonb else jsonb_build_array(template_id) end order by work_date,employee_id)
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
      and ends=p_changes->'template'->>'ends' and name=p_changes->'template'->>'name' and schedule_id is not distinct from (p_changes->'template'->>'schedule_id') for share;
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
    if r->>6 is not null and not exists(select from public.tipon_shift_templates t
        where t.client_id=p_client and t.id=(r->>6)::uuid and
        ((t.starts=r->>2 and t.ends=r->>3) or (r->>6=prev->>6 and r->>2=prev->>2 and r->>3=prev->>3))) then
      raise exception 'Shift template changed' using errcode='PT409';
    end if;
    insert into public.tipon_shifts as s values(p_client,r->>0,(r->>1)::date,r->>2,r->>3,r->>4,r->>5,(r->>6)::uuid)
    on conflict(client_id,employee_id,work_date) do update set starts=excluded.starts,ends=excluded.ends,
      department=excluded.department,remark=excluded.remark,template_id=excluded.template_id
      where (jsonb_build_array(s.employee_id,s.work_date,s.starts,s.ends,s.department,s.remark) ||
        case when s.template_id is null then '[]'::jsonb else jsonb_build_array(s.template_id) end)=prev;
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
 if not found or (case when p_attendance ? 'outage' then
    not ((admin or exists(select from public.tipon_assignments
         where client_id=p_client and email=tipon_private.identity_email() and (can_submit or can_apply))) and p_id is null and p_attendance->'outage'='true'::jsonb
         and jsonb_array_length(p_attendance->'punches')=0
         and exists(select from public.tipon_shifts where client_id=p_client and work_date between p_start and p_end and starts<>''))
    else jsonb_array_length(p_attendance->'punches')<1 end) then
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
           is distinct from (s - 0 - 0 - 4)
        or (s->>6) is distinct from (select case when count(*)=1 then min(t.schedule_id) end
             from public.tipon_shift_templates t where t.client_id=p_client
             and t.starts=d.starts and t.ends=d.ends and (d.template_id is null or t.id=d.template_id))) then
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
   update public.tipon_cutoffs set import_revision=revision+1, revision=revision+1, attendance=p_attendance,decisions='[]' where id=saved;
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

create or replace function tipon_private.correct(p_client uuid,p_id uuid,p_revision integer,p_change jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.tipon_cutoffs; prior public.tipon_corrections; saved public.tipon_corrections;
 emp text; d date; k text; why text;
 op text:=coalesce(p_change->>'operation','apply');
 admin boolean:=tipon_private.is_admin();
 perms public.tipon_assignments; req public.tipon_correction_requests;
 a integer; b integer; x integer; y integer; i integer; o integer; conflict boolean;
begin
 if op not in ('apply','submit','approve','reject','withdraw') then
   raise exception 'Unknown operation' using errcode='PT422';
 end if;
 if not admin then
   select * into perms from public.tipon_assignments
     where client_id=p_client and email=tipon_private.identity_email() for share;
   if not found or not (case op
      when 'apply' then perms.can_apply when 'submit' then perms.can_submit
      when 'withdraw' then perms.can_track else perms.can_review end) then
     raise exception 'Admin only unless delegated' using errcode='42501';
   end if;
 end if;
 update public.tipon_cutoffs set revision=revision+1 where id=p_id and client_id=p_client
   and revision=p_revision returning * into c;
 if not found then raise exception 'Revision changed' using errcode='PT409'; end if;
 if op in ('approve','reject','withdraw') then
   select * into req from public.tipon_correction_requests
    where id=(p_change->>'id')::uuid and cutoff_id=p_id and import_revision=c.import_revision
      and status='Pending' for update;
   if not found then raise exception 'Request changed' using errcode='PT409'; end if;
   if (op='withdraw') is distinct from (req.requester_id=auth.uid()) then
     raise exception 'Separate reviewer required' using errcode='42501';
   end if;
   if op='reject' and (jsonb_typeof(p_change->'reason') is distinct from 'string'
       or (p_change->>'reason') !~ '[^[:space:]]' or length(p_change->>'reason')>500) then
     raise exception 'Rejection reason required' using errcode='PT422';
   end if;
   update public.tipon_correction_requests set
     status=case op when 'approve' then 'Approved' when 'reject' then 'Rejected' else 'Withdrawn' end,
     reviewer=tipon_private.identity_email(),reviewer_id=auth.uid(),decided_at=now(),decision_revision=c.revision,
     rejection=case when op='reject' then btrim(p_change->>'reason') end
     where id=req.id;
   if op='approve' then
     -- Revalidate the stored proposal against current attendance. The reviewer
     -- cannot inject different times and a failure rolls back the decision.
     p_change:=jsonb_build_object('employee',req.employee_id,'date',req.work_date,
       'kind',req.kind,'reason',req.reason,'in_min',req.in_min,'out_min',req.out_min);
   end if;
 end if;
 if op in ('apply','submit','approve') then
 emp:=p_change->>'employee'; d:=(p_change->>'date')::date;
 k:=p_change->>'kind'; why:=btrim(p_change->>'reason');
 if op='submit' and k='Undo' then raise exception 'Cannot submit undo' using errcode='PT422'; end if;
 if exists(select from public.tipon_correction_requests q where q.cutoff_id=p_id and q.import_revision=c.import_revision
     and q.employee_id=emp and q.work_date=d and q.status='Pending') then
   raise exception 'Pending request' using errcode='PT424';
 end if;
 if why is null or why !~ '[^[:space:]]' or length(why)>500 or jsonb_typeof(p_change->'reason')<>'string' then
   raise exception 'Reason required' using errcode='PT422';
 end if;
 select extract(epoch from (s->>2)::time)::int/60, extract(epoch from (s->>3)::time)::int/60 into a,b
 from jsonb_array_elements(c.attendance->'schedules') s
 where s->>0=emp and s->>1=d::text and d between c.starts and c.ends and s->>2<>'';
 if not found or (jsonb_array_length(c.attendance->'punches')=0 and not (c.attendance ? 'outage')) then
   raise exception 'Unknown shift' using errcode='PT422';
 end if;
 if b<a then b:=b+1440; end if;
 select * into prior from public.tipon_corrections where cutoff_id=p_id and import_revision=c.import_revision
    and employee_id=emp and work_date=d order by revision desc limit 1;
 if k='Undo' then
   if prior.kind is null or prior.kind='Undo' then raise exception 'Nothing to undo' using errcode='PT422'; end if;
   i:=prior.in_min; o:=prior.out_min; x:=prior.before_in; y:=prior.before_out;
 else
   if prior.kind is not null and prior.kind<>'Undo' then raise exception 'Already corrected' using errcode='PT422'; end if;
   x:=(p_change->>'in_min')::int; y:=(p_change->>'out_min')::int;
   -- Recompute the original minute candidates against adjacent shifts using
   -- matchScans' windows and nearest edge. Never trust client-supplied originals.
   with shifts as (
     select (s->>1)::date as day, ((s->>1)::date-d)*1440 + extract(epoch from (s->>2)::time)::int/60 st,
       ((s->>1)::date-d)*1440 + extract(epoch from (s->>3)::time)::int/60
         + case when s->>3<s->>2 then 1440 else 0 end en
     from jsonb_array_elements(c.attendance->'schedules') s
     where s->>0=emp and s->>2<>'' and (s->>1)::date between d-2 and d+2
   ), scans as (
     select extract(epoch from (date_trunc('minute',(p->>1)::timestamp)-d::timestamp))::int/60 t, p->>3 dir
     from jsonb_array_elements(c.attendance->'punches') p where p->>0=emp and (p->>1)::date between d-1 and d+2
   ), candidates as (
     select distinct t,day,edge,abs(t-m) dist from scans cross join shifts
     cross join lateral (values ('in',st,120),('out',en,720)) v(edge,m,lim)
     where t-m between -120 and lim
   ), nearest as (
     select *,rank() over(partition by t order by dist) r,
       count(*) over(partition by t,dist) ties from candidates
   )
   select min(t) filter(where edge='in'),min(t) filter(where edge='out'),
     bool_or(ties>1 or (dir is not null and dir<>edge))
       or count(distinct t) filter(where edge='in')>1 or count(distinct t) filter(where edge='out')>1
       or exists(select from nearest n where n.r=1 and
         ((n.day<d and n.edge='out' and n.t>x) or (n.day>d and n.edge='in' and n.t<y)))
     into i,o,conflict from nearest join scans using(t) where day=d and r=1;
   if conflict or (i is not null and o is not null) or k is null or
     k not in ('Power outage',case when i is null and o is null then 'Missed both'
                            when i is null then 'Missed time in' else 'Missed time out' end) then
     raise exception 'Ineligible shift' using errcode='PT422';
   end if;
   if x is null or y is null or x < -1440 or y >= 4320 or y-x not between 1 and 1439
      or x>=b or y<=a or x<>coalesce(i,x) or y<>coalesce(o,y) then
     raise exception 'Invalid times' using errcode='PT422';
   end if;
   if exists(
      select from jsonb_array_elements(c.attendance->'schedules') s
      where s->>0=emp and s->>2<>'' and (s->>1)::date<>d
       and (s->>1)::date+(s->>2)::time < d+y*interval '1 minute'
       and (s->>1)::date+(s->>3)::time+case when s->>3<s->>2 then interval '1 day' else interval '0' end > d+x*interval '1 minute'
   ) or exists(
      select from (select distinct on (work_date) * from public.tipon_corrections
       where cutoff_id=p_id and import_revision=c.import_revision and employee_id=emp and work_date<>d
       order by work_date,revision desc) h
      where h.kind<>'Undo' and (h.work_date-d)*1440+h.in_min<y and (h.work_date-d)*1440+h.out_min>x
   ) then raise exception 'Overlapping shifts' using errcode='PT422'; end if;
 end if;
 if op='submit' then
   insert into public.tipon_correction_requests(cutoff_id,import_revision,employee_id,work_date,kind,reason,
     in_min,out_min,requester_id,requester)
   values(p_id,c.import_revision,emp,d,k,why,x,y,auth.uid(),tipon_private.identity_email());
 else
 insert into public.tipon_corrections(cutoff_id,revision,import_revision,employee_id,work_date,kind,reason,
    before_in,before_out,in_min,out_min,actor_id,actor)
 values(p_id,c.revision,c.import_revision,emp,d,k,why,i,o,x,y,auth.uid(),tipon_private.identity_email()) returning * into saved;
 delete from public.tipon_ot where cutoff_id=p_id and employee_id=emp and work_date=d;
   if op='apply' then return to_jsonb(saved); end if;
 end if;
 end if;
 return jsonb_build_object('revision',c.revision,'requests',tipon_private.requests(p_id),
     'corrections',tipon_private.corrections(p_id),'reviewed',tipon_private.reviewed(p_id));
end $$;

-- Old cutoffs and scanless outages can predate configuration. A deliberate
-- admin action may fill blanks only. Keep the import revision, raw evidence,
-- times, corrections, decisions and every previously recorded ID unchanged.
create function tipon_private.fill_ids(p_client uuid,p_id uuid,p_revision integer)
returns integer language plpgsql security definer set search_path='' as $$
declare c public.tipon_cutoffs; people jsonb; shifts jsonb;
begin
 if not tipon_private.is_admin() then raise exception 'Admin only' using errcode='42501'; end if;
 perform 1 from public.tipon_clients where id=p_client for update;
 select * into c from public.tipon_cutoffs
   where client_id=p_client and id=p_id and revision=p_revision for update;
 if not found then raise exception 'Revision changed' using errcode='PT409'; end if;
 select jsonb_agg(case when jsonb_array_length(e)=4 and d.member_id is not null then
      e||jsonb_build_array(d.member_id) else e end order by pos) into people
   from jsonb_array_elements(c.attendance->'employees') with ordinality as x(e,pos)
   left join public.tipon_employees d on d.client_id=p_client and d.employee_id=e->>0 and d.name=e->>1;
 if exists(select e->>4 from jsonb_array_elements(people) e where e->>4 is not null
           group by e->>4 having count(*)>1) then
   raise exception 'Conflicting member ID' using errcode='PT423';
 end if;
 select jsonb_agg(case when jsonb_array_length(s)=6 and t.code is not null then
       s||jsonb_build_array(t.code) else s end order by pos) into shifts
   from jsonb_array_elements(c.attendance->'schedules') with ordinality as x(s,pos)
   left join public.tipon_shifts d on d.client_id=p_client and d.employee_id=s->>0 and d.work_date=(s->>1)::date
   left join lateral (select case when count(*)=1 then min(schedule_id) end code
    from public.tipon_shift_templates
    where client_id=p_client and starts=d.starts and ends=d.ends
      and starts=s->>2 and ends=s->>3 and (d.template_id is null or id=d.template_id)) t on true;
 if people=c.attendance->'employees' and shifts=c.attendance->'schedules' then
   raise exception 'No matching IDs' using errcode='PT422';
 end if;
 update public.tipon_cutoffs set revision=revision+1,
    attendance=attendance||jsonb_build_object('employees',people,'schedules',shifts) where id=p_id;
 return p_revision+1;
end $$;
create function public.tipon_fill_ids(p_client uuid,p_id uuid,p_revision integer)
returns integer language sql security invoker set search_path='' as $$
 select tipon_private.fill_ids(p_client,p_id,p_revision)
$$;
revoke all on function tipon_private.fill_ids(uuid,uuid,integer),public.tipon_fill_ids(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function tipon_private.fill_ids(uuid,uuid,integer),public.tipon_fill_ids(uuid,uuid,integer) to authenticated;
