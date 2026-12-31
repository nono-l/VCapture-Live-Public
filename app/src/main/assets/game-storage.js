(() => {
  const db=window.GameData;
  if(!db)return;
  const keys=scope=>JSON.parse(db.keys(scope));
  function put(scope,key,value){
    if(!db.write(scope,String(key),String(value)))throw new DOMException('保存容量または件数の上限を確認してください','QuotaExceededError');
  }
  const local={
    getItem(k){return db.read('local',String(k))},
    setItem(k,v){put('local',k,v)},
    key(n){return keys('local')[n]??null},
    get length(){return keys('local').length},
    removeItem(k){db.remove('local',String(k))},
    clear(){db.clearLocal()}
  };
  const store=new Proxy(local,{
    get(t,k){return k in t || typeof k!=='string'?t[k]:t.getItem(k)??undefined},
    set(t,k,v){t.setItem(k,v);return true},
    deleteProperty(t,k){t.removeItem(k);return true},
    ownKeys(){return keys('local')},
    getOwnPropertyDescriptor(t,k){return t.getItem(k)!==null?{configurable:true,enumerable:true,value:t.getItem(k),writable:true}:undefined},
    has(t,k){return k in t || t.getItem(k)!==null}
  });
  try{Object.defineProperty(window,'localStorage',{value:store,configurable:true})}catch{}
  const api=Object.freeze({
    get(k,fallback=null){const v=db.read('db',String(k));return v==null?fallback:JSON.parse(v)},
    set(k,v){const text=JSON.stringify(v);if(text===undefined)throw TypeError('JSON only');put('db',k,text);return true},
    remove(k){return db.remove('db',String(k))},
    keys(){return keys('db')}
  });
  window.vcGameDB=api;
  // The optional manifest maps existing action names onto the fixed operations.
  const actions=Object.assign(Object.create(null),{vc_save:'save',vc_load:'load',vc_delete:'delete'},__VC_ACTIONS__);
  const original=window.fetch.bind(window);
  window.fetch=async function(input,init){
    const u=new URL(input instanceof Request?input.url:input,location.href);
    if(u.origin!==location.origin || !u.pathname.endsWith('/admin-ajax.php'))return original(input,init);
    const reply=(success,data,status=200)=>new Response(JSON.stringify({success,data}),{status,headers:{'Content-Type':'application/json'}});
    try{
      const req=new Request(input,init);
      let args=Object.fromEntries(u.searchParams);
      if(req.method==='POST'){
        const type=req.headers.get('Content-Type')||'';
        const fields=type.includes('json')?await req.json():type.includes('multipart/form-data')?
          Object.fromEntries(await req.formData()):Object.fromEntries(new URLSearchParams(await req.text()));
        args=Object.assign(Object.create(null),args,fields);
      }else if(req.method!=='GET')return reply(false,'method',405);
      const op=actions[args.action];
      if(typeof args.key!=='string' || !args.key)return reply(false,'key',400);
      if(op==='load')return reply(true,api.get(args.key));
      if(req.method==='POST' && op==='save' && Object.hasOwnProperty.call(args,'value'))return reply(true,api.set(args.key,args.value));
      if(req.method==='POST' && op==='delete')return reply(true,api.remove(args.key));
      return reply(false,'unsupported action',400);
    }catch{return reply(false,'invalid data or storage limit',400)}
  };
})();
