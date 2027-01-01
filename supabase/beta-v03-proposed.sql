-- Initial migration applied after explicit owner approval. Do not rerun on the live project.
-- Existing production tables, balances, gift functions, triggers and RLS stay in place.
-- This adds an independently gated test economy. No test email addresses belong in git.
begin;
create table star_glow_private.beta_v03_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  auth_redirect_verified boolean not null default false,
  daily_rule text not null default 'ist_midnight' check(daily_rule in ('ist_midnight','utc_midnight','rolling_24h'))
);
insert into star_glow_private.beta_v03_config(singleton) values(true);
create table star_glow_private.beta_v03_invites (
  email text primary key check(email=lower(trim(email)) and length(email) between 3 and 320),
  invited_at timestamptz not null default now(), enabled boolean not null default true
);
create table star_glow_private.beta_v03_members (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  invite_email text not null unique references star_glow_private.beta_v03_invites(email),
  display_name text not null check(length(trim(display_name)) between 1 and 80),
  avatar text check(avatar is null or (length(avatar)<=100000 and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')),
  stars bigint not null default 0 check(stars>=0),
  gold_coins bigint not null default 0 check(gold_coins>=0),
  charms bigint not null default 0 check(charms>=0),
  enrolled_at timestamptz not null default now()
);
create table star_glow_private.beta_v03_catalog (
  id text primary key,
  name text not null, coin_price bigint not null check(coin_price>0),
  media_path text not null unique,
  active boolean not null default true,
  currency text not null default 'stars' check(currency='stars')
);
insert into star_glow_private.beta_v03_catalog(id,name,coin_price,media_path) values
 ('nebula-burst','Nebula Burst',50000,'nebula-burst.mp4'),
 ('neon-phantom','Neon Phantom',100000,'neon-phantom.mp4');
create table star_glow_private.beta_v03_gifts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references star_glow_private.beta_v03_members(user_id),
  recipient_id uuid not null references star_glow_private.beta_v03_members(user_id),
  gift_id text not null references star_glow_private.beta_v03_catalog(id),
  request_id uuid not null, sender_name text not null, recipient_name text not null,
  gift_name text not null, currency text not null check(currency='stars'),
  coins_spent bigint not null check(coins_spent>0),
  coins_rewarded bigint not null check(coins_rewarded>0),
  reward_tier text not null check(reward_tier in ('common','medium','very_rare')),
  reward_basis_points integer not null check(reward_basis_points between 10 and 15000),
  created_at timestamptz not null default clock_timestamp(),
  unique(sender_id,request_id), check(sender_id<>recipient_id)
);
create index beta_v03_gifts_recipient_history on star_glow_private.beta_v03_gifts(recipient_id,created_at desc);
create index beta_v03_gifts_sender_history on star_glow_private.beta_v03_gifts(sender_id,created_at desc);
create table star_glow_private.beta_v03_ledger (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references star_glow_private.beta_v03_members(user_id),
  kind text not null check(kind in ('welcome','daily','gift_sent','gift_received')),
  event_id uuid not null,
  currency text not null check(currency in ('stars','gold_coins','charms')),
  delta bigint not null check(delta<>0),
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id,kind,event_id,currency)
);
create index beta_v03_ledger_history on star_glow_private.beta_v03_ledger(user_id,created_at desc);
create table star_glow_private.beta_v03_daily (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references star_glow_private.beta_v03_members(user_id),
  claimed_at timestamptz not null, next_claim_at timestamptz not null check(next_claim_at>claimed_at)
);
create index beta_v03_daily_last on star_glow_private.beta_v03_daily(user_id,claimed_at desc);
alter table star_glow_private.beta_v03_config enable row level security;
alter table star_glow_private.beta_v03_invites enable row level security;
alter table star_glow_private.beta_v03_members enable row level security;
alter table star_glow_private.beta_v03_catalog enable row level security;
alter table star_glow_private.beta_v03_gifts enable row level security;
alter table star_glow_private.beta_v03_ledger enable row level security;
alter table star_glow_private.beta_v03_daily enable row level security;
revoke all on star_glow_private.beta_v03_config,star_glow_private.beta_v03_invites,star_glow_private.beta_v03_members,star_glow_private.beta_v03_catalog,star_glow_private.beta_v03_gifts,star_glow_private.beta_v03_ledger,star_glow_private.beta_v03_daily from public,anon,authenticated;

