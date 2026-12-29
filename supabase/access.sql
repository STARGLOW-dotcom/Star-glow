-- Apply after schema.sql. Owner bootstrap remains a trusted SQL-editor operation.
begin;
revoke insert, update, delete on public.staff, public.wallets, public.audit, public.profiles from anon, authenticated;
create or replace function public.set_display_name(new_name text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or new_name is null or char_length(trim(new_name)) not between 2 and 40 then raise exception 'Invalid profile'; end if;
 update public.profiles set display_name=trim(new_name) where id=auth.uid();
 if not found then raise exception 'Profile missing'; end if;
end $$;
revoke all on function public.set_display_name(text) from public;
grant execute on function public.set_display_name(text) to authenticated;
create or replace function public.set_staff_access(target_public_id bigint,new_role text,new_permissions text[]) returns void
language plpgsql security definer set search_path='' as $$
declare target_uuid uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.staff where user_id=auth.uid() and role='Owner') then raise exception 'Forbidden'; end if;
 select id into target_uuid from public.profiles where public_id=target_public_id;
 if target_uuid is null then raise exception 'Unknown user'; end if;
 if exists(select 1 from public.staff where user_id=target_uuid and role='Owner') then raise exception 'Owner protected'; end if;
 if new_role='Member' then delete from public.staff where user_id=target_uuid; return; end if;
 if new_role is null or new_role not in ('Director','Manager','Admin','Host') then raise exception 'Invalid role'; end if;
 if new_permissions is null or array_position(new_permissions,null) is not null or not (new_permissions <@ array['coins']::text[]) then raise exception 'Unsupported permission'; end if;
 insert into public.staff(user_id,role,permissions) values(target_uuid,new_role,new_permissions)
 on conflict(user_id) do update set role=excluded.role,permissions=excluded.permissions;
end $$;
revoke all on function public.set_staff_access(bigint,text,text[]) from public;
grant execute on function public.set_staff_access(bigint,text,text[]) to authenticated;
commit;
