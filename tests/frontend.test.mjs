import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const origin='https://star-glow-git-beta-v03-starglow.vercel.app/';
const read=p=>readFileSync(p,'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,description){for(let i=0;i<100;i++){if(fn())return;await sleep(15);}throw Error('Timed out: '+description);}
function fixture(ready=true){
 const dom=new JSDOM(read('index.html'),{url:origin,runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document;const el=id=>d.getElementById(id);
 w.HTMLMediaElement.prototype.pause=function(){};
 w.HTMLMediaElement.prototype.load=function(){};
 w.HTMLMediaElement.prototype.play=async function(){};
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
 w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 w.eval(read('app-config.js'));w.STAR_GLOW_CONFIG=Object.freeze({...w.STAR_GLOW_CONFIG,redirectVerified:true});w.eval(read('tests/fixture-sdk.js'));w.__fixture.ready=ready;w.eval(read('app.js'));
 return {w,el,f:w.__fixture,click:id=>el(id).click(),submit:id=>el(id).dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true})),close:()=>w.close()};
}
test('no backend: protected view is hidden, signup/OAuth locked, existing login remains available',async()=>{
 const {w,el,f,click,submit,close}=fixture(false);
 try{
  await until(()=>!el('login').disabled,'auth initialization');
  assert.equal(el('app').hidden,true);assert.equal(el('google').disabled,true);assert.equal(el('signup').disabled,true);
  el('email').value='fixture@example.invalid';el('password').value='fixture-password';submit('auth-form');
  await until(()=>!el('beta-lock').hidden&&el('beta-lock-message').textContent.includes('not active'),'beta lock');
  assert.equal(el('economy').hidden,true);assert.equal(f.rpcCalls.some(([n])=>n==='beta_v03_enroll'),false);
  click('logout');await until(()=>el('auth-status').textContent==='Signed out.','logout');assert.equal(el('app').hidden,true);
 }finally{close();}
});
test('active fixture: account, rewards, profile, two gifts, rejected gift, replay, recipient event, logout and recovery',async()=>{
 const {w,el,f,click,submit,close}=fixture();
 try{
  await until(()=>!el('signup').disabled,'signup initialization');
  el('email').value='fixture@example.invalid';el('password').value='fixture-password';click('signup');
  await until(()=>el('auth-status').textContent.includes('verify the account'),'email verification');
  assert.equal(f.authCalls.at(-1)[1],origin);
  click('forgot');await until(()=>el('auth-status').textContent.includes('recovery email'),'forgot password');assert.equal(f.authCalls.at(-1)[1],origin);
  submit('auth-form');await until(()=>el('balance-stars').textContent==='1,00,00,000','wallet');
  assert.equal(el('balance-gold').textContent,'1,00,00,000');assert.equal(el('balance-charms').textContent,'0');
  click('daily-claim');await until(()=>el('balance-gold').textContent==='1,00,00,050','daily reward');assert.ok(el('daily-claim').disabled);
  el('nickname').value='Edited fixture';el('nickname').dispatchEvent(new w.Event('input'));submit('profile-form');await until(()=>el('profile-status').textContent==='Profile saved.','profile save');
  el('recipient-number').value='999';submit('recipient-form');await until(()=>el('recipient-status').textContent.includes('No eligible'),'invalid recipient');
  el('recipient-number').value='SG-102';submit('recipient-form');await until(()=>el('recipient-status').textContent.includes('Fixture recipient'),'lookup');
  f.failSend=true;w.document.querySelector('[data-gift="nebula-burst"]').click();click('send-confirmed');
  await until(()=>el('confirm-status').textContent.includes('Insufficient balance'),'failed gift');
  assert.equal(el('player').open,false);click('cancel-gift');f.failSend=false;
  for(const [id,name,balance] of [['nebula-burst','Nebula Burst','99,50,000'],['neon-phantom','Neon Phantom','98,50,000']]){
   w.document.querySelector('[data-gift="'+id+'"]').click();click('send-confirmed');
   await until(()=>el('player').open&&el('player-name').textContent===name&&el('gift-video').src.includes(id+'.mp4'),'confirmed gift');
   assert.ok(f.videoCalls.some(call=>call[1]===id+'.mp4'&&call[2]===120));
   click('player-mute');assert.equal(el('gift-video').muted,false);
   click('player-replay');await until(()=>el('player').open,'replay');click('player-close');
   await until(()=>el('balance-stars').textContent===balance,'deduction');
  }
  assert.equal(f.rpcCalls.filter(([name])=>name==='beta_v03_send').length,3);
  assert.ok(el('sent-history').textContent.includes('Neon Phantom'));assert.equal(el('balance-charms').textContent,'30,000');assert.ok(el('sent-history').textContent.includes('20,000 Charms'));
  f.receive();click('refresh-wallet');await until(()=>el('player').open,'incoming gift notification');click('player-close');
  assert.ok(el('giftwall').textContent.includes('Nebula Burst'));assert.ok(el('received-history').textContent.includes('Fixture recipient'));
  click('logout');await until(()=>el('auth-status').textContent==='Signed out.','logout');assert.equal(el('app').hidden,true);
  f.recover();await until(()=>!el('recovery').hidden,'password recovery');
  el('new-password').value='fixture-password-new';submit('recovery-form');await until(()=>el('auth-status').textContent.includes('Password updated'),'password update');
 }finally{close();}
});

test('redirect guard: existing account login stays enabled when callbacks are not approved', async()=>{
 const dom=new JSDOM(read('index.html'),{url:origin,runScripts:'outside-only'});
 const w=dom.window,d=w.document;w.HTMLMediaElement.prototype.pause=function(){};w.HTMLMediaElement.prototype.load=function(){};
 w.eval(read('app-config.js'));w.STAR_GLOW_CONFIG=Object.freeze({...w.STAR_GLOW_CONFIG,redirectVerified:false});w.eval(read('tests/fixture-sdk.js'));w.eval(read('app.js'));
 try{await until(()=>!d.getElementById('login').disabled,'existing login');
 for(const id of ['google','signup','forgot'])assert.ok(d.getElementById(id).disabled);
 assert.match(d.getElementById('auth-status').textContent,/redirect URL is authorized/);
 }finally{w.close();}
});
