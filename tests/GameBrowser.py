"""After GameArchiveTest.sh [game.zip ...]. Local browser and SQLite with the app's SQL and mocked Android bridges."""
import json,os,re,sqlite3,mimetypes,urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
java=root/'app/src/main/java/online/vtuder/vcapture'
sql=dict(re.findall(r'static final String (\w+)="([^"]+)"', (java/'GameData.java').read_text()))
policy=re.search('String POLICY="([^"]+)"',(java/'GamePage.java').read_text()).group(1)
def test(browser,folder):
    info=json.loads((folder/'info.json').read_text())
    title=info['title']
    origin='https://g'+folder.name+'.invalid/'
    base=folder/'www'
    db=sqlite3.connect(folder/'save.sqlite')
    db.execute(sql['CREATE'])
    def store(action,scope,k=None,v=None):
        assert scope in ('local','db')
        if action=='write':
            n,b=db.execute(sql['USAGE'],(scope,k)).fetchone()
            if n>=1024 or len(v.encode())>524288 or len(v.encode())+len(k.encode())+b>4194304:return False
            db.execute('INSERT OR REPLACE INTO saves(scope,k,v) VALUES(?,?,?)',(scope,k,v));db.commit();return True
        if action=='read':
            row=db.execute('SELECT v FROM saves WHERE '+sql['WHERE'],(scope,k)).fetchone()
            return row[0] if row else None
        if action=='keys':return json.dumps([r[0] for r in db.execute('SELECT k FROM saves WHERE scope=? ORDER BY rowid',(scope,))])
        if action=='clear':db.execute('DELETE FROM saves WHERE scope=?',(scope,))
        else:db.execute('DELETE FROM saves WHERE '+sql['WHERE'],(scope,k))
        db.commit();return True
    def route(r):
        url=r.request.url
        if url.startswith(origin+'bridge/'):
            return r.fulfill(json={'result':store(*r.request.post_data_json)})
        if url.startswith(origin):
            path=(base/urllib.parse.unquote(urllib.parse.urlsplit(url).path[1:])).resolve()
            if path.is_relative_to(base) and path.is_file():
                return r.fulfill(path=path,content_type=mimetypes.guess_type(str(path))[0] or 'text/plain',headers={'Content-Security-Policy':policy})
        return r.abort()
    page=browser.new_page(viewport={'width':384,'height':660},is_mobile=True,has_touch=True)
    page.set_default_timeout(5500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("""const bridge=(...args)=>{const r=new XMLHttpRequest();r.open('POST','/bridge/',false);r.setRequestHeader('Content-Type','application/json');r.send(JSON.stringify(args));return JSON.parse(r.responseText).result};
      window.GameData={read:(...a)=>bridge('read',...a),write:(...a)=>bridge('write',...a),remove:(...a)=>bridge('remove',...a),keys:s=>bridge('keys',s),clearLocal:()=>bridge('clear','local')};
      window.audioBlocks=0;window.GameSound={pcm:data=>{if(data.length===10924)audioBlocks++}};""")
    page.route('**/*',route)
    page.goto(origin+info['entry'])
    assert page.evaluate("typeof StudioHost==='undefined' && typeof StudioHubs==='undefined' && !!window.vcGameDB")
    assert page.evaluate("""()=>{localStorage.setItem('gold','70');localStorage.level='10';vcGameDB.set('progress',{level:6});return localStorage.gold==='70' && localStorage.getItem('level')==='10'}""")
    page.reload()
    assert page.evaluate("""()=>{let n=localStorage.gold;localStorage.clear();return n==='70'&&localStorage.getItem('level')===null&&vcGameDB.get('progress').level===6}""")
    assert page.evaluate("""async(action)=>{
      const res=await fetch('/wp-admin/admin-ajax.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,key:'best',value:{score:101}})});
      const read=await fetch('/wp-admin/admin-ajax.php?action=vc_load&key=best');
      const x=await read.json();
      return (await res.json()).success && x.success && x.data.score===101 && vcGameDB.remove('best') && vcGameDB.get('best')===null;
    }""",'save_best' if title=='Test DB' else 'vc_save')
    assert page.evaluate("async()=>!(await fetch('/wp-admin/admin-ajax.php?action=admin&key=gold')).ok")
    assert page.evaluate("""()=>{try{vcGameDB.set('too-big','x'.repeat(525000));return false}catch(e){return e.name==='QuotaExceededError'}}""")
    page.evaluate("vcGameAudio(true,false)")
    if 'Surge Bridge' in title:
        page.locator('article button').first.tap()
        assert page.locator('select option').count()==3
        page.touchscreen.tap(160,280)
    elif 'Gentsuki' in title:
        page.locator('#sound').tap();page.locator('#start').tap();page.locator('#cut').tap()
    elif 'Sky Sling' in title:
        page.locator('#sound').tap()
        page.mouse.move(180,350);page.mouse.down();page.mouse.move(180,530,steps=5);page.mouse.up()
    elif 'Star Relay' in title:
        page.locator('#play').tap()
        for j in range(1,10):page.locator('[data-star="'+str(j)+'"]').tap()
        page.get_by_text('自己ベストを保存しました').wait_for()
        saved=page.locator('#best').text_content()
        page.reload()
        page.get_by_text(saved,exact=True).wait_for()
    elif title=='Test DB':
        page.evaluate("""()=>{const a=window.audio=new AudioContext();a.createGain().connect(a.destination);a.resume()}""")
        for _ in range(60):
            if page.evaluate('audioBlocks')>0:break
            page.wait_for_timeout(50)
        assert page.evaluate('audioBlocks')>0
    page.wait_for_timeout(400)
    page.screenshot(path=str(root/'build/game-test'/(folder.name+'.png')))
    if 'Gentsuki' in title or 'Sky Sling' in title:assert page.evaluate('audioBlocks')>0
    assert not errors,errors
    print('PASS',title,'SQLite save, reload, AJAX, quota, user input. PCM blocks',page.evaluate('audioBlocks'))
    db.close();page.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    games=list((root/'build/game-test/installed').iterdir())
    assert games
    for folder in games:test(browser,folder)
    browser.close()
