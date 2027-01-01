// Browser test fixture only. Never bundled or deployed.
(() => {
 const user={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',email:'fixture@example.invalid',email_confirmed_at:'2027-01-01T00:00:00Z'};
 const recipient={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',display_name:'Fixture recipient',user_number:'102'};
 const catalog=[{id:'nebula-burst',name:'Nebula Burst',coin_price:50000,currency:'stars'},{id:'neon-phantom',name:'Neon Phantom',coin_price:100000,currency:'stars'}];
 const f=window.__fixture={ready:true,enrolled:true,session:null,authCalls:[],rpcCalls:[],videoCalls:[],wallet:{stars:10000000,gold_coins:10000000,charms:0},history:[],ledger:[],next:null,profile:{user_number:'101',display_name:'Fixture sender',avatar:null},failSend:false};
 let callback;
 const result=data=>({data,error:null});const fail=(message,code='P0001')=>({data:null,error:{message,code}});
 const emit=(event,session)=>{f.session=session;callback?.(event,session);};
 f.receive=()=>{f.wallet.stars+=2000;f.wallet.charms+=10000;f.history.unshift({id:crypto.randomUUID(),sender_id:recipient.id,recipient_id:user.id,gift_id:'nebula-burst',gift_name:'Nebula Burst',sender_name:recipient.display_name,recipient_name:f.profile.display_name,coins_spent:50000,coins_rewarded:2000,sender_charms:10000,recipient_charms:10000,currency:'stars',created_at:new Date().toISOString()});};
 f.recover=()=>emit('PASSWORD_RECOVERY',{user});
 const auth={
 onAuthStateChange(fn){callback=fn;setTimeout(()=>fn('INITIAL_SESSION',f.session),0);return {data:{subscription:{unsubscribe(){}}}};},
 async getSession(){return result({session:f.session});},
 async getUser(){return result({user:f.session?.user});},
 async signInWithPassword(args){f.authCalls.push(['login',args.email]);emit('SIGNED_IN',{user});return result({session:f.session});},
 async signUp(args){f.authCalls.push(['signup',args.options.emailRedirectTo]);return result({session:null});},
 async signInWithOAuth(args){f.authCalls.push(['google',args.options.redirectTo]);return result({url:'https://xaxwrdfpxwhbrbajpjyj.supabase.co/auth/v1/authorize?provider=google'});},
 async resetPasswordForEmail(email,options){f.authCalls.push(['recover',options.redirectTo]);return result({});},
 async updateUser(){f.authCalls.push(['update']);return result({user});},
 async signOut(){emit('SIGNED_OUT',null);return result({});}};
 window.supabase={createClient(){return {
  auth,from(){return {select(){return {eq(){return {maybeSingle:async()=>result({display_name:f.profile.display_name,user_number:f.profile.user_number})}}}}};},
  async rpc(name,args){f.rpcCalls.push([name,args]);switch(name){
   case 'beta_v03_ready': return result(f.ready);
   case 'beta_v03_enroll': return result(f.enrolled);
   case 'beta_v03_state': return result({profile:f.profile,wallet:f.wallet,server_now:new Date().toISOString(),next_claim_at:f.next,catalog,history:f.history,wall:f.history.filter(r=>r.recipient_id===user.id).map(r=>({gift_id:r.gift_id,gift_name:r.gift_name,sender_name:r.sender_name,quantity:1,gift_value:r.coins_spent,last_received:r.created_at})),ledger:f.ledger});
   case 'beta_v03_find':return result(args.p_number==='102'?{user_number:'102',display_name:recipient.display_name}:null);
   case 'beta_v03_claim_daily': if(f.next)return fail('Daily reward already claimed');f.next=new Date(Date.now()+3600000).toISOString();f.wallet.gold_coins+=50;f.ledger.unshift({kind:'daily',delta:50,currency:'gold_coins',created_at:new Date().toISOString()});return result(f.next);
   case 'beta_v03_profile': f.profile.display_name=args.p_name;f.profile.avatar=args.p_avatar;return result(null);
   case 'beta_v03_send': {
     if(f.failSend)return fail('Insufficient balance');
     const match=f.history.find(x=>x.request_id===args.p_request);if(match)return result(match);
     const g=catalog.find(x=>x.id===args.p_gift);f.wallet.stars-=g.coin_price;f.wallet.charms+=g.coin_price/5;
     const row={id:crypto.randomUUID(),request_id:args.p_request,sender_id:user.id,recipient_id:recipient.id,gift_id:g.id,gift_name:g.name,sender_name:f.profile.display_name,recipient_name:recipient.display_name,coins_spent:g.coin_price,coins_rewarded:100,sender_charms:g.coin_price/5,recipient_charms:g.coin_price/5,currency:'stars',created_at:new Date().toISOString()};f.history.unshift(row);return result(row);
   }
   default:return fail('not implemented');
  }},
  storage:{from(bucket){return {async createSignedUrl(path,expiry){f.videoCalls.push([bucket,path,expiry]);return result({signedUrl:'https://xaxwrdfpxwhbrbajpjyj.supabase.co/storage/v1/object/sign/beta-v03-gifts/'+path+'?token=fixture'});}}}}
 };}};
})();
