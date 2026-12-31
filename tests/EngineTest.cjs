// node --experimental-vm-modules tests/EngineTest.cjs
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'../app/src/main/assets/studio');
const cache=new Map(), context=vm.createContext(Object.create(null),{codeGeneration:{strings:false,wasm:false}});
function moduleFor(id){
 let name=new URL(id).pathname;
 assert(/^\/(?:engine\/(?:vendor\/)?|runtime\/)[a-zA-Z0-9_.-]+\.js$/.test(name),name);
 if(!cache.has(id))cache.set(id,new vm.SourceTextModule(fs.readFileSync(base+name,'utf8'),{identifier:id,context}));
 return cache.get(id);
}
(async()=>{
 for(let name of fs.readdirSync(base+'/engine',{recursive:true})){
  if(!name.endsWith('.js'))continue;
  let m=moduleFor('https://local/engine/'+name);
  if(m.status==='unlinked')await m.link((target,ref)=>{
   assert(target.startsWith('/') || target.startsWith('.'),target);
   return moduleFor(new URL(target,ref.identifier).href)
  })
 }
 let script=fs.readFileSync(base+'/engine/app.js','utf8');
 for(const hook of ['window.vcGate','window.vcStageRender','window.vcBus','window.vcTime','window.vcPlay','<${SampleSources}','<${SampleMeter}','id="vcStage"'])assert(script.includes(hook),hook);
 console.log('PASS engine ES imports, capture and sample hooks',cache.size)
})().catch(e=>{console.error(e);process.exitCode=1})
