-- Owner-approved follow-up to beta_v03-proposed.sql.
-- Explicitly attached existing accounts may enroll without a duplicate welcome award.
-- No existing shared balance or user row is changed. Real email allowlisting is outside source.
begin;
alter table star_glow_private.beta_v03_invites add column existing_user_id uuid unique references public.profiles(id) on delete restrict;
alter table star_glow_private.beta_v03_gifts add column sender_charms bigint not null default 0 check(sender_charms>=0),
 add column recipient_charms bigint not null default 0 check(recipient_charms>=0);
create or replace function star_glow_private.beta_v03_enroll() returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid:=auth.uid(); e text; n text; legacy boolean; inserted uuid;
begin
 if s is null or not star_glow_private.beta_v03_ready() then return false; end if;
 if star_glow_private.beta_v03_member(s) then return true; end if;
 select i.email,p.display_name,(i.existing_user_id is not null) into e,n,legacy from auth.users u join star_glow_private.beta_v03_invites i on lower(u.email)=i.email
 join public.profiles p on p.id=u.id
 where u.id=s and i.enabled and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and ((i.existing_user_id=s) or (i.existing_user_id is null and u.created_at>=i.invited_at
 and not exists(select 1 from star_glow_private.welcome_awards a where a.user_id=s)))
 for share of i;
 if not found then return false; end if;
 insert into star_glow_private.beta_v03_members(user_id,invite_email,display_name,stars,gold_coins)
 values(s,e,n,case when legacy then 0 else 10000000 end,case when legacy then 0 else 10000000 end) on conflict do nothing returning user_id into inserted;
 if inserted is not null and not legacy then
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta) values
 (s,'welcome',s,'stars',10000000),(s,'welcome',s,'gold_coins',10000000);
 end if;
 return star_glow_private.beta_v03_member(s);
end $$;
create or replace function star_glow_private.beta_v03_send(p_number bigint,p_gift text,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s uuid:=star_glow_private.beta_v03_require(); r uuid; g star_glow_private.beta_v03_catalog; a star_glow_private.beta_v03_members; b star_glow_private.beta_v03_members; t star_glow_private.beta_v03_gifts; roll double precision; bp integer; tier text; reward bigint; charm_rate bigint; charm_score bigint;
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
 -- Award the same whole-number score to both parties using the approved currency rate.
 -- This is an independent score credit, never an automatic conversion/debit of balances.
 select coins_per_charm into charm_rate from public.charm_conversion_rates where currency=g.currency for share;
 if charm_rate is null or charm_rate<=0 then raise exception 'Charm rate unavailable'; end if;
 charm_score:=g.coin_price/charm_rate;
 update star_glow_private.beta_v03_members set stars=stars-g.coin_price,charms=charms+charm_score where user_id=s;
 update star_glow_private.beta_v03_members set stars=stars+reward,charms=charms+charm_score where user_id=r;
 insert into star_glow_private.beta_v03_gifts(sender_id,recipient_id,gift_id,request_id,sender_name,recipient_name,gift_name,currency,coins_spent,coins_rewarded,reward_tier,reward_basis_points,sender_charms,recipient_charms)
 values(s,r,g.id,p_request,a.display_name,b.display_name,g.name,g.currency,g.coin_price,reward,tier,bp,charm_score,charm_score) returning * into t;
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta) values(s,'gift_sent',t.id,g.currency,-g.coin_price),(r,'gift_received',t.id,g.currency,reward);
 if charm_score>0 then
 insert into star_glow_private.beta_v03_ledger(user_id,kind,event_id,currency,delta)
 values(s,'gift_sent',t.id,'charms',charm_score),(r,'gift_received',t.id,'charms',charm_score);
 end if;
 return to_jsonb(t);
end $$;
commit;
