(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const msg = (id, value) => { el(id).textContent = value; };
  const fmt = value => {
    try { if ((typeof value === 'number' && Number.isSafeInteger(value)) || (typeof value === 'string' && /^-?\d+$/.test(value))) return BigInt(value).toLocaleString('en-IN'); } catch {}
    return '—';
  };
  const date = value => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
  const config = window.STAR_GLOW_CONFIG;
  if (!config) { msg('auth-status','Application configuration unavailable.'); return; }
  const canonical = location.origin === new URL(config.preview).origin;
  const callbackURL = config.preview;
  const redirectVerified = config.redirectVerified === true;
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const callbackError = query.has('error') || fragment.has('error');
  const callbackCode = query.has('code');
  let activeUser = null, generation = 0, busy = false, authReady = false, betaReady = false;
  let signingOut = false, recoveryMode = sessionStorage.getItem('sg-recovery') === '1', authEvent = 0;
  let betaMember = false, state = null, refreshing = false, refreshAgain = false, refreshTimer = null, clockTimer = null;
  let serverOffset = 0, serverAt = 0, recipient = null, lookupTicket = 0, pendingGift = null, sending = false;
  let avatar = null, profileDirty = false, avatarTicket = 0, clockAvailable = false;
  let stream = null, roomGeneration = 0, playbackTicket = 0, playing = null, playbackQueue = [];
  let seen = new Set(), baseline = false, catalogKey = '', media = new Map();
  const isCurrent = (id, ticket) => activeUser === id && generation === ticket;
  function permissions() {
    el('login').disabled = busy || !authReady;
    el('forgot').disabled = busy || !authReady || !canonical || !redirectVerified;
    ['google','signup'].forEach(id => { el(id).disabled = busy || !authReady || !betaReady || !canonical || !redirectVerified; });
  }
  function setBusy(on) { busy = on; permissions(); }
  if (!window.supabase || !config) { msg('auth-status','Secure authentication library failed to load. Refresh to try again.'); return; }
  const db = window.supabase.createClient(config.url, config.key, { auth: { flowType:'pkce',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true,storageKey:'star-glow-beta-v03-auth' } });
  async function rpc(name, args = {}) {
    const {data,error} = await db.rpc('beta_v03_'+name,args);
    if (error) throw error;
    return data;
  }
  const readable = error => {
    const message = String(error?.message || '');
    return /Insufficient balance|Invalid beta recipient|Gift unavailable|Request mismatch|Daily reward already claimed|Beta account not authorized|Invalid nickname|Daily reset not configured/.test(message) ? message : 'Could not complete the request. Please try again.';
  };
  async function readiness() {
    try { betaReady = (await rpc('ready')) === true; } catch { betaReady = false; }
    permissions();
    return betaReady;
  }
  function stopRoom() {
    roomGeneration++;
    if(stream) stream.getTracks().forEach(track=>track.stop());
    stream=null;
    el('room').replaceChildren();
  }
  function clearPlayer() {
    playbackTicket++;
    const v=el('gift-video');v.pause();v.removeAttribute('src');v.load();
    if(el('player').open) el('player').close();
    playing=null;
  }
  function clearBeta() {
    betaMember=false;state=null;recipient=null;pendingGift=null;lookupTicket++;avatarTicket++;
    catalogKey='';renderHistory.key='';media.clear();seen.clear();baseline=false;profileDirty=false;avatar=null;
    playbackQueue=[];clearPlayer();
    if(el('confirm-gift').open) el('confirm-gift').close();
    el('economy').hidden=true;el('profile-form').hidden=true;
    ['giftcatalog','giftwall','received-history','sent-history','ledger'].forEach(id=>el(id).replaceChildren());
    ['balance-stars','balance-gold','balance-charms'].forEach(id=>msg(id,'—'));
    ['wallet-status','gift-status','recipient-status','profile-status','daily-status'].forEach(id=>msg(id,''));
    el('avatar-photo').hidden=true;el('avatar-photo').removeAttribute('src');el('avatar-letter').hidden=false;
    el('recipient-number').value='';el('nickname').value='';el('avatar-file').value='';
    el('daily-claim').disabled=true;clockAvailable=false;
    clearInterval(refreshTimer);clearInterval(clockTimer);refreshTimer=null;clockTimer=null;
  }
  function hideAccount() {
    activeUser=null;clearBeta();stopRoom();
    el('app').hidden=true;el('entry').hidden=false;el('recovery').hidden=true;el('beta-lock').hidden=true;
    ['account-email','user-number','welcome'].forEach(id=>msg(id,''));
  }
  function showLock(message) {
    clearBeta();el('beta-lock').hidden=false;msg('beta-lock-message',message);
    document.querySelectorAll('nav a[href="#walletpanel"],nav a[href="#daily"],nav a[href="#store"]').forEach(a=>{a.hidden=true;});
  }
  function showAvatar(url,name) {
    const valid = typeof url==='string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
    el('avatar-photo').hidden=!valid;el('avatar-letter').hidden=valid;
    if(valid) el('avatar-photo').src=url; else {el('avatar-photo').removeAttribute('src');msg('avatar-letter',name?.[0]?.toUpperCase()||'✦');}
  }
  function showRecovery() {
    clearBeta();stopRoom();el('app').hidden=true;el('entry').hidden=true;el('recovery').hidden=false;
    msg('recovery-status','Choose a new password.');el('new-password').value='';
  }
  async function configureAccount(user,ticket) {
    if (!isCurrent(user.id,ticket)) return;
    el('app').hidden=false;el('entry').hidden=true;el('recovery').hidden=true;
    msg('account-email',user.email || 'Verified account');
    msg('welcome','Welcome to Star Glow');
    showLock('Checking beta membership…');
    const profile=await db.from('profiles').select('display_name,user_number').eq('id',user.id).maybeSingle();
    if(!isCurrent(user.id,ticket)) return;
    if(profile.data){msg('welcome',profile.data.display_name);msg('user-number','Star Glow ID: SG-'+profile.data.user_number);showAvatar(null,profile.data.display_name);}
    if(!await readiness()){
      if(isCurrent(user.id,ticket))showLock('The isolated beta economy is not active. No shared balances, rewards, gifts or private media will be accessed here.');
      return;
    }
    try {
      const allowed=await rpc('enroll');
      if(!isCurrent(user.id,ticket))return;
      if(allowed!==true){showLock('This account is not enrolled in Beta v0.3. Contact the project owner for authorized access.');return;}
      betaMember=true;el('beta-lock').hidden=true;el('economy').hidden=false;el('profile-form').hidden=false;
      document.querySelectorAll('nav a').forEach(a=>a.hidden=false);
      await refresh();
      if(isCurrent(user.id,ticket)&&betaMember){refreshTimer=setInterval(()=>{if(!document.hidden)refresh();},8000);clockTimer=setInterval(updateDaily,1000);}
    }catch{if(isCurrent(user.id,ticket))showLock('Beta access could not be verified. Try again; no coins were changed.');}
  }
  async function syncSession(session,ticket) {
    if(ticket!==generation||signingOut)return;
    if(!session){
      hideAccount();authReady=true;setBusy(false);await readiness();
      if(ticket!==generation)return;
      if(callbackError||callbackCode){msg('auth-status','Sign-in callback failed. Use the Beta v0.3 preview and check Supabase redirect authorization.');history.replaceState(null,'',location.pathname);}
      else if(!canonical)msg('auth-status','For Google sign-in, registration and password recovery, open the official Beta v0.3 preview.');
      else if(!redirectVerified)msg('auth-status','Existing accounts can sign in. Google, registration and recovery are locked until the Beta v0.3 redirect URL is authorized.');
      else if(!betaReady)msg('auth-status','Existing accounts can sign in. New registration and Google sign-in are locked until the isolated beta backend is activated.');
      else msg('auth-status','Sign in with your authorized beta account.');
      return;
    }
    try {
      const {data,error}=await db.auth.getUser();
      if(ticket!==generation||signingOut)return;
      const user=data?.user;
      if(error||!user||user.id!==session.user.id||!user.email_confirmed_at||user.is_anonymous){
        hideAccount();authReady=true;setBusy(false);msg('auth-status','Verify your email or sign in again.');return;
      }
      const same=activeUser===user.id;
      activeUser=user.id;authReady=true;setBusy(false);el('password').value='';
      if(callbackCode||callbackError||fragment.has('access_token'))history.replaceState(null,'',location.pathname);
      if(recoveryMode){showRecovery();return;}
      if(same&&betaMember){await refresh();return;}
      await configureAccount(user,ticket);
    }catch{if(ticket===generation){hideAccount();authReady=true;setBusy(false);msg('auth-status','Could not verify your session. Please sign in again.');}}
  }
  function queueSession(session,event) {
    if(signingOut)return;
    if(event==='PASSWORD_RECOVERY'){recoveryMode=true;sessionStorage.setItem('sg-recovery','1');}
    if(event==='SIGNED_OUT'){recoveryMode=false;sessionStorage.removeItem('sg-recovery');}
    const ticket=++generation;
    if(!session||activeUser!==session.user?.id)hideAccount();
    setTimeout(()=>syncSession(session,ticket),0);
  }
  db.auth.onAuthStateChange((event,session)=>{authEvent++;queueSession(session,event);});
  async function authAction(action) {
    if(busy||!authReady)return;
    if(['google','signup'].includes(action)&&(!betaReady||!canonical||!redirectVerified))return;
    if(action==='forgot'&&(!canonical||!redirectVerified))return;
    setBusy(true);msg('auth-status','Connecting securely…');
    try {
      if(['google','signup'].includes(action)&&!await readiness()){msg('auth-status','New beta registration is locked until the isolated backend is active.');return;}
      if(action==='google'){
        const {data,error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:callbackURL,skipBrowserRedirect:true}});
        if(error||!data?.url)throw error||Error('No authorization URL');
        const url=new URL(data.url);
        if(url.origin!==new URL(config.url).origin)throw Error('Invalid authorization URL');
        location.assign(url.href);return;
      }
      const email=el('email').value.trim(),password=el('password').value;
      if(action==='forgot'){
        if(!el('email').reportValidity())return;
        const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:callbackURL});
        if(error)throw error;
        msg('auth-status','If an account exists, a recovery email has been requested. Open the link in this browser.');return;
      }
      if(!el('auth-form').reportValidity())return;
      if(action==='signup'&&password.length<8){msg('auth-status','Choose a password with at least 8 characters.');return;}
      const result=action==='signup'?await db.auth.signUp({email,password,options:{emailRedirectTo:callbackURL}}):await db.auth.signInWithPassword({email,password});
      if(result.error)throw result.error;
      if(!result.data.session){msg('auth-status','Check your email to verify the account. Open the link in this browser.');}
    }catch{msg('auth-status',action==='login'?'Sign-in failed. Check your credentials and email verification.':action==='forgot'?'Recovery could not be requested. Check your email and try later.':'Could not start sign-in or registration. Try again later.');}
    finally{setBusy(false);}
  }
  async function signOut(){
    if(signingOut)return;
    signingOut=true;++generation;hideAccount();setBusy(true);msg('auth-status','Signing out…');
    try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;recoveryMode=false;sessionStorage.removeItem('sg-recovery');el('retry-logout').hidden=true;setBusy(false);msg('auth-status','Signed out.');}
    catch{el('retry-logout').hidden=false;msg('auth-status','Sign-out could not be confirmed. Retry sign-out to protect your account.');}
    finally{signingOut=false;}
  }
  el('google').addEventListener('click',()=>authAction('google'));
  el('signup').addEventListener('click',()=>authAction('signup'));
  el('forgot').addEventListener('click',()=>authAction('forgot'));
  el('auth-form').addEventListener('submit',e=>{e.preventDefault();authAction('login');});
  ['logout','retry-logout','cancel-reset'].forEach(id=>el(id).addEventListener('click',signOut));
  el('recovery-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!activeUser||!recoveryMode)return;el('reset-password').disabled=true;
    try{const password=el('new-password').value;if(password.length<8)throw Error('Invalid password');
      const {error}=await db.auth.updateUser({password});if(error)throw error;
      recoveryMode=false;sessionStorage.removeItem('sg-recovery');el('new-password').value='';await signOut();msg('auth-status','Password updated. Sign in using your new password.');
    }catch{msg('recovery-status','Could not update password. Request a fresh recovery link if needed.');}
    finally{el('reset-password').disabled=false;}
  });
  el('retry-beta').addEventListener('click',async()=>{if(!activeUser)return;const {data}=await db.auth.getSession();queueSession(data.session,'RETRY');});
  const officialPaths=new Map([['nebula-burst','nebula-burst.mp4'],['neon-phantom','neon-phantom.mp4']]);
  async function signed(giftId,force=false){
    if(!betaMember||!officialPaths.has(giftId))throw Error('Media access unavailable');
    const id=activeUser,ticket=generation,cached=media.get(giftId);
    if(!force&&cached&&cached.expiry>Date.now())return cached.url;
    const {data,error}=await db.storage.from('beta-v03-gifts').createSignedUrl(officialPaths.get(giftId),120);
    if(error||!data?.signedUrl||!isCurrent(id,ticket)||!betaMember)throw Error('Media unavailable');
    const url=new URL(data.signedUrl);
    if(url.origin!==new URL(config.url).origin)throw Error('Invalid media origin');
    media.set(giftId,{url:url.href,expiry:Date.now()+90000});return url.href;
  }
  function thumb(giftId,label) {
    const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='metadata';v.setAttribute('aria-label',label);
    signed(giftId).then(url=>{if(v.isConnected)v.src=url+'#t=0.5';}).catch(()=>{v.hidden=true;});
    return v;
  }
  function item(list,title,detail,extra) {
    const li=document.createElement('li'),strong=document.createElement('strong'),small=document.createElement('small');
    strong.textContent=title;small.textContent=detail;if(extra)li.append(extra);li.append(strong,small);list.append(li);return li;
  }
  function empty(list,message){if(!list.children.length)item(list,message,'');}
  function renderCatalog(catalog){
    const key=JSON.stringify(catalog);
    if(key===catalogKey)return;catalogKey=key;
    const list=el('giftcatalog');list.replaceChildren();
    for(const g of catalog){
      if(!officialPaths.has(g.id))continue;
      const card=document.createElement('div');card.className='gift-card';
      const title=document.createElement('strong');title.textContent=g.name;
      const price=document.createElement('small');price.textContent=fmt(g.coin_price)+' Star Coins';
      const button=document.createElement('button');button.className='primary';button.textContent='Select gift';button.dataset.gift=g.id;
      button.addEventListener('click',()=>confirmGift(g));card.append(thumb(g.id,g.name),title,price,button);list.append(card);
    }
    if(!list.children.length)msg('gift-status','No approved beta gifts are available.');
    updateGiftButtons();
  }
  function updateGiftButtons(){document.querySelectorAll('[data-gift]').forEach(b=>b.disabled=!recipient||sending||!betaMember);}
  function renderHistory(rows,wall,ledger){
    const sent=el('sent-history'),received=el('received-history'),wallEl=el('giftwall'),ledgerEl=el('ledger');
    // Re-render only changed server results, avoiding repeated media fetches on polling.
    const k=JSON.stringify([rows,wall,ledger]);if(k===renderHistory.key)return;renderHistory.key=k;
    [sent,received,wallEl,ledgerEl].forEach(x=>x.replaceChildren());
    for(const row of rows){
      const outgoing=row.sender_id===activeUser;
      const li=item(outgoing?sent:received,row.gift_name,
        (outgoing?'To '+row.recipient_name:'From '+row.sender_name)+' · '+fmt(row.coins_spent)+' Star Coins · Receiver reward '+fmt(row.coins_rewarded)+' · +'+fmt(outgoing?row.sender_charms:row.recipient_charms)+' Charms · '+date(row.created_at),thumb(row.gift_id,row.gift_name));
      const replay=document.createElement('button');replay.textContent='Replay';replay.className='quiet';replay.addEventListener('click',()=>playGift(row,true));li.append(replay);
    }
    for(const w of wall)item(wallEl,w.gift_name+' × '+fmt(w.quantity),'From '+w.sender_name+' · '+fmt(w.gift_value)+' Star Coins total · '+date(w.last_received),thumb(w.gift_id,w.gift_name));
    for(const l of ledger){const titles={welcome:'Welcome bonus',daily:'Daily reward',gift_sent:'Gift sent',gift_received:'Gift received'};item(ledgerEl,titles[l.kind]||l.kind,(Number(l.delta)>0?'+':'')+fmt(l.delta)+' '+({stars:'Star Coins',gold_coins:'Gold Coins',charms:'Charms'}[l.currency]||l.currency)+' · '+date(l.created_at));}
    empty(sent,'No sent gifts yet');empty(received,'No received gifts yet');empty(wallEl,'No gifts received yet');empty(ledgerEl,'No wallet transactions yet');
  }
  function updateDaily(){
    if(!betaMember||!state||!clockAvailable){el('daily-claim').disabled=true;return;}
    const remaining=Math.max(0,new Date(state.next_claim_at||0).getTime()-(serverOffset+(performance.now()-serverAt)));
    const h=Math.floor(remaining/3600000),m=Math.floor(remaining%3600000/60000),s=Math.floor(remaining%60000/1000);
    msg('daily-status',remaining?'Claimed · Next claim in '+[h,m,s].map(n=>String(n).padStart(2,'0')).join(':'):'Available to claim');
    el('daily-claim').disabled=remaining>0||el('daily-claim').dataset.busy==='1';
  }
  async function refresh(){
    if(!betaMember)return;if(refreshing){refreshAgain=true;return;}refreshing=true;
    const id=activeUser,ticket=generation;el('refresh-wallet').disabled=true;
    try{
      const next=await rpc('state');
      if(!isCurrent(id,ticket)||!betaMember)return;
      if(!next||!next.profile||!next.wallet)throw Error('Wallet unavailable');
      state=next;serverOffset=new Date(next.server_now).getTime();serverAt=performance.now();clockAvailable=true;
      msg('welcome',next.profile.display_name);msg('user-number','Star Glow ID: SG-'+next.profile.user_number);
      if(!profileDirty){avatar=next.profile.avatar;el('nickname').value=next.profile.display_name;showAvatar(avatar,next.profile.display_name);}
      ['stars','gold_coins','charms'].forEach((key,i)=>msg(['balance-stars','balance-gold','balance-charms'][i],fmt(next.wallet[key])));
      msg('wallet-status','Synced from the isolated beta wallet.');
      renderCatalog(next.catalog||[]);renderHistory(next.history||[],next.wall||[],next.ledger||[]);
      for(const row of [...(next.history||[])].reverse()){
        if(!seen.has(row.id)){seen.add(row.id);if(baseline&&row.recipient_id===id)playbackQueue.push(row);}
      }
      baseline=true;nextPlayback();updateDaily();
    }catch(error){if(isCurrent(id,ticket)){if(error?.code==='42501'){showLock('Beta access has been revoked.');return;}clockAvailable=false;el('daily-claim').disabled=true;msg('wallet-status','Could not refresh your wallet. Balances may be out of date.');}}
    finally{refreshing=false;if(isCurrent(id,ticket))el('refresh-wallet').disabled=false;if(refreshAgain){refreshAgain=false;setTimeout(refresh,0);}}
  }
  el('refresh-wallet').addEventListener('click',refresh);
  el('daily-claim').addEventListener('click',async()=>{
    if(!betaMember||el('daily-claim').disabled)return;
    const id=activeUser,ticket=generation;el('daily-claim').dataset.busy='1';el('daily-claim').disabled=true;
    try{const next=await rpc('claim_daily');if(isCurrent(id,ticket)){state.next_claim_at=next;msg('wallet-status','50 Gold Coins awarded.');}}
    catch(error){if(isCurrent(id,ticket))msg('wallet-status',readable(error));}
    finally{el('daily-claim').dataset.busy='0';if(isCurrent(id,ticket)){await refresh();updateDaily();}}
  });
  function normalizedNumber(value){const str=value.trim().replace(/^SG-/i,'');return /^\d{1,18}$/.test(str)&&BigInt(str)>0n?str:null;}
  el('recipient-number').addEventListener('input',()=>{recipient=null;lookupTicket++;msg('recipient-status','');updateGiftButtons();});
  el('recipient-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!betaMember)return;
    const n=normalizedNumber(el('recipient-number').value),id=activeUser,ticket=generation,lookup=++lookupTicket;
    recipient=null;updateGiftButtons();
    if(!n){msg('recipient-status','Enter a valid numeric Star Glow ID.');return;}
    el('find-recipient').disabled=true;msg('recipient-status','Finding recipient…');
    try{const found=await rpc('find',{p_number:n});if(!isCurrent(id,ticket)||lookup!==lookupTicket)return;recipient=found;msg('recipient-status',found?found.display_name+' · SG-'+found.user_number:'No eligible beta recipient found.');}
    catch(error){if(isCurrent(id,ticket)&&lookup===lookupTicket)msg('recipient-status',readable(error));}
    finally{if(isCurrent(id,ticket)){el('find-recipient').disabled=false;updateGiftButtons();}}
  });
  function confirmGift(g){
    if(!recipient||!betaMember||sending)return;
    // One ID for this confirmation, including retries following ambiguous network errors.
    const pendingKey='sg-pending-gift:'+activeUser;
    let saved=null;try{saved=JSON.parse(sessionStorage.getItem(pendingKey)||'null');}catch{}
    if(saved&&(saved.gift!==g.id||saved.recipient!==recipient.user_number)){msg('gift-status','A previous gift has an unresolved result. Select that same gift and recipient to retry safely.');return;}
    pendingGift={gift:g,recipient:{...recipient},request:saved?.request||crypto.randomUUID()};
    msg('confirm-text','Send '+g.name+' to '+recipient.display_name+' for '+fmt(g.coin_price)+' Star Coins?');
    msg('confirm-status','');el('send-confirmed').disabled=false;el('confirm-gift').showModal();
  }
  el('confirm-gift').addEventListener('cancel',e=>{if(sending){e.preventDefault();return;}pendingGift=null;});
  el('cancel-gift').addEventListener('click',()=>{if(!sending){pendingGift=null;el('confirm-gift').close();}});
  el('send-confirmed').addEventListener('click',async()=>{
    if(!betaMember||!pendingGift||sending)return;
    const p=pendingGift,id=activeUser,ticket=generation; sending=true;const pendingKey='sg-pending-gift:'+id;sessionStorage.setItem(pendingKey,JSON.stringify({gift:p.gift.id,recipient:p.recipient.user_number,request:p.request}));el('send-confirmed').disabled=true;
    el('cancel-gift').disabled=true;msg('confirm-status','Sending securely…');updateGiftButtons();
    try{
      const row=await rpc('send',{p_number:p.recipient.user_number,p_gift:p.gift.id,p_request:p.request});
      if(!isCurrent(id,ticket)||!betaMember)return;
      if(!row||row.request_id!==p.request||row.sender_id!==id)throw Error('Transaction not confirmed');
      sessionStorage.removeItem(pendingKey);pendingGift=null;el('confirm-gift').close();msg('gift-status','Gift sent successfully. Receiver reward: '+fmt(row.coins_rewarded)+' Star Coins. You earned '+fmt(row.sender_charms)+' Charms.');
      if(!seen.has(row.id)){seen.add(row.id);playGift(row);}
      await refresh();
    }catch(error){if(isCurrent(id,ticket)){
      // A database rejection is definitive; an uncertain transport outcome preserves the ID.
      if(error?.code && /^(P0001|42501|22\d\d\d)$/.test(error.code))sessionStorage.removeItem(pendingKey);
      msg('confirm-status',readable(error)+' Retry uses the same transaction ID.');
    }}
    finally{sending=false;el('send-confirmed').disabled=false;el('cancel-gift').disabled=false;updateGiftButtons();}
  });
  async function playGift(row,replay=false){
    if(!betaMember||!row||![row.sender_id,row.recipient_id].includes(activeUser))return;
    if(playing&&!replay){playbackQueue.push(row);return;}
    const id=activeUser,ticket=generation;clearPlayer();playing=row;const run=++playbackTicket;
    msg('player-name',row.gift_name);msg('player-people',row.sender_name+' → '+row.recipient_name);
    msg('player-status','Loading private animation…');el('player').showModal();
    try{
      const url=await signed(row.gift_id,true);
      if(!isCurrent(id,ticket)||run!==playbackTicket)return;
      const video=el('gift-video');video.src=url;video.muted=true;msg('player-mute','Unmute');
      try{await video.play();if(run===playbackTicket)msg('player-status','');}
      catch{if(run===playbackTicket)msg('player-status','Tap play to start the animation.');}
    }catch{if(run===playbackTicket)msg('player-status','Private animation unavailable. The gift transaction is still recorded. Replay to retry.');}
  }
  function nextPlayback(){if(!playing&&playbackQueue.length)playGift(playbackQueue.shift());}
  el('gift-video').addEventListener('ended',()=>msg('player-status','Animation finished. Replay is free.'));
  el('gift-video').addEventListener('error',()=>{if(playing)msg('player-status','Playback failed. Use Replay to request a fresh private URL.');});
  el('player-close').addEventListener('click',()=>{clearPlayer();nextPlayback();});
  el('player').addEventListener('cancel',e=>{e.preventDefault();clearPlayer();nextPlayback();});
  el('player-mute').addEventListener('click',()=>{const v=el('gift-video');v.muted=!v.muted;msg('player-mute',v.muted?'Unmute':'Mute');});
  el('player-fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(el('gift-video').requestFullscreen)await el('gift-video').requestFullscreen();else if(el('gift-video').webkitEnterFullscreen)el('gift-video').webkitEnterFullscreen();}catch{msg('player-status','Native fullscreen is unavailable; the animation is already displayed edge-to-edge.');}});
  el('player-replay').addEventListener('click',()=>{if(playing)playGift(playing,true);});
  el('nickname').addEventListener('input',()=>{profileDirty=true;});
  el('remove-avatar').addEventListener('click',()=>{profileDirty=true;avatarTicket++;avatar=null;showAvatar(null,el('nickname').value);el('avatar-file').value='';});
  el('avatar-file').addEventListener('change',async()=>{
    const file=el('avatar-file').files[0];if(!betaMember||!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5000000){msg('profile-status','Choose a JPEG, PNG or WebP under 5 MB.');return;}
    const id=activeUser,ticket=generation,run=++avatarTicket;
    try{
      const bitmap=await createImageBitmap(file);
      const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      const data=canvas.toDataURL('image/jpeg',0.75);if(data.length>100000)throw Error('Photo too large');
      if(isCurrent(id,ticket)&&run===avatarTicket){profileDirty=true;avatar=data;showAvatar(data,el('nickname').value);msg('profile-status','Photo ready. Save profile to apply.');}
    }catch{if(isCurrent(id,ticket))msg('profile-status','Could not load this image. Try another photo.');}
  });
  el('profile-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!betaMember)return;
    const id=activeUser,ticket=generation,name=el('nickname').value.trim();el('save-profile').disabled=true;
    try{await rpc('profile',{p_name:name,p_avatar:avatar});if(isCurrent(id,ticket)){profileDirty=false;msg('profile-status','Profile saved.');await refresh();}}
    catch(error){if(isCurrent(id,ticket))msg('profile-status',readable(error));}
    finally{if(isCurrent(id,ticket))el('save-profile').disabled=false;}
  });

  document.querySelectorAll('[data-room]').forEach(button => button.addEventListener('click', () => {
    if (!activeUser) return;
    stopRoom();
    const type = button.dataset.room, panel = el('room');
    const title = document.createElement('h3'), note = document.createElement('p'), leave = document.createElement('button');
    title.textContent = type + ' Galaxy'; note.textContent = 'Local device preview only — no remote participants or coin spending.';
    leave.textContent = 'Leave'; leave.addEventListener('click', stopRoom);
    panel.append(title, note);
    if (type !== 'Auction') {
      const video = document.createElement('video'), enable = document.createElement('button');
      video.autoplay = true; video.muted = true; video.playsInline = true; video.width = 200;
      enable.textContent = 'Enable device';
      enable.addEventListener('click', async () => {
        if (!navigator.mediaDevices || !activeUser) return;
        const ticket = ++roomGeneration;
        enable.disabled = true;
        try {
          const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'Video' });
          if (ticket !== roomGeneration || !activeUser) { media.getTracks().forEach(track => track.stop()); return; }
          if (stream) stream.getTracks().forEach(track => track.stop());
          stream = media; video.srcObject = media; note.textContent = 'Your local device is active.';
        } catch { if (ticket === roomGeneration) note.textContent = 'Device access unavailable.'; }
        finally { if (ticket === roomGeneration) enable.disabled = false; }
      });
      panel.append(video, enable);
    }
    panel.append(leave);
  }));
  addEventListener('pagehide',stopRoom);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&betaMember)refresh();});
  (async()=>{
    const before=authEvent;
    try{const {data,error}=await db.auth.getSession();if(before===authEvent)queueSession(error?null:data.session,'INITIAL_SESSION');}
    catch{if(before===authEvent)queueSession(null,'INITIAL_SESSION');}
  })();
})();