create function star_glow_private.beta_v03_ready() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from star_glow_private.beta_v03_config where singleton and enabled and auth_redirect_verified and daily_rule is not null)
 and exists(select 1 from star_glow_private.welcome_settings where singleton and not enabled)
 and exists(select 1 from star_glow_private.beta_v03_invites where enabled)
$$;
create function star_glow_private.beta_v03_member(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
 select p_user is not null and star_glow_private.beta_v03_ready() and exists(
 select 1 from star_glow_private.beta_v03_members m join star_glow_private.beta_v03_invites i on i.email=m.invite_email
 join auth.users u on u.id=m.user_id
 where m.user_id=p_user and i.enabled and lower(u.email)=i.email and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
$$;
create function star_glow_private.beta_v03_require() returns uuid language plpgsql stable security definer set search_path='' as $$
begin
 if not star_glow_private.beta_v03_member(auth.uid()) then raise exception 'Beta account not authorized' using errcode='42501'; end if;
 return auth.uid();
end $$;
create function star_glow_private.beta_v03_enroll() returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=auth.uid(); e text; n text; inserted uuid;
begin
 if s is null or not star_glow_private.beta_v03_ready() then return false; end if;
 if star_glow_private.beta_v03_member(s) then return true; end if;
 select i.email,p.display_name into e,n from auth.users u join star_glow_private.beta_v03_invites i on lower(u.email)=i.email
 join public.profiles p on p.id=u.id
 where u.id=s and i.enabled and u.created_at>=i.invited_at and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and not exists(select 1 from star_glow_private.welcome_awards a where a.user_id=s)
 for share of i;
 if not found then return false; end if;
 insert into star_glow_private.beta_v03_members(user_id,invite_email,display_name,stars,gold_coins)
 values(s,e,n,10000000,10000000) on conflict do nothing returning user_id into inserted;
 if inserted is not null then
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta) values
 (s,'welcome',s,'stars',10000000),(s,'welcome',s,'gold_coins',10000000);
 end if;
 return star_glow_private.beta_v03_member(s);
end $$;
create function star_glow_private.beta_v03_state() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require(); result jsonb;
begin
 select jsonb_build_object('profile',jsonb_build_object('user_number',p.user_number::text,'display_name',m.display_name,'avatar',m.avatar),
 'wallet',jsonb_build_object('stars',m.stars::text,'gold_coins',m.gold_coins::text,'charms',m.charms::text),
 'server_now',now(),'next_claim_at',(select d.next_claim_at from star_glow_private.beta_v03_daily d where d.user_id=s order by claimed_at desc limit 1),
 'daily_rule',(select daily_rule from star_glow_private.beta_v03_config where singleton),
 'catalog',(select coalesce(jsonb_agg(to_jsonb(g) order by coin_price),'[]'::jsonb) from star_glow_private.beta_v03_catalog g where g.active),
 'history',(select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id),'[]'::jsonb) from (select * from star_glow_private.beta_v03_gifts where sender_id=s or recipient_id=s order by created_at desc,id limit 100) t),
 'wall',(select coalesce(jsonb_agg(to_jsonb(w) order by w.last_received desc),'[]'::jsonb) from (
 select g.gift_id,g.gift_name,g.sender_name,count(*) quantity,sum(g.coins_spent) gift_value,max(g.created_at) last_received
 from star_glow_private.beta_v03_gifts g where recipient_id=s group by g.gift_id,g.gift_name,g.sender_id,g.sender_name) w),
 'ledger',(select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at desc,l.id),'[]'::jsonb) from (select * from star_glow_private.beta_v03_ledger where user_id=s order by created_at desc,id limit 100) l))
 into result from star_glow_private.beta_v03_members m join public.profiles p on p.id=m.user_id where m.user_id=s;
 return result;
end $$;
create function star_glow_private.beta_v03_find(p_number bigint) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require(); result jsonb;
begin
 select jsonb_build_object('user_number',p.user_number::text,'display_name',m.display_name)
 into result from public.profiles p join star_glow_private.beta_v03_members m on m.user_id=p.id
 where p.user_number=p_number and p.id<>s and star_glow_private.beta_v03_member(p.id);
 return result;
end $$;
create function star_glow_private.beta_v03_profile(p_name text,p_avatar text) returns void language plpgsql security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require();
begin
 if p_name is null or length(trim(p_name)) not between 1 and 80 then raise exception 'Invalid nickname'; end if;
 update star_glow_private.beta_v03_members set display_name=trim(p_name),avatar=p_avatar where user_id=s;
