/**
 * nocturneCore.js — Nocturne MIDI Player の中核 (midi.js / sound.js / stage.js) を
 * VERMILION STUDIO の ES モジュール世界へ取り込むためのラッパー。
 *
 * v8.0.0: プレイヤー同梱にあたり、古典スクリプトのグローバル
 * (clamp / upper / lastAt / colors / labels / drumColors / pad / timeStr /
 * roman / drum / black / readMidi / readBank / Engine / stage) が
 * スタジオ側のモジュールスコープへ漏れないよう、原文をそのまま
 * ファクトリ関数の内側に閉じ込めている。中核ロジックは無改変
 * (パース結果・描画が本家プレイヤーと一致すること)。
 *
 * 同梱音源 TimGM6mb.sf2 は GPL v2 (© 2004 Tim Brechbill, 2010 David Bolton)。
 * ライセンス全文とクレジットは assets/nocturne/GPL-2.txt と
 * assets/nocturne/TimGM-notice.txt を参照。
 */
export function createNocturneCore() {
'use strict';

// ---- midi.js (原文) ----
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
function upper(arr,time,key='t'){
 let l=0,h=arr.length;while(l<h){let i=(l+h)>>>1;if(arr[i][key]<=time)l=i+1;else h=i}return l
}
const lastAt=(arr,t)=>arr[Math.max(0,upper(arr,t)-1)];
function readMidi(bytes,filename){
 let b=new DataView(bytes),i=0,end=b.byteLength;
 const bad=()=>{throw Error('MIDIのデータが壊れているか、対応していない形式です。')};
 function get(n){if(i+n>end)bad();let v=new Uint8Array(bytes,i,n);i+=n;return v}
 function u(){if(i>=end)bad();return b.getUint8(i++)}
 const word=()=>u()*256+u(),int=()=>word()*65536+word(),tag=()=>String.fromCharCode(...get(4));
 function vl(){let v=0;for(let k=0;k<4;k++){let a=u();v=v*128+(a&127);if(a<128)return v}bad()}
 const decode=a=>{let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(a)}catch{s=new TextDecoder('shift_jis').decode(a)}return s.replace(/[\0-\x1f]/g,' ').trim().slice(0,160)};
 if(tag()!='MThd')bad();let len=int(),fmt=word(),count=word(),ppq=word();
 if(fmt>1 || !count || !ppq || len<6)bad();get(len-6);
 let events=[],names=[],stop=0;
 for(let tr=0;tr<count;tr++){
  end=b.byteLength;if(tag()!='MTrk')bad();let n=int();end=i+n;if(end>b.byteLength)bad();
  let tick=0,prev=0;
  while(i<end){
   tick+=vl();let s=u();
   if(s<128){if(!prev)bad();s=prev;i--}
   if(s===255){let type=u(),buf=get(vl());if(type===47)break;
    if(type===3&&!names[tr])names[tr]=decode(buf);
    if([81,88,89,6].includes(type))events.push({tick,type,buf});continue}
   if(s===240||s===247){get(vl());prev=0;continue}
   if(s>=240)bad();prev=s;
   let op=s>>4,ch=s&15,a=u(),v=op===12||op===13?0:u();
   if(a>127||v>127)bad();
   events.push({tick,ch,op,a,v,tr});if(events.length>1800000)throw Error('MIDIイベントが多すぎます。')
  }
  stop=Math.max(tick,stop);i=end
 }
 events.sort((a,b)=>a.tick-b.tick);
 const notes=[],tempo=[{t:0,v:120}],meter=[{t:0,v:'4 / 4'}],keys=[{t:0,v:''}],marks=[];
 let tick=0,t=0,us=500000;
 const smpte=ppq>>15,rate=(256-(ppq>>8))===29?29.97:256-(ppq>>8);
 const delta=d=>smpte?d/(rate*(ppq&255)):d*us/(ppq*1e6);
 const channels=Array.from({length:16},()=>({p:0,pedal:false,held:[],on:new Map(),bend:[{t:0,v:0}],pan:[{t:0,v:64}],gain:[{t:0,v:100}],expr:[{t:0,v:127}],range:2,rpn1:127,rpn2:127}));
 function endNote(x){x.end=Math.max(x.t+.025,t)}
 function off(c,k,force=false){let q=c.on.get(k);if(!q?.length)return;let x=q.shift();if(!force&&c.pedal)c.held.push(x);else endNote(x)}
 function release(c){c.held.forEach(endNote);c.held=[];c.pedal=false}
 for(let e of events){
  t+=delta(e.tick-tick);tick=e.tick;
  let {type,buf,ch,op,a,v,tr}=e;
  if(type){
   if(type===81&&buf.length===3){us=(buf[0]<<16|buf[1]<<8|buf[2])||500000;tempo.push({t,v:60000000/us})}
   if(type===88&&buf.length>=2)meter.push({t,v:buf[0]+' / '+2**Math.min(7,buf[1])});
   if(type===89&&buf.length>=2){let k=(buf[0]<<24>>24)+7;let name=(buf[1]?'A♭ E♭ B♭ F C G D A E B F♯ C♯ G♯ D♯ A♯':'C♭ G♭ D♭ A♭ E♭ B♭ F C G D A E B F♯ C♯').split(' ')[k];if(name)keys.push({t,v:name+(buf[1]?' minor':' major')})}
   if(type===6&&buf.length)marks.push({t,v:decode(buf)});continue
  }
  let c=channels[ch];
  if(op===12)c.p=a;
  if(op===14)c.bend.push({t,v:((v*128+a)-8192)*c.range*100/8192});
  if(op===11){
   if(a===64){if(v>=64)c.pedal=true;else release(c)}
   if(a===7)c.gain.push({t,v});if(a===10)c.pan.push({t,v});if(a===11)c.expr.push({t,v});
   if(a===101)c.rpn1=v;if(a===100)c.rpn2=v;
   if(a===6&&!c.rpn1&&!c.rpn2)c.range=v;
   if(a===120||a===123){release(c);for(let [k,q] of c.on)while(q.length)off(c,k,true)}
   if(a===121){release(c);c.bend.push({t,v:0});c.expr.push({t,v:127});c.pan.push({t,v:64})}
  }
  if(op===8||(op===9&&!v))off(c,a);
  if(op===9&&v){
   let p=c.p,group=ch===9?7:p===47||p===14||p>=112&&p<120?6:p<24?1:p<32?5:p<40?2:p<56?3:p<64?0:4;
   let x={t,p,ch,k:a,v,group,tr};if(!c.on.has(a))c.on.set(a,[]);c.on.get(a).push(x);notes.push(x)
  }
 }
 t+=delta(stop-tick);
 if(!notes.length||!isFinite(t))throw Error('演奏できる音符がありません。');
 let duration=Math.max(.5,t),maxEnd=0,lo=36,hi=96;
 for(let x of notes){
  if(x.end==null)x.end=Math.max(t,x.t+.25);
  duration=Math.max(duration,x.end);x.maxEnd=maxEnd=Math.max(maxEnd,x.end);
  if(x.ch!==9){lo=Math.min(lo,x.k);hi=Math.max(hi,x.k)}
 }
 if(!marks.length||marks[0].t>.01)marks.unshift({t:0,v:''});
 return {notes,channels,duration,tempo,meter,keys,marks,lo:Math.floor(lo/12)*12,hi:Math.min(127,Math.ceil(hi/12)*12),title:names[0]||filename.replace(/\.(mid|midi|kar)$/i,'')||'Untitled',filename}
}


