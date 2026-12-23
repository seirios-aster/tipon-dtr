-- A non-null code already identifies one shift per client through
-- tipon_schedule_id_per_client. Only uncoded shifts need a name fallback.
create unique index tipon_uncoded_shift_name
  on public.tipon_shift_templates (client_id, lower(name))
  where schedule_id is null;

drop index public.tipon_template_name;
