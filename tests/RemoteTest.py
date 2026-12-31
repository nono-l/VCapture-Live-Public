import http.client,os,subprocess as sp,time,urllib.parse,json
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox','--disable-gpu'])
    page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.set_default_timeout(5200)
    rx=sp.Popen(['ffmpeg','-nostdin','-v','fatal','-y','-listen','1','-timeout','15','-i','rtmp://127.0.0.1:19462/live/private-stream','-c','copy','received.flv'])
    time.sleep(.6)
    host=sp.Popen(['java','-cp','.:../android-json.jar','online.vtuder.vcapture.RemoteTest'],stdout=sp.PIPE,stdin=sp.PIPE,text=True)
    def cmd(value,answer=False):
        print(value,file=host.stdin,flush=True)
        if answer:return host.stdout.readline().strip()
    try:
        url=host.stdout.readline().strip();pin=host.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:') and len(pin)==6
        u=urllib.parse.urlsplit(url)
        def post(path,token='',origin=None,**fields):
            http=httpclient.HTTPConnection(u.netloc,timeout=3)
            http.request('POST',u.path+path,headers={'Origin':origin or 'http://'+u.netloc,'X-Remote':token,'X-VCapture':'1',**fields})
            r=http.getresponse();data=r.read();http.close()
            return r.status,data
        httpclient=http.client
        assert post('list')[0]==403
        assert post('pair',**{'X-Pin':'wrong'})[0]==403
        assert page.request.get(url+'live.m3u8').status==404
        page.goto(url)
        page.locator('#pin').fill(pin);page.locator('#enter').click()
        page.locator('article.gift').wait_for()
        key=page.evaluate('sessionStorage.getItem("remote-"+location.pathname)')
        assert post('pair',**{'X-Pin':pin})[0]==403
        headers={'X-Kind':'0','X-Page':'0','X-Done':'0'}
        code,model=post('list',key,**headers)
        assert code==200 and b'private-uid' not in model and b'private-stream' not in model
        gift=json.loads(model)['rows'][0]['id']
        assert post('pause',key,'https://example.invalid')[0]==403
        assert post('files/offer',key)[0]==409
        assert cmd('check',True)=='0 false false false'
        print('PASS single pairing, origin, isolation, no stream without request')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.locator("article img").wait_for()
        assert page.locator("article img").evaluate("e=>e.complete && e.naturalWidth>0")
        page.screenshot(path='comments.png')
        assert '単価 10 SG相当' in page.locator('article.gift').inner_text()
        assert page.locator('#mic').is_disabled()
        edit={'X-Edit':str(json.loads(model)['micRev'])}
        assert post('mic-on',key,**edit)==(200,b'locked')
        assert post('mic-on','',**edit)[0]==403
        cmd('allow')
        page.locator('#mic').click()
        page.locator('#micHint').filter(has_text='ON').wait_for()
        page.locator('#mic').click()
        page.locator('#micHint').filter(has_text='OFF').wait_for()
        assert post('mic-on',key,**edit)==(200,b'stale')
        edit={'X-Edit':str(json.loads(model)['titleRev'])}
        assert post('caption-set',key,**edit,**{'X-Caption':'a%0Ab%0Ac%0Ad'})==(200,b'invalid')
        page.locator('#expand').click()
        page.locator('#draft').fill('次の曲 🎤\n夏 + 100%')
        page.locator('#upper').check();page.locator('#large').check()
        assert cmd('title',True)=='hidden'
        page.locator('#apply').click()
        page.locator('#air').filter(has_text='次の曲').wait_for()
        assert cmd('title',True)=='次の曲 🎤/夏 + 100% true true'
        assert post('caption-hide',key,**edit)==(200,b'stale')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path='tools.png')
        page.locator('#erase').click()
        page.locator('#air').filter(has_text='非表示').wait_for()
        assert cmd('title',True)=='hidden'
        assert '次の曲' in page.locator('#draft').input_value()
        page.locator('#expand').click()
        print('PASS mic authorization, on/off, stale commands, caption draft, show, hide, 3-line limit, unicode, gift unit')
        assert page.locator('#cover').is_hidden()
        cmd('sharing')
        page.locator('#cover').wait_for()
        sid=json.loads(post('list',key,**headers)[1])['screen']
        assert post('screen-hide',key,**{'X-Item':'wrong'})==(200,b'stale')
        assert post('screen-hide','',**{'X-Item':sid})[0]==403
        page.locator('#cover').click()
        page.locator('#cover').filter(has_text='切替中').wait_for()
        cmd('frame')
        page.locator('#cover').filter(has_text='非表示中').wait_for()
        assert page.locator('#cover').is_disabled()
        assert json.loads(post('list',key,**headers)[1])['covered']
        assert post('screen-restore',key,**{'X-Item':sid})[0]!=200
        cmd('end-share')
        page.locator('#cover').wait_for(state='hidden')
        print('PASS paired operator hide only, stale session, reset')
        page.locator('#watch').click()
        page.locator('article:not(.gift) .show').first.click()
        page.locator('article.on .hide').wait_for()
        assert cmd('check',True)=='0 true false true'
        page.locator('.hide').click()
        page.locator('article:not(.gift) .show').first.wait_for()
        page.locator('article:not(.gift) [data-op=done]').first.click()
        page.locator('#counts').filter(has_text='コメ 1').wait_for()
        assert cmd('check',True)=='1 false false true'
        page.locator('#done').click();page.locator('[data-op=restore]').click()
        page.locator('#counts').filter(has_text='コメ 2').wait_for()
        page.locator('#done').click();page.locator('#pause').click()
        page.locator('#pause').filter(has_text='表示再開').wait_for()
        assert cmd('check',True)=='0 false true true'
        page.locator('#pause').click();page.locator('#pause').filter(has_text='表示停止').wait_for()
        page.locator('[data-kind="2"]').click()
        page.locator('article.gift').wait_for()
        cmd('merge')
        page.locator('article.gift').filter(has_text='＋7個').wait_for()
        assert post('done',key,**{'X-Item':gift})[0]==409
        print('PASS show, hide, acknowledge, restore, pause, resume, gift aggregation, stale tap')
        page.locator('[data-kind="0"]').click()
        page.locator('#vstate').filter(has_text='プレビュー再生中').wait_for(timeout=10000)
        page.wait_for_timeout(600)
        assert page.evaluate("document.querySelector('video').currentTime")>0
        page.screenshot(path='watch.png')
        cmd('add')
        page.locator('.content').filter(has_text='<script>test</script>').wait_for()
        assert page.locator('article script').count()==0
        page.locator('#watch').click();page.wait_for_timeout(250)
        assert cmd('check',True)=='0 false false false'
        page.reload();page.locator('article.gift').wait_for()
        cmd('burst')
        page.locator('#older').wait_for()
        assert page.locator('article').count()==40
        page.locator('#older').click()
        page.locator('#summary').filter(has_text="2 / 2").wait_for()
        assert page.locator('article').count()==16
        print('PASS thumbnail, pagination')
        cmd('visit')
        page.locator('[data-kind="3"]').click()
        page.locator('article').filter(has_text='さくら🎀🫧さんが初訪問✨').wait_for()
        assert page.locator('article').count()==1
        assert page.locator('article .content').inner_text()=='さくら🎀🫧さんが初訪問✨'
        assert page.locator('article strong').inner_text()=='イベント'
        page.locator('article .show').click()
        page.locator('article.on .hide').wait_for()
        page.locator('article [data-op=done]').click()
        page.locator('article').wait_for(state='hidden')
        page.locator('#done').click()
        page.locator('[data-op=restore]').click()
        page.locator('article').wait_for(state='hidden')
        page.locator('#done').click()
        page.locator('article').filter(has_text='さくら').wait_for()
        print('PASS live event filter, show, mark, restore')
        page.locator('[data-kind="4"]').click()
        page.locator('article').filter(has_text='再訪問').wait_for()
        assert page.locator('article strong').all_inner_texts()==['09:02　再訪','09:00　初訪問']
        assert not page.locator('#done').is_visible() and page.locator('article .show').count()==2
        page.locator('article .show').first.click()
        page.locator('article.on .hide').click()
        page.locator('article.on').wait_for(state='hidden')
        cmd('stage')
        page.locator('article').filter(has_text='壇上API・初確認').wait_for()
        assert 'テスト みなと🍀' in page.locator('article').filter(has_text='壇上API・初確認').inner_text()
        assert not page.locator('article [data-op=done]').count()
        stage=page.locator('article').filter(has_text='壇上API・初確認')
        stage.locator('.show').click()
        stage.locator('.hide').click()
        stage.locator('.show').wait_for()
        page.locator('[data-kind="0"]').click()
        page.locator('#done').wait_for()
        for width in (320,360,390,430):
            page.set_viewport_size({'width':width,'height':780})
            assert page.evaluate("document.querySelector('#filters').scrollWidth <= document.querySelector('#filters').clientWidth")
        print('PASS visit and stage history show/hide and mobile tabs')
        assert not errors,errors
        assert cmd('close',True)=='closed'
        page.locator('#link').filter(has_text='再接続中').wait_for()
        print('PASS HLS on demand, DOM-safe text, preview off, reload, remote closed')
        assert host.wait(timeout=32)==0
        assert rx.wait(timeout=6)==0
        print(host.stdout.read().strip())
        packets=json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','packet=codec_type,dts','-of','json','received.flv']))['packets']
        for kind,spacing,count in [('video',125,200),('audio',22,1172)]:
            ts=[int(p['dts']) for p in packets if p['codec_type']==kind]
            assert len(ts)==count and all(0<y-x<=spacing for x,y in zip(ts,ts[1:])),(kind,len(ts))
        print('PASS RTMP continues through disconnect, all 200 video and 1172 audio packets')
    finally:
        if host.poll() is None:host.kill()
        if rx.poll() is None:rx.kill()
        browser.close()
