"""Simulate a slow Android sample bridge and inspect the bundled build in a narrow viewport."""
from pathlib import Path
import json, os
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets/studio'
origin='https://appassets.androidplatform.net/'
data=json.loads((root/'build/hub.json').read_text())
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':360,'height':740},is_mobile=True,has_touch=True)
    errors=[]
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    def serve(route):
        url=route.request.url
        if url.startswith(origin):
            path=(assets/url[len(origin):].split('?')[0]).resolve()
            assert path.is_relative_to(assets)
            if path.is_file():return route.fulfill(path=path)
        route.abort()
    page.route('**/*',serve)
    page.add_init_script("""window.StudioHost={sound(){}};
    const hub="https://rosemary.vtuder.online/";
    let seq=0;
    window.cancelled=[];window.pending={};window.meter={};
    window.StudioHubs={
      beginList(){return String(++seq)},cancelList(id){cancelled.push(id)},
      config(){return JSON.stringify({active:hub,bases:[hub]})},
      request(){setTimeout(()=>vcSampleAnswer(true),1)},finished(){window.finished=true},
      progress(){return JSON.stringify(meter)}
    };
    const originalFetch=window.fetch;
    window.fetch=(url,opts)=>{
      if(!String(url).startsWith(location.origin+'/official/'))return originalFetch(url,opts)
      const id=new URL(url).searchParams.get('request') || 'zip';
      return new Promise(resolve=>{pending[id]=resolve})
    }""")
    def state(phase,received=0,total=-1,idle=0,elapsed=0):
        page.evaluate('(x)=>window.meter=x',locals())
    def result(i,obj):
        page.evaluate("([id,x])=>pending[id](new Response(JSON.stringify(x),{status:x?200:502}))",[i,obj])
    def find(text):return page.get_by_text(text,exact=True).first
    def snap(name):
        assert page.locator('[data-meter]').evaluate("e=>e.scrollWidth<=e.clientWidth && e.getBoundingClientRect().right<=window.innerWidth")
        page.screenshot(path=str(root/('build/'+name+'.png')))
    page.goto(origin+'index.html')
    page.get_by_text('OK（閉じる）',exact=False).first.click()
    page.wait_for_function('!!vcSize()')
    page.get_by_text('メニュー',exact=False).first.click()
    state('response',elapsed=1500)
    find('読込').click();find('公式サンプル').click()
    meter=page.locator('[data-meter=catalog]')
    expect(meter).to_contain_text('ハブの応答待ち')
    expect(meter).to_contain_text('受信 0 B')
    expect(meter).not_to_contain_text('%')
    state('body',1536,4096,150,3500)
    expect(meter).to_contain_text('37%')
    expect(meter).to_contain_text('1.5 KB / 4.0 KB')
    expect(meter).to_contain_text('経過 3秒')
    snap('catalog-receiving')
    state('body',1536,4096,6000,9500)
    expect(meter).to_contain_text('最後の受信から 6秒')
    snap('catalog-stalled')
    find('接続し直す').click()
    page.wait_for_function('!!pending[2]')
    assert page.evaluate("cancelled.join(',')")=='1'
    result(1,data)
    state('body',49152,0,0,1000)
    expect(meter).to_contain_text('48.0 KB')
    expect(meter).not_to_contain_text('%')
    state('timeout')
    result(2,None)
    page.get_by_text('通信がタイムアウトしました',exact=False).first.wait_for()
    find('再試行').click()
    page.wait_for_function('!!pending[3]')
    state('verify',4096,4096,0,3900)
    expect(meter).to_contain_text('一覧の内容を確認中')
    result(3,data)
    state('body',5242880,8388608,200,4800)
    find(data['samples'][0]['title']).click()
    zipmeter=page.locator('[data-meter=zip]')
    expect(zipmeter).to_contain_text('62%')
    expect(zipmeter).to_contain_text('5.00 MB / 8.00 MB')
    snap('zip-receiving')
    state('done',8388608,8388608,0,5200)
    expect(zipmeter).to_contain_text('ZIP受信完了')
    assert not errors,errors
    browser.close()
    print('PASS wait, bytes, known/unknown length, idle, retry, stale response, timeout, verify, ZIP progress')
