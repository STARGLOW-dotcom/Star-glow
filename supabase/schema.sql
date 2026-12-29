-- Run in a new Supabase project. No secrets in source.
create table public.profiles(id uuid primary key references auth.users(id) on delete cascade, public_id bigint generated always as identity unique, display_name text not null default 'New Star');
create table public.wallets(user_id uuid primary key references public.profiles(id) on delete cascade,gold bigint not null default 0 check(gold>=0),star bigint not null default 0 check(star>=0));
create table public.staff(user_id uuid primary key references public.profiles(id) on delete cascade,role text not null check(role in ('Owner','Director','Manager','Admin','Host')),permissions text[] not null default '{}');
create table public.audit(id bigint generated always as identity primary key,actor uuid not null,target uuid not null,currency text not null,delta bigint not null,created_at timestamptz not null default now());
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.staff enable row level security;
alter table public.audit enable row level security;
create policy own_profile on public.profiles for select to authenticated using(id=auth.uid());
create policy own_wallet on public.wallets for select to authenticated using(user_id=auth.uid());
create policy own_staff on public.staff for select to authenticated using(user_id=auth.uid());
create function public.initialize_star() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.profiles(id) values(new.id); insert into public.wallets(user_id) values(new.id); return new; end $$;
create trigger initialize_star after insert on auth.users for each row execute function public.initialize_star();
create function public.adjust_wallet(target_id uuid,currency_name text,amount bigint) returns void language plpgsql security definer set search_path='' as $$ begin
if auth.uid() is null or not exists(select 1 from public.staff where user_id=auth.uid() and (role='Owner' or 'coins'=any(permissions))) then raise exception 'Forbidden'; end if;
if amount is null or amount=0 or amount not between -1000000 and 1000000 then raise exception 'Invalid amount'; end if;
if currency_name='gold' then update public.wallets set gold=gold+amount where user_id=target_id;
elsif currency_name='star' then update public.wallets set star=star+amount where user_id=target_id;
else raise exception 'Invalid currency'; end if;
if not found then raise exception 'Wallet not found'; end if;
insert into public.audit(actor,target,currency,delta) values(auth.uid(),target_id,currency_name,amount);
end $$;
revoke all on function public.adjust_wallet(uuid,text,bigint) from public;
grant execute on function public.adjust_wallet(uuid,text,bigint) to authenticated;
-- Bootstrap the verified owner's UUID manually in staff using the project SQL editor.
