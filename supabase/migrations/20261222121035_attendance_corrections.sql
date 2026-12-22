-- Separate verified attendance from the immutable device snapshot. A new
-- import retires the old adjustments without erasing their audit trail.
alter table public.tipon_cutoffs add column import_revision integer not null default 1;
create table public.tipon_corrections (
  cutoff_id uuid not null references public.tipon_cutoffs,
  revision integer not null,
  import_revision integer not null,
  employee_id text not null,
  work_date date not null,
  kind text not null check (kind in ('Missed time in','Missed time out','Missed both','Power outage','Undo')),
  reason text not null check (reason ~ '[^[:space:]]' and length(reason)<=500),
  before_in integer, before_out integer,
  in_min integer, out_min integer,
  actor_id uuid not null, actor text not null, created_at timestamptz not null default now(),
  primary key (cutoff_id,revision),
  check (kind='Undo' or (in_min is not null and out_min is not null and out_min-in_min between 1 and 1439))
);
create index tipon_corrections_shift on public.tipon_corrections(cutoff_id,import_revision,employee_id,work_date,revision desc);
alter table public.tipon_corrections enable row level security;
revoke all on public.tipon_corrections from public,anon,authenticated;
grant select on public.tipon_corrections to authenticated;
create policy admin_history on public.tipon_corrections for select to authenticated
  using ((select tipon_private.is_admin()));
create trigger audit_change after insert on public.tipon_corrections
  for each row execute function tipon_private.record_change();

-- Timekeepers only receive the effective pair, never notes or identities.
create function tipon_private.corrections(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when tipon_private.is_admin() then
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
         or exists(select from public.tipon_ot where cutoff_id=c.id)
         or exists(select from public.tipon_pay where cutoff_id=c.id and jsonb_typeof(details->'rules')='object')))
$$;
create or replace function public.tipon_period(p_client uuid,p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select to_jsonb(c) || jsonb_build_object(
   'reviewed',tipon_private.reviewed(c.id),
   'corrections',tipon_private.corrections(c.id),
   'decisions',coalesce((select jsonb_agg(jsonb_build_array(employee_id,work_date,approved,minutes))
      from public.tipon_ot where cutoff_id=c.id),'[]'),
   'pay',(select details from public.tipon_pay where cutoff_id=c.id))
   from public.tipon_cutoffs c where c.id=p_id and c.client_id=p_client
$$;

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
    not (admin and p_id is null and p_attendance->'outage'='true'::jsonb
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

create function tipon_private.correct(p_client uuid,p_id uuid,p_revision integer,p_change jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.tipon_cutoffs; prior public.tipon_corrections; saved public.tipon_corrections;
 emp text:=p_change->>'employee'; d date:=(p_change->>'date')::date;
 k text:=p_change->>'kind'; why text:=btrim(p_change->>'reason');
 a integer; b integer; x integer; y integer; i integer; o integer; conflict boolean;
begin
 if not tipon_private.is_admin() then raise exception 'Admin only' using errcode='42501'; end if;
 update public.tipon_cutoffs set revision=revision+1 where id=p_id and client_id=p_client
   and revision=p_revision returning * into c;
 if not found then raise exception 'Revision changed' using errcode='PT409'; end if;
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
 insert into public.tipon_corrections(cutoff_id,revision,import_revision,employee_id,work_date,kind,reason,
    before_in,before_out,in_min,out_min,actor_id,actor)
 values(p_id,c.revision,c.import_revision,emp,d,k,why,i,o,x,y,auth.uid(),tipon_private.identity_email()) returning * into saved;
 delete from public.tipon_ot where cutoff_id=p_id and employee_id=emp and work_date=d;
 return to_jsonb(saved);
end $$;
create function public.tipon_correct(p_client uuid,p_id uuid,p_revision integer,p_change jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select tipon_private.correct(p_client,p_id,p_revision,p_change)
$$;
revoke all on function tipon_private.corrections(uuid),tipon_private.correct(uuid,uuid,integer,jsonb),
 public.tipon_correct(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function tipon_private.corrections(uuid),tipon_private.correct(uuid,uuid,integer,jsonb),
 public.tipon_correct(uuid,uuid,integer,jsonb) to authenticated;
