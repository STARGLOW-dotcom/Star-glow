-- Apply after schema.sql. Virtual gifts only.
create table public.gift_catalog(id text primary key, name text not null, currency text not null check(currency in ('gold','star')), price bigint not null check(price>0));
insert into public.gift_catalog values ('rose','Golden Rose','gold',20),('supernova','Supernova','star',25);
create table public.gift_wall(id bigint generated always as identity primary key,sender uuid not null references public.profiles(id),recipient uuid not null references public.profiles(id),gift_id text not null references public.gift_catalog(id),currency text not null,price bigint not null,created_at timestamptz not null default now());
alter table public.gift_catalog enable row level security;
alter table public.gift_wall enable row level security;
create policy catalog_read on public.gift_catalog for select to authenticated using(true);
create policy wall_read on public.gift_wall for select to authenticated using(sender=auth.uid() or recipient=auth.uid());
create function public.send_gift(recipient_id uuid, catalog_id text) returns bigint language plpgsql security definer set search_path='' as $$
declare g public.gift_catalog%rowtype; gift_row bigint;
begin
if auth.uid() is null or recipient_id is null or recipient_id=auth.uid() then raise exception 'Invalid recipient'; end if;
select * into strict g from public.gift_catalog where id=catalog_id;
if g.currency='gold' then update public.wallets set gold=gold-g.price where user_id=auth.uid() and gold>=g.price;
else update public.wallets set star=star-g.price where user_id=auth.uid() and star>=g.price; end if;
if not found then raise exception 'Insufficient balance'; end if;
insert into public.gift_wall(sender,recipient,gift_id,currency,price) values(auth.uid(),recipient_id,g.id,g.currency,g.price) returning id into gift_row;
return gift_row;
end $$;
revoke all on function public.send_gift(uuid,text) from public;
grant execute on function public.send_gift(uuid,text) to authenticated;