end $$;
create function star_glow_private.beta_v03_claim_daily() returns timestamptz language plpgsql security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require(); t timestamptz; next_at timestamptz; last_at timestamptz; rule text; event uuid;
begin
 perform 1 from star_glow_private.beta_v03_members where user_id=s for update;
 if not star_glow_private.beta_v03_member(s) then raise exception 'Beta account not authorized'; end if;
 t:=clock_timestamp();
 select next_claim_at into last_at from star_glow_private.beta_v03_daily where user_id=s order by claimed_at desc limit 1;
 if last_at is not null and t<last_at then raise exception 'Daily reward already claimed'; end if;
 select daily_rule into rule from star_glow_private.beta_v03_config where singleton;
 case rule
 when 'ist_midnight' then next_at:=((date_trunc('day',t at time zone 'Asia/Kolkata')+interval '1 day') at time zone 'Asia/Kolkata');
 when 'utc_midnight' then next_at:=((date_trunc('day',t at time zone 'UTC')+interval '1 day') at time zone 'UTC');
 when 'rolling_24h' then next_at:=t+interval '24 hours';
 else raise exception 'Daily reset not configured';
 end case;
 insert into star_glow_private.beta_v03_daily(user_id,claimed_at,next_claim_at) values(s,t,next_at) returning id into event;
 update star_glow_private.beta_v03_members set gold_coins=gold_coins+50 where user_id=s;
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta) values(s,'daily',event,'gold_coins',50);
 return next_at;
end $$;
create function star_glow_private.beta_v03_send(p_number bigint,p_gift text,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require(); r uuid; g star_glow_private.beta_v03_catalog; a star_glow_private.beta_v03_members; b star_glow_private.beta_v03_members; t star_glow_private.beta_v03_gifts; roll double precision; bp integer; tier text; reward bigint;
begin
 if p_number is null or p_gift is null or p_request is null then raise exception 'Invalid request'; end if;
 select id into r from public.profiles where user_number=p_number;
 if r is null or r=s or not star_glow_private.beta_v03_member(r) then raise exception 'Invalid beta recipient'; end if;
 perform 1 from star_glow_private.beta_v03_members where user_id in(s,r) order by user_id for update;
 if not star_glow_private.beta_v03_member(s) or not star_glow_private.beta_v03_member(r) then raise exception 'Beta account not authorized'; end if;
 select * into t from star_glow_private.beta_v03_gifts where sender_id=s and request_id=p_request;
 if found then
 if t.recipient_id<>r or t.gift_id<>p_gift then raise exception 'Request mismatch'; end if;
 return to_jsonb(t);
 end if;
 select * into g from star_glow_private.beta_v03_catalog where id=p_gift and active for share;
 if not found then raise exception 'Gift unavailable'; end if;
 select * into a from star_glow_private.beta_v03_members where user_id=s;
 select * into b from star_glow_private.beta_v03_members where user_id=r;
 if a.stars<g.coin_price then raise exception 'Insufficient balance'; end if;
 -- Exact tier probabilities and basis-point ranges from existing approved send_gift.
 roll:=random();
 if roll<0.90 then tier:='common'; bp:=10+floor(random()*4981)::integer;
 elsif roll<0.99 then tier:='medium'; bp:=5000+floor(random()*4991)::integer;
 else tier:='very_rare'; bp:=10000+floor(random()*5001)::integer; end if;
 reward:=greatest(1,floor(g.coin_price::numeric*bp/10000))::bigint;
 -- Existing live gifting does not modify charms. No automatic conversion introduced.
 update star_glow_private.beta_v03_members set stars=stars-g.coin_price where user_id=s;
 update star_glow_private.beta_v03_members set stars=stars+reward where user_id=r;
 insert into star_glow_private.beta_v03_gifts(sender_id,recipient_id,gift_id,request_id,sender_name,recipient_name,gift_name,currency,coins_spent,coins_rewarded,reward_tier,reward_basis_points)
 values(s,r,g.id,p_request,a.display_name,b.display_name,g.name,g.currency,g.coin_price,reward,tier,bp) returning * into t;
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta) values(s,'gift_sent',t.id,g.currency,-g.coin_price),(r,'gift_received',t.id,g.currency,reward);
 return to_jsonb(t);
