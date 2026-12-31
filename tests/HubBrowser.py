"""After SampleHubTest.sh. Use simulated Android callbacks and the synthetic local test project."""
from pathlib import Path
import os,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets/studio'
origin='https://appassets.androidplatform.net/'
home='https://rosemary.vtuder.online/'
custom='https://example.org/studio/'
data=json.loads((root/'build/hub.json').read_text())
calls=[]
def serve(route):
    url=route.request.url
    if url.startswith(origin+'official/?api=samples&request='):
        calls.append('index')
        return route.fulfill(json=data)
    if url==origin+'official/'+data['samples'][0]['url']:
        calls.append('zip')
        return route.fulfill(path=root/'build/test/VCapture-Sample.zip',content_type='application/zip')
    if url.startswith(origin):
        path=(assets/url[len(origin):].split('?')[0]).resolve()
        assert path.is_relative_to(assets)
        if path.is_file():return route.fulfill(path=path)
    route.abort()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':393,'height':806},is_mobile=True,has_touch=True)
    page.set_default_timeout(15500)
    page.route('**/*',serve)
    errors=[]
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.on('dialog',lambda d:d.accept())
    page.add_init_script("""const d='https://rosemary.vtuder.online/';
    let hubs={bases:[d],active:d,error:''};
    window.StudioHost={sound(){}};
    window.StudioHubs={
      beginList(){return crypto.randomUUID()},cancelList(){},
      progress(){return JSON.stringify({phase:'body',received:2048,total:4096})},
      config(){return JSON.stringify(hubs)},
      update(op,v){
        if(op==='add')hubs.bases.push(v);
        if(op==='remove')hubs.bases=hubs.bases.filter(x=>x!==v);
        hubs.active=op==='remove'?d:v;return JSON.stringify(hubs)
      },
      request(token){window.token=token;setTimeout(()=>vcSampleAnswer(!!window.ok),1)},
      finished(){window.finished=true}
    };""")
    def find(text):return page.get_by_text(text,exact=True).first
    def button(text):return page.get_by_role("button",name=text,exact=True).first
    def wait(cond):
        for _ in range(150):
            if page.evaluate(cond):return
            page.wait_for_timeout(120)
        raise AssertionError(cond)
    try:
        page.goto(origin+'index.html')
        page.get_by_text('OK（閉じる）',exact=False).first.click()
        wait('!!vcSize()')
        page.get_by_text('メニュー',exact=False).first.click()
        assert '8.4.2' in page.locator('body').text_content()
        page.locator('[aria-label=Settings]').click()
        selector=page.get_by_label('公式サンプルハブ',exact=True)
        assert selector.input_value()==home
        page.get_by_label('ハブのURL').fill(custom)
        button('追加').click()
        assert selector.input_value()==custom
        button('標準に戻す').click()
        assert selector.input_value()==home
        page.screenshot(path=str(root/'build/hub-settings.png'))
        page.locator('button[title="閉じる"]:visible').last.click()
        if not find('読込').is_visible():page.get_by_text('メニュー',exact=False).first.click()
        find('読込').click();find('公式サンプル').click()
        first=data['samples'][0]
        find(first['title']).wait_for()
        assert selector.input_value()==home
        selector.select_option(custom);find(first['title']).wait_for()
        selector.select_option(home);find(first['title']).wait_for()
        page.screenshot(path=str(root/'build/hub-samples.png'))
        find(first['title']).click()
        wait('!!window.token && !window.vcSampleAnswer')
        assert 'zip' not in calls and page.evaluate('window.token')==first['url']
        page.evaluate("window.ok=true")
        find(first['title']).click()
        for _ in range(100):
            if find('このまま使う').is_visible():
                find('このまま使う').click();break
            if find('capture_002').count():break
            page.wait_for_timeout(140)
        find('capture_002').wait_for(state='attached')
        wait('!!window.finished')
        assert not errors,errors
        assert calls.count('index')==3 and calls.count('zip')>=1,calls
        print('PASS Studio 8.4.2, default hub, add, reset, source switching, cancel, catalog to ZIP import, capture_002 visible')
    finally:
        if errors:print(errors[:3])
        page.screenshot(path=str(root/'build/hub-last.png'))
        browser.close()
