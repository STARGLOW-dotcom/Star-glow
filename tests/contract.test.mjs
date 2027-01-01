import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync('index.html','utf8'),app=readFileSync('app.js','utf8'),sql=readFileSync('supabase/beta-v03-proposed.sql','utf8');
test('HTML references every literal application element',()=>{
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const m of app.matchAll(/(?:el|msg)\('([^']+)'/g))assert.ok(ids.includes(m[1]),'missing '+m[1]);
});
test('preview callback and separate persistent PKCE storage',()=>{
 assert.match(app,/redirectTo:callbackURL/);assert.match(app,/emailRedirectTo:callbackURL/);assert.match(app,/flowType:'pkce'/);
 assert.match(app,/storageKey:'star-glow-beta-v03-auth'/);assert.match(app,/PASSWORD_RECOVERY/);
 assert.match(readFileSync('app-config.js','utf8'),/https:\/\/star-glow-git-beta-v03-starglow\.vercel\.app\//);
});
test('beta writes use only scoped RPC, no frontend wallet writes',()=>{
 assert.doesNotMatch(app,/\.from\(['"]wallets['"]\)/);assert.match(app,/rpc\('send',\{/);assert.match(app,/rpc\('claim_daily'\)/);
 assert.match(app,/createSignedUrl\(officialPaths\.get\(giftId\),120\)/);
 assert.match(app,/betaReady = \(await rpc\('ready'\)\) === true/);
});
test('inactive staged migration isolates beta, verifies eligibility and records unique events',()=>{
 assert.match(sql,/enabled boolean not null default false/);assert.match(sql,/default 'ist_midnight'/);
 assert.match(sql,/u\.created_at>=i\.invited_at/);assert.match(sql,/u\.email_confirmed_at is not null/);
 assert.match(sql,/unique\(sender_id,request_id\)/);assert.match(sql,/unique\(user_id,kind,event_id,currency\)/);
 assert.match(sql,/for update/);assert.match(sql,/check\(stars>=0\)/);assert.match(sql,/on conflict do nothing/);
 assert.doesNotMatch(sql,/^\s*(update public\.wallets|delete from|truncate|drop table)/mi);
});
test('confirmed gift prices, reward tiers and both welcome credits retained',()=>{
 assert.match(sql,/'nebula-burst','Nebula Burst',50000,'nebula-burst\.mp4'/);
 assert.match(sql,/'neon-phantom','Neon Phantom',100000,'neon-phantom\.mp4'/);
 assert.match(sql,/10000000,10000000/);assert.match(sql,/roll<0\.90/);assert.match(sql,/roll<0\.99/);
 assert.match(sql,/bp:=10\+floor\(random\(\)\*4981\)/);assert.match(sql,/bp:=10000\+floor\(random\(\)\*5001\)/);
 assert.match(sql,/gold_coins=gold_coins\+50/);
});

test('approved enrollment and symmetric integer Charm ledger migration',()=>{
 const followup=readFileSync('supabase/beta-v03-authorized-enrollment-charms.sql','utf8');
 assert.match(followup,/i\.existing_user_id=s/);
 assert.match(followup,/case when legacy then 0 else 10000000 end/);
 assert.match(followup,/charm_score:=g\.coin_price\/charm_rate/);
 assert.match(followup,/stars=stars-g\.coin_price,charms=charms\+charm_score/);
 assert.match(followup,/stars=stars\+reward,charms=charms\+charm_score/);
 assert.match(followup,/sender_charms,recipient_charms/);
 assert.match(readFileSync('app-config.js','utf8'),/redirectVerified:true/);
});
