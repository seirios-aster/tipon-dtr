-- Only the display name is editable. Relationships remain keyed by UUID.
grant update(name) on public.tipon_clients to authenticated;
create policy rename_client on public.tipon_clients for update to authenticated
 using ((select tipon_private.is_admin()))
 with check ((select tipon_private.is_admin()));