// ---- sound.js (原文) ----
// Sample reader for the bundled TimGM6mb bank.
function readBank(data){
 const d=new DataView(data),U=i=>d.getUint16(i,true),S=i=>d.getInt16(i,true),L=i=>d.getUint32(i,true);
 let chunks={},samples=new Map(),presets=new Map();
 for(let i=12;i+8<=d.byteLength;){let k=String.fromCharCode(...new Uint8Array(data,i,4)),n=L(i+4);i+=8;if(k==='LIST'){i+=4;continue}chunks[k]=i;i+=n+(n&1)}
 const {phdr,pbag,pgen,inst,ibag,igen,shdr,smpl}=chunks;
 for(let j=phdr;j+38<phdr+L(phdr-4);j+=38){
  const list=[];presets.set(U(j+22)*128+U(j+20),list);
  for(let i=U(j+24);i<U(j+62);i++){
   let ptr=inst+U(pgen+U(pbag+i*4)*4+2)*22;
   for(let a=U(ptr+20);a<U(ptr+42);a++){
    let g={};for(let k=U(ibag+4*a);k<U(ibag+4*a+4);k++)g[U(igen+k*4)]=S(igen+k*4+2);
    if(g[53]===undefined)continue;
    let h=shdr+g[53]*46,range=g[43]??32512;
    list.push({g,lo:range&255,hi:range>>8,start:L(h+20),end:L(h+24),ls:L(h+28)-L(h+20)+(g[2]||0),le:L(h+32)-L(h+20)+(g[3]||0),rate:L(h+36),root:g[58]??d.getUint8(h+40),fine:d.getInt8(h+41)+(g[52]||0)})
   }
  }
 }
 return {presets,buffer(ctx,z){
  const id=z.g[53];if(samples.has(id))return samples.get(id);
  let a=new Int16Array(data,smpl+z.start*2,z.end-z.start),buf=ctx.createBuffer(1,a.length,z.rate);
  let dest=buf.getChannelData(0);for(let k=0;k<a.length;k++)dest[k]=a[k]/32768;
  samples.set(id,buf);return buf
 }}
}
class Engine{
 constructor(bank){
  this.bank=bank;const a=this.a=new (window.AudioContext||window.webkitAudioContext)();
  let comp=a.createDynamicsCompressor();comp.threshold.value=-15;comp.ratio.value=5;comp.knee.value=12;
  this.master=a.createGain();comp.connect(this.master).connect(a.destination);this.comp=comp;
  this.active=new Set()
 }
 kill(){
  if(!this.bus)return;let t=this.a.currentTime;
  this.bus.gain.setTargetAtTime(0,t,.004);
  for(let src of this.active){try{src.stop(t+.03)}catch{}}this.active.clear()
 }
 start(song,pos,speed,volumes){
  this.kill();let a=this.a;this.speed=speed;this.song=song;this.head=pos;this.zero=a.currentTime+.045;
  this.bus=a.createGain();this.bus.connect(this.comp);
  this.mix=volumes.map(v=>{let b=a.createGain();b.gain.value=v;b.connect(this.bus);return b});
  this.ptr=upper(song.notes,pos,'maxEnd');this.pump()
 }
 get pos(){return this.head+Math.max(0,this.a.currentTime-this.zero)*this.speed}
 pump(){
  let list=this.song.notes,now=this.pos;
  while(this.ptr<list.length&&list[this.ptr].t<now+.22*this.speed){
   let n=list[this.ptr++];if(n.end<=now)continue;
   if(n.ch===9&&n.t<now-.075)continue;
   this.play(n,Math.max(now,n.t))
  }
 }
 play(n,when){
  let a=this.a,c=this.song.channels[n.ch],perc=n.ch===9,bank=this.bank;
  let list=perc?(bank.presets.get(16384+n.p)||bank.presets.get(16384)):bank.presets.get(n.p);
  if(!list)return;
  let st=Math.max(a.currentTime,this.zero+(when-this.head)/this.speed),len=Math.max(.03,(n.end-when)/this.speed);
  function auto(param,seq,func,speed){
   param.setValueAtTime(func(lastAt(seq,when).v),st);
   for(let i=upper(seq,when);i<seq.length&&seq[i].t<n.end;i++)param.setValueAtTime(func(seq[i].v),st+(seq[i].t-when)/speed)
  }
  for(let z of list){
   if(n.k<z.lo||n.k>z.hi)continue;
   if(this.active.size>=192){let old=this.active.values().next().value;old.stop();this.active.delete(old)}
   let src=a.createBufferSource(),g=z.g;src.buffer=bank.buffer(a,z);
   let cents=(n.k-z.root)*(g[56]??100)+z.fine;
   src.playbackRate.value=2**(cents/1200);
   auto(src.detune,c.bend,v=>v,this.speed);
   if((g[54]&1)&&z.le>z.ls){src.loop=true;src.loopStart=z.ls/z.rate;src.loopEnd=z.le/z.rate}
   const env=a.createGain(),pan=a.createStereoPanner(),vol=a.createGain(),expr=a.createGain();
   auto(pan.pan,c.pan,v=>clamp((v-64)/64+(g[17]||0)/500,-1,1),this.speed);
   auto(vol.gain,c.gain,v=>(v/127)**1.65,this.speed);auto(expr.gain,c.expr,v=>v/127,this.speed);
   src.connect(env).connect(vol).connect(expr).connect(pan).connect(this.mix[n.group]);
   const tc=(i,f)=>g[i]!=null?2**(g[i]/1200):f;
   let level=.55*(n.v/127)**1.65*10**(-(g[48]||0)/350);
   let att=Math.min(len*.75,clamp(tc(34,.002),.002,.32)),hold=Math.min(len,att+tc(35,0)),dec=tc(36,1);
   let rel=clamp(tc(38,.14),.035,1.6);
   if(perc)len=Math.max(len,src.loop?.22:Math.min(3,src.buffer.duration/src.playbackRate.value));
   let drop=Math.min((g[37]||0)/200,4.8*(len-hold)/Math.max(.01,dec));
   let tail=level*10**(-drop),dt=Math.min(len-hold,(g[37]||0)*dec/960);
   let v=env.gain;v.setValueAtTime(0,st);v.linearRampToValueAtTime(level,st+att);v.setValueAtTime(level,st+hold);
   if(dt>0)v.exponentialRampToValueAtTime(tail,st+hold+dt);
   v.setValueAtTime(tail,st+len);v.exponentialRampToValueAtTime(Math.max(.00000001,tail*.001),st+len+rel);
   this.active.add(src);src.onended=()=>{this.active.delete(src);pan.disconnect()};src.start(st);src.stop(st+len+rel+.02)
  }
 }
}


