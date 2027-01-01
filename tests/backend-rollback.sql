-- Operator-only integration test. Run as database admin only when exactly the expected two authorized invitations exist, before users enroll. Rolls back all rows and balance effects; may advance the permanent user-number sequence. Never run from a client.
begin;
do $setup$
declare u uuid:=gen_random_uuid(); old uuid; inv text;
begin
 select email into inv from star_glow_private.beta_v03_invites where enabled and existing_user_id is null;
 select existing_user_id into old from star_glow_private.beta_v03_invites where enabled and existing_user_id is not null;
 if inv is null or old is null or exists(select 1 from auth.users where lower(email)=inv) then raise exception 'Expected approved test identities are not available'; end if;
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,aud,role)
 values(u,inv,clock_timestamp(),clock_timestamp(),clock_timestamp(),'{"provider":"email","providers":["email"]}','{"name":"Rollback beta test"}','authenticated','authenticated');
 perform set_config('sg_test.sender',u::text,true);
 perform set_config('sg_test.receiver',old::text,true);
 perform set_config('sg_test.recipient_number',(select user_number::text from public.profiles where id=old),true);
 perform set_config('sg_test.sender_number',(select user_number::text from public.profiles where id=u),true);
end $setup$;
set local role authenticated;
do $test$
declare a uuid:=current_setting('sg_test.sender')::uuid; b uuid:=current_setting('sg_test.receiver')::uuid; n bigint:=current_setting('sg_test.recipient_number')::bigint; sn bigint:=current_setting('sg_test.sender_number')::bigint; ar jsonb; br jsonb; b0 jsonb; t1 jsonb; t2 jsonb; t3 jsonb; rid uuid:=gen_random_uuid(); next_at timestamptz; caught boolean; total_reward bigint;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 if not public.beta_v03_ready() or not public.beta_v03_enroll() then raise exception 'New-user enrollment failed'; end if;
 ar:=public.beta_v03_state();
 if ar->'wallet'->>'stars'<>'10000000' or ar->'wallet'->>'gold_coins'<>'10000000' or jsonb_array_length(ar->'ledger')<>2 then raise exception 'Welcome amounts or ledger incorrect: %', ar->'wallet'; end if;
 if not public.beta_v03_enroll() or (public.beta_v03_state()->'wallet') is distinct from ar->'wallet' then raise exception 'Repeat enrollment changed balance'; end if;
 next_at:=public.beta_v03_claim_daily();
 if next_at<>((date_trunc('day',clock_timestamp() at time zone 'Asia/Kolkata')+interval '1 day') at time zone 'Asia/Kolkata') then raise exception 'Daily reset wrong'; end if;
 if public.beta_v03_state()->'wallet'->>'gold_coins'<>'10000050' then raise exception 'Daily credit wrong'; end if;
 caught:=false; begin perform public.beta_v03_claim_daily(); exception when others then if sqlerrm='Daily reward already claimed' then caught:=true; else raise; end if; end;
 if not caught then raise exception 'Duplicate daily accepted'; end if;
 if (select count(*) from storage.objects where bucket_id='beta-v03-gifts')<>2 then raise exception 'Authorized storage SELECT not available'; end if;
 caught:=false; begin update star_glow_private.beta_v03_members set stars=123 where user_id=a; exception when insufficient_privilege then caught:=true; end;
 if not caught then raise exception 'Direct beta balance update permitted'; end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 if not public.beta_v03_enroll() then raise exception 'Explicit existing enrollment failed'; end if;
 b0:=public.beta_v03_state();
 if b0->'wallet'->>'stars'<>'0' or b0->'wallet'->>'gold_coins'<>'0' then raise exception 'Unexpected existing beta starting balance'; end if;
 caught:=false; begin perform public.beta_v03_send(sn,'nebula-burst',gen_random_uuid()); exception when others then if sqlerrm='Insufficient balance' then caught:=true; else raise; end if; end;
 if not caught then raise exception 'Insufficient balance accepted'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 if public.beta_v03_find(n)->>'user_number'<>n::text then raise exception 'Recipient lookup failed'; end if;
 caught:=false; begin perform public.beta_v03_send(sn,'nebula-burst',gen_random_uuid()); exception when others then if sqlerrm='Invalid beta recipient' then caught:=true; else raise; end if; end;
 if not caught then raise exception 'Self recipient accepted'; end if;
 t1:=public.beta_v03_send(n,'nebula-burst',rid);
 t3:=public.beta_v03_send(n,'nebula-burst',rid);
 if t1 is distinct from t3 then raise exception 'Idempotency mismatch'; end if;
 caught:=false; begin perform public.beta_v03_send(n,'neon-phantom',rid); exception when others then if sqlerrm='Request mismatch' then caught:=true; else raise; end if; end;
 if not caught then raise exception 'Reused request for other gift accepted'; end if;
 t2:=public.beta_v03_send(n,'neon-phantom',gen_random_uuid());
 if (t1->>'coins_spent')::bigint<>50000 or (t2->>'coins_spent')::bigint<>100000 or (t1->>'coins_rewarded')::bigint not between 50 and 75000 or (t2->>'coins_rewarded')::bigint not between 100 and 150000 or t1->>'currency'<>'stars' or t2->>'currency'<>'stars' then raise exception 'Price or reward incorrect'; end if;
 if (t1->>'sender_charms')::bigint<>10000 or (t1->>'recipient_charms')::bigint<>10000 or (t2->>'sender_charms')::bigint<>20000 or (t2->>'recipient_charms')::bigint<>20000 then raise exception 'Incorrect charm score'; end if;
 ar:=public.beta_v03_state();
 if ar->'wallet'->>'stars'<>'9850000' or ar->'wallet'->>'charms'<>'30000' or jsonb_array_length(ar->'history')<>2 or jsonb_array_length(ar->'ledger')<>7 then raise exception 'Sender accounting mismatch %',ar->'wallet'; end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 br:=public.beta_v03_state(); total_reward:=(t1->>'coins_rewarded')::bigint+(t2->>'coins_rewarded')::bigint;
 if (br->'wallet'->>'stars')::bigint<>total_reward or br->'wallet'->>'charms'<>'30000' or jsonb_array_length(br->'history')<>2 or jsonb_array_length(br->'wall')<>2 or jsonb_array_length(br->'ledger')<>4 then raise exception 'Receiver accounting mismatch %',br->'wallet'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('request.jwt.claim.sub'),'role','authenticated')::text,true);
 if public.beta_v03_enroll() or (select count(*) from storage.objects where bucket_id='beta-v03-gifts')<>0 then raise exception 'Unauthorized identity admitted'; end if;
 caught:=false; begin perform public.beta_v03_state(); exception when insufficient_privilege then caught:=true; end;
 if not caught then raise exception 'Unauthorized wallet read'; end if;
 perform set_config('sg_test.result',jsonb_build_object('passed',true,'welcome_stars',10000000,'welcome_gold',10000000,'daily_gold',50,'next_claim_ist',next_at at time zone 'Asia/Kolkata','nebula_reward',t1->>'coins_rewarded','neon_reward',t2->>'coins_rewarded','sender_stars',ar->'wallet'->>'stars','both_charms',30000,'receiver_total',total_reward,'history_and_wall','pass','duplicate_and_insufficient','pass','authorized_storage_read','pass','unauthorized_storage_and_wallet','pass')::text,true);
end $test$;
reset role;
select current_setting('sg_test.result')::jsonb as rollback_test_result;
rollback;
