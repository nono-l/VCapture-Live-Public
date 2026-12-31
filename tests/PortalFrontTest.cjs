/* Offline DOM doubles for the bundled WebView script. Does not emulate the CSS renderer. */
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync(__dirname+'/../app/src/main/assets/showroom-layout.js','utf8');
const clicks=[];
class Element{
  constructor(tag='div',attrs={},text='',kids=[]){
    this.tagName=tag.toUpperCase();this.a=attrs;this.id=attrs.id||'';this.className=attrs.class||'';
    this.own=text;this.children=[];this.style={};this.isConnected=true;
    kids.forEach(n=>this.appendChild(n));
  }
  get textContent(){return this.own+this.children.map(e=>e.textContent).join('')}
  set textContent(v){this.own=v}
  get firstChild(){return this.childNodes[0]}
  get childNodes(){return this.own?[{nodeType:3,data:this.own,length:this.own.length},...this.children]:this.children}
  get childElementCount(){return this.children.length}
  get type(){return this.a.type||'submit'}
  get form(){return this.closest('form')}
  get alt(){return this.a.alt}
  get title(){return this.a.title}
  get value(){throw Error('field value accessed')}
  getAttribute(k){return this.a[k]??null}
  setAttribute(k,v){this.a[k]=v}
  removeAttribute(k){delete this.a[k]}
  appendChild(k){this.children.push(k); k.parentElement=this}
  remove(){this.parentElement.children=this.parentElement.children.filter(k=>k!==this);this.isConnected=false}
  contains(el){return el===this||this.children.some(e=>e.contains(el))}
  matches(q){
    return q.split(',').some(s=>{
      if(s[0]==='.')return this.className.split(' ').includes(s.slice(1));
      let m=s.match(/^([\w-]+)?(?:\[([\w-]+)(?:(\*?=)"?([\w-]+)"?( i)?)?\])?$/);
      if(!m)throw Error('unknown selector '+s);
      let [,tag,attr,cond,val,ic]=m;
      if(tag && tag!==this.tagName.toLowerCase())return false;
      if(!attr)return true;
      const v=this.getAttribute(attr);
      if(v===null)return false;
      if(!cond)return true;
      return cond==='*='?(ic?v.toLowerCase():v).includes(val):v===val;
    })
  }
  closest(q){return this.matches(q)?this:this.parentElement?.closest(q)||null}
  querySelectorAll(q){return this.children.flatMap(n=>[...(n.matches(q)?[n]:[]),...n.querySelectorAll(q)])}
  querySelector(q){return this.querySelectorAll(q)[0]||null}
  getBoundingClientRect(){
    const front=this.getAttribute('data-vcapture-082-front')!==null;
    let width=this.a.hidden?0:this.a.w||120,height=this.a.h||40;
    return {left:10,top:20,right:10+width,bottom:20+height,width,height}
  }
  click(){clicks.push(this.id);if(this.action)this.action()}
}
const e=(tag,a,t,...kids)=>new Element(tag,a,t,kids);
const panel=(id,...kids)=>e('div',{id,pos:'absolute',w:490,h:330},'',...kids);
function fixture(...nodes){
  clicks.length=0;
  const body=e('body',{},'',...nodes),head=e('head'),root=e('html',{},'',head,body);
  const document={body,head,documentElement:root,createElement:tag=>e(tag)};
  const w={document,innerWidth:360,innerHeight:700,HTMLElement:Element,
    location:{hostname:'www.showroom-live.com',port:'',protocol:'https:'},
    getComputedStyle:n=>({position:n.a.pos||'static',visibility:'visible',display:'block',cursor:'auto'})};
  w.window=w;w.top=w;
  const act=vm.runInNewContext(script,w);
  return {act:op=>act(op,.1,.05),front:()=>body.querySelector('[data-vcapture-082-front]')?.id,
          hit:n=>document.elementFromPoint=()=>n,w}
}
for(const vote of [
 e('li',{id:'v'},'投票テロップ'),
 e('button',{id:'v',role:'tab'},'',e('span',{},'投票'),e('span',{},'テロップ')),
 e('a',{id:'v',href:'#vote'},'投票／テロップ'),
 e('div',{id:'v',class:'panel-tab'},'投票 テロップ'),
 e('button',{id:'v','aria-label':'投票テロップ'},''),
 e('button',{id:'v'},'',e('img',{alt:'投票テロップ'}))
]){
  vote.action=()=>vote.setAttribute('aria-selected','true');
  const welcome=e('li',{class:'active'},'WELCOMEコメント');
  const poll=panel('poll',e('ul',{},'',vote,welcome),e('button',{id:'start'},'投票開始'),e('button',{id:'end'},'投票終了'),e('input',{type:'password'}));
  const live=e('button',{id:'real'},'',e('span',{},'ライブ'),e('span',{},'開始'));
  const {act,front,hit,w}=fixture(e('nav',{},'',e('a',{id:'nav'},'配信する')),
    panel('obs',e('h2',{},'外部エンコーダ設定')),e('div',{role:'log'},'',e('button',{id:'fake'},'ライブ開始'),e('button',{role:'tab'},'投票テロップ')),
    panel('ad',e('button',{id:'ad-btn'},'イベントに参加する')),poll,live);
  assert.equal(act('poll'),'ok:0:2');assert.equal(front(),'poll');assert.deepEqual(clicks,['v']);
  assert.equal(act('live'),'ok:0:3');assert.equal(front(),'real');assert.deepEqual(clicks,['v']);
  assert.equal(act('front'),'ok:0:1');assert.equal(front(),'obs');
  assert.equal(act('poll'),'ok:0:2');assert.equal(front(),'poll');assert.deepEqual(clicks,['v']);
  assert.equal(act('poll'),'ok:0:0');assert.equal(front(),undefined);
  hit(live);assert.match(act('pickLive'),/^select:.*:BUTTON$/);assert.equal(act('raiseLive'),'ok:0:3');
  assert.equal(front(),'real');assert.equal(act('live'),'ok:0:0');
  assert.deepEqual(clicks,['v']);w.location.hostname='example.invalid';assert.equal(act('live'),'blocked');assert.equal(act('poll'),'blocked');
}
for(const label of ['ライブ開始','配信を開始する','ライブ配信開始','ライブ終了','配信停止','配信する','Go Live','ライブを終了する']){
  const target=e('button',{id:'live',disabled:''},label);
  const {act,front}=fixture(target);
  assert.equal(act('live'),'ok:0:3',label);assert.equal(front(),'live');assert.deepEqual(clicks,[]);
  assert.equal(target.getAttribute('disabled'),'');assert.equal(act('reset'),'ok:0:0');
}
for(const target of [e('a',{href:'https://example.invalid/',role:'tab'},'投票テロップ'),
  e('form',{},'',e('button',{},'投票テロップ')),e('button',{disabled:''},'投票テロップ'),
  e('button',{},'投票開始'),e('button',{},'投票終了'),e('button',{role:'tab','aria-selected':'true'},'投票テロップ')]){
  const {act}=fixture(panel('box',target));act('poll');assert.deepEqual(clicks,[]);
}
const change=e('button',{role:'tab',id:'vote'},'投票テロップ');
const host=panel('before',change);
const re=fixture(host);
change.action=()=>{host.parentElement.appendChild(panel('after',e('button',{role:'tab',class:'selected'},'投票テロップ')));host.remove();change.isConnected=false};
assert.equal(re.act('poll'),'ok:0:2');assert.equal(re.front(),'after');assert.deepEqual(clicks,['vote']);
const no=fixture(e('textarea',{},'ライブ開始'),e('button',{},'投票開始'),e('button',{},'配信設定'));
assert.equal(no.act('live'),'notfound');
console.log('PASS exact vote tabs, rerender, already selected, no auto-submit, live labels, manual, OBS, restore, disabled, chat and origin');