// ---- stage.js (原文) ----
const colors=['#ffd067','#57d2ff','#50e2b5','#ac8aff','#fa78b5','#ff8058','#fff0aa'];
const labels=['トランペット','鍵盤','ベース','弦・合唱','笛・シンセ','ギター','鐘・ティンパニ','ドラム'];
const drumColors=['#ff787e','#ffa966','#cb9eff','#ffe7a8'];
const pad=n=>String(Math.floor(n)).padStart(2,'0'),timeStr=t=>pad(t/60)+':'+pad(t%60);
function roman(n){if(n>39)return String(n);let s='';for(let [v,c] of [[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(n>=v){n-=v;s+=c}return s}
function drum(k){return k==35||k==36?0:[37,38,39,40].includes(k)?1:[41,43,45,47,48,50].includes(k)?2:3}
const black=k=>[1,3,6,8,10].includes(k%12);
function stage(canvas,img,song){
 const g=canvas.getContext('2d',{alpha:false}),W=1920,H=1080,Y=868,top=106,B=1010;
 const gold='#ead3a5',ivory='#fff1da',muted='#bca98d';
 const rect=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
 function line(x,y,X,Y,c,w=1){g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke()}
 function ellipse(x,y,w,h,c,f=false,r=0){g.beginPath();g.ellipse(x,y,w,h,r,0,Math.PI*2);if(f){g.fillStyle=c;g.fill()}else{g.strokeStyle=c;g.lineWidth=1.6;g.stroke()}}
 function diamond(x,y,w,h,c,f=true){g.beginPath();g.moveTo(x,y-h);g.lineTo(x+w,y);g.lineTo(x,y+h);g.lineTo(x-w,y);g.closePath();if(f){g.fillStyle=c;g.fill()}else{g.strokeStyle=c;g.lineWidth=1.2;g.stroke()}}
 function txt(str,x,y,size,c=ivory,align='center',max=1800,space=0){
  g.fillStyle=c;g.font='bold '+size+'px Georgia, "Times New Roman", "Bell Serif", "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP",serif';
  g.textAlign=align;g.textBaseline='middle';g.letterSpacing=space+'px';g.fillText(str,x,y,max);g.letterSpacing='0px'
 }
 function grad(x,y,X,Y,...cols){let a=g.createLinearGradient(x,y,X,Y);cols.forEach((c,i)=>a.addColorStop(i/(cols.length-1),c));return a}
 function glow(x,y,r,c,a=1){
  let col=g.createRadialGradient(x,y,0,x,y,r);col.addColorStop(0,c);col.addColorStop(.32,c+'77');col.addColorStop(1,c+'00');
  let old=g.globalAlpha;g.globalAlpha*=a;rect(x-r,y-r,2*r,2*r,col);g.globalAlpha=old
 }
 let num=0,keys=[],whites=[],blacks=[];
 for(let k=song.lo;k<=song.hi;k++)if(!black(k))num++;
 const step=1636/num,drums=[46,109,1811,1874];
 for(let k=song.lo;k<=song.hi;k++){
  let b=black(k),x=142+step*(whites.length+(b?0:.5));keys[k]={k,x,w:b?step*.6:step,b};(b?blacks:whites).push(keys[k])
 }
 const chimes=song.notes.filter(n=>n.p===14&&n.ch!==9);
 function header(t){
  rect(0,0,W,top,grad(0,0,0,106,'#0c0916','#191021'));
  rect(0,top-4,W,4,grad(0,0,W,0,'#584255','#ebce98','#695360','#ddba8d','#46324a'));
  const bells=chimes.length===13?upper(chimes,t):Math.min(13,1+Math.floor(t/song.duration*13));
  g.save();g.translate(67,47);g.lineWidth=2;g.strokeStyle=gold;g.beginPath();g.moveTo(-21,12);g.bezierCurveTo(-8,5,-20,-16,0,-18);g.bezierCurveTo(20,-16,8,5,21,12);g.closePath();g.stroke();
  ellipse(0,-21,3,3,gold);ellipse(0,16,4,4,gold,true);for(let s of [-1,1]){line(22*s,1,22*s,-9,gold,2);line(27*s,6,27*s,-13,muted)}g.restore();
  txt('BELLS',118,31,18,gold,'left',150,5);txt(pad(bells)+'  /  13',410,31,21,ivory,'right',150,2);
  for(let i=0;i<13;i++){let x=125+i*23;if(i<bells)glow(x,70,17,'#ffc462',.48);diamond(x,70,7,10,i<bells?gold:'#786273',i<bells)}
  let title=song.title,sub=song.demo?'THE STARGAZER’S CLOCK TOWER':song.filename.replace(/\.(mid|midi|kar)$/i,'');
  if(sub===title)sub='M I D I';
  let size=title.length>14?32:43,half=clamp(title.length*26+43,194,430);
  for(let d of [-1,1]){
   let x=960+d*half,u=960+d*452;
   line(x,51,u,51,'#ac8a65',1);diamond(x,51,5,6,gold);diamond(u,51,5,6,gold);
   if(half<360){diamond(x+d*43,51,40,8,'#8d6756',false);ellipse(x+d*43,51,40,5,'#594354');diamond(x+d*85,51,4,5,gold);diamond(x+d*114,51,28,3,'#805d4b')}
  }
  txt(title,960,39,size,ivory,'center',half*2-32,6);txt(sub,960,81,16,gold,'center',680,3.4);
  let ix=Math.max(0,upper(song.marks,t)-1),section=song.marks[ix].v;
  txt(section||'演奏',1873,36,30,ivory,'right',392,3);
  let mode=lastAt(song.keys,t).v;
  txt('CHAPTER '+roman(ix+1)+(mode?'    /    '+mode:''),1873,76,19,'#dfcaa7','right',425,2.1)
 }
 function footer(t,speed){
  rect(0,B,W,H-B,'#0c0916');line(0,B,W,B,'#6a535e',2);
  for(let [i,x] of [50,261,399,550,718,922,1094].entries()){glow(x,1045,13,colors[i],.4);diamond(x,1045,6.6,10,colors[i]);txt(labels[i],x+19,1045,19.5,'#f2e6df','left',175,1)}
  for(let x of [1310,1560])line(x,1026,x,1064,'#665365',1.3);
  txt(Math.round(lastAt(song.tempo,t).v*speed)+' BPM',1380,1046,23,ivory,'center',120,1);
  txt(lastAt(song.meter,t).v,1498,1046,21,gold,'center',92,1.5);
  txt(timeStr(t),1700,1045,29,ivory,'center',125,2);txt('/',1775,1045,24,muted);txt(timeStr(Math.round(song.duration)),1838,1046,22,'#cdbfae','center',107,1)
 }
 function keyboard(active,pads){
  rect(0,Y,W,B-Y,'#0c0814');
  for(let {x,w,k,b} of [...whites,...blacks]){
   let y=Y+5,h=b?91:134,c=active[k],l=x-w/2+1;
   rect(l,y,w-2,h,b?grad(x-w/2,y,x+w/2,y,'#050512','#292335','#151120','#070612'):grad(x,y,x,y+h,'#918b9f','#ddd6d4','#f6ede2','#fff7e6'));
   if(c)rect(l,y,w-2,h,grad(x,y,x,y+h,c+'ee',c+'94',c+'c8'));
   if(b){rect(l+2,y+h-7,w-6,3,'#ffffff38');rect(l,y+h,w-2,3,'#060412')}
   else{rect(l,y+h-3,w-2,3,'#bfb4ae');if(k%12===0)txt('C'+(k/12-1),x,987,15,'#796665')}
  }
  for(let i=0;i<4;i++){
   let x=drums[i],c=pads[i]?drumColors[i]:'#ae9580';rect(x-30,Y+3,60,135,pads[i]?c+'55':'#130f1e');
   line(x-31,Y+3,x-31,B,'#594453');line(x+31,Y+3,x+31,B,'#594453');
   g.save();g.translate(x,926);
   if(i===0){ellipse(0,0,16,16,c);ellipse(0,0,11,11,c);line(-11,10,-17,20,c,2);line(11,10,17,20,c,2)}
   if(i===1||i===2){ellipse(0,-8,17,5,c);ellipse(0,7,17,5,c);for(let s of [-16,-5,5,16])line(s,-7,s,8,c,1.5);if(i===1)line(-18,-20,7,-6,c,2);else line(0,11,0,22,c,2)}
   if(i===3){ellipse(0,-6,21,5,c,false,-.28);line(0,-19,0,17,c,2);line(0,12,10,20,c);line(0,12,-10,20,c)}
   g.restore();txt(['KICK','SNAR','TOM','CYM'][i],x,980,14,ivory)
  }
  rect(0,Y-2,W,5,grad(0,0,W,0,'#c9a16b','#fffadf','#ffd9a7','#fff7d2','#c8a571'))
 }
 function block(x,y,w,h,c){
  let l=x-w/2;
  rect(l-4,y-2,w+8,h+4,c+'14');rect(l,y,w,h,grad(l,0,l+w,0,c+'dc',c+'77',c+'ac',c+'ca'));
  rect(l,y,w,h,grad(0,y,0,y+h,'#13091e42',c+'37',c+'9a'));
  rect(l+1,y+1,1.7,h-1,'#fffaff75');rect(l,y+h-4,w,4,'#fff9ffab');rect(l,y,w,1.7,c)
 }
 function draw(t,speed=1,mutedGroups=[],ahead=2.04){
  g.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);rect(0,0,W,H,'#0b0716');
  if(img.width)g.drawImage(img,0,top,W,Y-top);
  g.save();g.beginPath();g.rect(0,top,W,Y-top);g.clip();
  g.save();g.translate(960,top+(Y-top)*.405);
  for(let a of [t*.105,t*.009+1.05]){g.save();g.rotate(a);line(0,20,0,-204,'#e5a97085',3);diamond(0,-157,9,29,'#ffc69290',false);diamond(0,-195,4,15,'#e9bf8a8c');g.restore()}
  ellipse(0,0,10,10,gold);ellipse(0,0,4,4,gold,true);g.restore();
  for(let i=0;i<185;i++){
   let x=(i*1783.29)%W+7*Math.sin(t+i),y=Y-((i*i*3.3+t*(5+i%10))%(Y-top));
   g.globalAlpha=.42+.34*Math.sin(t*2+i*31);if(i%8===0)glow(x,y,7,'#ffb466',.8);diamond(x,y,1+i%2,1+i%5,'#ffdba0')
  }
  g.globalAlpha=1;
  for(let x of [0,1778]){rect(x,top,142,Y-top,'#0b07184b');for(let k of [0,72,142])line(x+k,top,x+k,Y,'#d6ac8940',1.6)}
  let active={},pads={},sparks=[],pps=(Y-top)/ahead;
  for(let i=upper(song.notes,t-.32,'maxEnd');i<song.notes.length;i++){
   let n=song.notes[i];if(n.t>t+ahead)break;if(n.end<t-.32||mutedGroups[n.group])continue;
   let d=n.ch===9?drum(n.k):-1,key=keys[n.k],x=d<0?key.x:drums[d],c=d<0?colors[n.group]:drumColors[d];
   let y=Y-(n.t-t)*pps,lit=t>=n.t&&t<(d<0?n.end:n.t+.105);
   if(lit){if(d<0)active[n.k]=c;else pads[d]=c}
   if(d<0&&n.end>t){let h=Math.max(9,(n.end-n.t)*pps-3);block(x,y-h,Math.max(5,key.w*(key.b?.65:.84)),h,c)}
   if(d>=0&&y<Y+9){glow(x,y,28,c,.16);diamond(x,y,25,7,c);rect(x-17,y-5,34,10,c);rect(x-16,y,32,3,'#ffffff92')}
   if(lit||t>=n.t&&t<n.t+.32)sparks.push([x,c,t-n.t,lit])
  }
  rect(0,top,W,83,grad(0,top,0,top+83,'#080616bb','#08061600'));g.restore();
  keyboard(active,pads);
  g.save();g.globalCompositeOperation='lighter';
  for(let [x,c,age,lit] of sparks){
   let a=Math.max(0,1-age/.32);
   if(lit||a){let r=27+43*a;glow(x,Y,r,c,.41+.5*a);glow(x,Y,r*.44,c,.9);diamond(x,Y,5,25*a+4,'#ffffff70');diamond(x,Y,45*a+12,2.5,c)}
   if(a>0){g.globalAlpha=a;for(let j=1;j<=10;j++){
    let u=x+Math.sin(j*45+x)*(1-a)*55,v=Y-(1-a)*(40+j*9);
    diamond(u,v,1+j%2,2+j%4,c)
   }g.globalAlpha=1}
  }
  g.restore();header(t);footer(t,speed)
 }
 return draw
}

  return {
    readMidi,
    upper,
    lastAt,
    clamp,
    readBank,
    stage,
    Engine,
    labels,
    colors,
    drumColors,
    GROUP_COUNT: 8,
    STAGE_WIDTH: 1920,
    STAGE_HEIGHT: 1080,
  };
}
