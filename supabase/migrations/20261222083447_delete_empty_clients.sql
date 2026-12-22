-- The existing NO ACTION foreign keys on tipon_cutoffs and tipon_assignments
-- also protect against changes made after the confirmation dialog opens.
create policy delete_empty_clients on public.tipon_clients
  for delete to authenticated
  using ((select tipon_private.is_admin()));
grant delete on public.tipon_clients to authenticated;