end $$;
-- No table privileges: only limited RPC wrappers. Privileged functions are in the non-exposed schema.
create function public.beta_v03_ready() returns boolean language sql stable set search_path='' as $$select star_glow_private.beta_v03_ready()$$;
create function public.beta_v03_enroll() returns boolean language sql set search_path='' as $$select star_glow_private.beta_v03_enroll()$$;
create function public.beta_v03_state() returns jsonb language sql stable set search_path='' as $$select star_glow_private.beta_v03_state()$$;
create function public.beta_v03_find(p_number bigint) returns jsonb language sql stable set search_path='' as $$select star_glow_private.beta_v03_find(p_number)$$;
create function public.beta_v03_profile(p_name text,p_avatar text) returns void language sql set search_path='' as $$select star_glow_private.beta_v03_profile(p_name,p_avatar)$$;
create function public.beta_v03_claim_daily() returns timestamptz language sql set search_path='' as $$select star_glow_private.beta_v03_claim_daily()$$;
create function public.beta_v03_send(p_number bigint,p_gift text,p_request uuid) returns jsonb language sql set search_path='' as $$select star_glow_private.beta_v03_send(p_number,p_gift,p_request)$$;
revoke all on function star_glow_private.beta_v03_ready(),star_glow_private.beta_v03_member(uuid),star_glow_private.beta_v03_require(),star_glow_private.beta_v03_enroll(),star_glow_private.beta_v03_state(),star_glow_private.beta_v03_find(bigint),star_glow_private.beta_v03_profile(text,text),star_glow_private.beta_v03_claim_daily(),star_glow_private.beta_v03_send(bigint,text,uuid) from public,anon,authenticated;
revoke all on function public.beta_v03_ready(),public.beta_v03_enroll(),public.beta_v03_state(),public.beta_v03_find(bigint),public.beta_v03_profile(text,text),public.beta_v03_claim_daily(),public.beta_v03_send(bigint,text,uuid) from public,anon,authenticated;
-- Existing private schema usage for authenticated is reused, not extended to anon:
-- use the private readiness function via a public SECURITY DEFINER only for anon, with no data disclosure.
alter function public.beta_v03_ready() security definer;
grant execute on function public.beta_v03_ready() to anon,authenticated;
grant execute on function star_glow_private.beta_v03_enroll(),star_glow_private.beta_v03_state(),star_glow_private.beta_v03_find(bigint),star_glow_private.beta_v03_profile(text,text),star_glow_private.beta_v03_claim_daily(),star_glow_private.beta_v03_send(bigint,text,uuid) to authenticated;
grant execute on function public.beta_v03_enroll(),public.beta_v03_state(),public.beta_v03_find(bigint),public.beta_v03_profile(text,text),public.beta_v03_claim_daily(),public.beta_v03_send(bigint,text,uuid) to authenticated;
-- Policy helper accepts no caller-supplied identity.
create function star_glow_private.beta_v03_can_play() returns boolean language sql stable security definer set search_path='' as $$select star_glow_private.beta_v03_member(auth.uid())$$;
revoke all on function star_glow_private.beta_v03_can_play() from public,anon,authenticated;
grant execute on function star_glow_private.beta_v03_can_play() to authenticated;
create policy beta_v03_private_read on storage.objects for select to authenticated using
 (bucket_id='beta-v03-gifts' and name in ('nebula-burst.mp4','neon-phantom.mp4') and (select star_glow_private.beta_v03_can_play()));
-- Restrictive guards ensure future permissive policies cannot accidentally expose this bucket.
create policy beta_v03_read_guard on storage.objects as restrictive for select to authenticated using
 (bucket_id<>'beta-v03-gifts' or (name in ('nebula-burst.mp4','neon-phantom.mp4') and (select star_glow_private.beta_v03_can_play())));
create policy beta_v03_anon_guard on storage.objects as restrictive for select to anon using (bucket_id<>'beta-v03-gifts');
create policy beta_v03_insert_guard on storage.objects as restrictive for insert to anon,authenticated with check (bucket_id<>'beta-v03-gifts');
create policy beta_v03_update_guard on storage.objects as restrictive for update to anon,authenticated using (bucket_id<>'beta-v03-gifts') with check (bucket_id<>'beta-v03-gifts');
create policy beta_v03_delete_guard on storage.objects as restrictive for delete to anon,authenticated using (bucket_id<>'beta-v03-gifts');
-- Other buckets remain untouched. The service role is never exposed to clients.
commit;
-- ACTIVATE only with explicit owner approval, in a separate transaction:
-- 1. Disable global temporary bonus (never alter existing balances): update star_glow_private.welcome_settings set enabled=false where singleton;
-- 2. Insert only owner-approved accounts into beta_v03_invites (outside public source; existing accounts require the follow-up migration).
-- 3. Confirm the exact permitted callback with the owner, then set auth_redirect_verified=true, approved daily_rule and enabled=true in beta_v03_config.
