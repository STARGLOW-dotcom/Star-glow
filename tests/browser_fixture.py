"""Browser integration tests with mocked Auth/RPC responses and real local gift videos.
No live database or storage requests are made. Set STAR_GLOW_TEST_ASSETS to authorized
local originals for video decoding checks; the files must not be committed.
"""
from pathlib import Path
import os, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT/'dist'
ORIGIN='https://star-glow-git-beta-v03-starglow.vercel.app'
SUPABASE='https://xaxwrdfpxwhbrbajpjyj.supabase.co'
ASSETS=Path(os.environ.get('STAR_GLOW_TEST_ASSETS','/workspace/shared'))
def expect(page, selector, text=None):
    loc=page.locator(selector)
    loc.wait_for(state='visible',timeout=6000)
    if text is not None:
        from playwright.sync_api import expect as pwexpect
        pwexpect(loc).to_contain_text(text,timeout=6000)
def setup_route(route):
    u=route.request.url
    if u.startswith(ORIGIN):
        path=u.split(ORIGIN,1)[1].split('?',1)[0]
        if path=='/' or path=='/index.html':
            html=(DIST/'index.html').read_text()
            html=re.sub(r'<script src="https://cdn\.jsdelivr\.net/[^<]+</script>','<script src="fixture-sdk.js"></script>',html)
            route.fulfill(status=200,body=html,content_type='text/html')
        elif path=='/fixture-sdk.js': route.fulfill(path=str(ROOT/'tests/fixture-sdk.js'),content_type='application/javascript')
        elif path == '/app-config.js':
            route.fulfill(status=200,body=(DIST/'app-config.js').read_text().replace('redirectVerified:false','redirectVerified:true'),content_type='application/javascript')
        elif path in ('/app.js','/style.css'):
            route.fulfill(path=str(DIST/path.lstrip('/')),content_type='text/css' if path.endswith('css') else 'application/javascript')
        else: route.fulfill(status=404)
    elif u.startswith(SUPABASE+'/storage/v1/object/sign/'):
        name=u.split('?')[0].rsplit('/',1)[-1]
        if name not in ('nebula-burst.mp4','neon-phantom.mp4'): route.fulfill(status=404);return
        data=(ASSETS/name).read_bytes(); req_range=route.request.headers.get('range')
        if req_range:
            match=re.fullmatch(r'bytes=(\d+)-(\d*)',req_range)
            if match:
                start=int(match[1]);end=min(int(match[2]) if match[2] else len(data)-1,len(data)-1)
                route.fulfill(status=206,body=data[start:end+1],headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':f'bytes {start}-{end}/{len(data)}'})
                return
        route.fulfill(status=200,body=data,headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes'})
    else: route.abort()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':390,'height':844})
    context.route('**/*',setup_route)
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(ORIGIN+'/')
    page.wait_for_function("!document.querySelector('#login').disabled")
    assert page.locator('#app').is_hidden()
    assert page.locator('#signup').is_enabled()
    page.locator('#email').fill('fixture@example.invalid')
    page.locator('#password').fill('fake-fixture-password')
    page.locator('#signup').click()
    expect(page,'#auth-status','Check your email')
    assert page.evaluate("window.__fixture.authCalls.at(-1)[1]") == ORIGIN+'/'
    page.locator('#forgot').click()
    expect(page,'#auth-status','recovery email')
    assert page.evaluate("window.__fixture.authCalls.at(-1)[1]") == ORIGIN+'/'
    page.locator('#login').click()
    expect(page,'#balance-stars','1,00,00,000')
    expect(page,'#balance-gold','1,00,00,000')
    expect(page,'#balance-charms','0')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('#daily-claim').click()
    expect(page,'#balance-gold','1,00,00,050')
    assert page.locator('#daily-claim').is_disabled()
    page.locator('#nickname').fill('Updated fixture')
    page.locator('#save-profile').click()
    expect(page,'#profile-status','Profile saved')
    page.locator('#recipient-number').fill('999')
    page.locator('#find-recipient').click()
    expect(page,'#recipient-status','No eligible')
    page.locator('#recipient-number').fill('SG-102')
    page.locator('#find-recipient').click()
    expect(page,'#recipient-status','Fixture recipient')
    page.evaluate('window.__fixture.failSend=true')
    page.locator('[data-gift="nebula-burst"]').click()
    page.locator('#send-confirmed').click()
    expect(page,'#confirm-status','Insufficient balance')
    assert page.locator('#player').is_hidden()
    page.locator('#cancel-gift').click()
    page.evaluate('window.__fixture.failSend=false')
    for gift,name,balance in [('nebula-burst','Nebula Burst','99,50,000'),('neon-phantom','Neon Phantom','98,50,000')]:
        page.locator('[data-gift="'+gift+'"]').click()
        page.locator('#send-confirmed').click()
        expect(page,'#player-name',name)
        page.wait_for_function("document.querySelector('#gift-video').readyState>=2",timeout=12000)
        assert page.locator('#gift-video').evaluate('(v)=>v.videoWidth===478 && v.videoHeight===850')
        assert 7 < page.locator('#gift-video').evaluate('(v)=>v.duration') < 9
        page.locator('#player-mute').click()
        assert page.locator('#gift-video').evaluate('(v)=>!v.muted')
        page.locator('#player-replay').click()
        expect(page,'#player-name',name)
        page.locator('#player-close').click()
        expect(page,'#balance-stars',balance)
    assert page.evaluate("window.__fixture.rpcCalls.filter(x=>x[0]==='beta_v03_send').length") == 3
    page.evaluate('window.__fixture.receive()')
    page.locator('#refresh-wallet').click()
    expect(page,'#player-name','Nebula Burst')
    page.locator('#player-close').click()
    expect(page,'#giftwall','Nebula Burst')
    expect(page,'#received-history','Fixture recipient')
    page.set_viewport_size({'width':1280,'height':900})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('#logout').click();expect(page,'#auth-status','Signed out')
    assert page.locator('#app').is_hidden()
    page.evaluate('window.__fixture.recover()')
    expect(page,'#recovery')
    page.locator('#new-password').fill('fixture-new-password')
    page.locator('#reset-password').click()
    expect(page,'#auth-status','Password updated')
    page.evaluate('window.__fixture.ready=false')
    page.locator('#password').fill('fake-fixture-password')
    page.locator('#login').click()
    expect(page,'#beta-lock-message','not active')
    assert page.locator('#economy').is_hidden()
    assert not errors,errors
    print('PASS: mobile + desktop layout, protected UI, signup/recovery callback, login, 10M/10M display, claim state, profile, recipient lookup, failed-send handling, both real MP4 decodes, replay, history, recipient event, logout, reset UI, fail-closed beta gate (fixture only).')
    context.close();browser.close()
