// Exercise the bundled remote UI renderer and button callbacks without a browser.
const fs=require("fs"),vm=require("vm"),assert=require("assert");
const html=fs.readFileSync(__dirname+"/../app/src/main/assets/lan/remote.html","utf8");
const code=html.slice(html.indexOf('function el('),html.indexOf('const mic=',html.indexOf('function el(')))+html.slice(html.indexOf('function draw(m)'),html.indexOf('async function refresh('));
class Element {
 constructor(){this.children=[];this.dataset={};}
 append(...nodes){for(const n of nodes)this.insertBefore(n,null)}
 insertBefore(n,b){n.remove();this.children.splice(b==null?this.children.length:this.children.indexOf(b),0,n);n.parent=this}
 remove(){if(this.parent){let a=this.parent.children;a.splice(a.indexOf(this),1);this.parent=null}}
}
const rows=new Element(),ops=[],ctx={kind:4,done:false,rows,document:{createElement:()=>new Element()},drawTools(){},$(){return new Element()},act(...args){ops.push(args)}};
vm.runInNewContext(code,ctx);
let entry={id:"987",name:"再訪",text:"テストさんが再訪問",clock:"09:10",shown:false};
const model={rows:[entry],overlay:true,paused:false,pages:1,page:0,count:1};
ctx.draw(model);
let card=()=>rows.children[0],key=()=>card().children[2].children[0];
assert.equal(key().textContent,'映す');key().onclick();entry.shown=true;ctx.draw(model);
assert.equal(key().textContent,'映像から消す');key().onclick();
assert.deepEqual(ops,[['visit-show','987'],['visit-hide','987']]);
model.paused=true;ctx.draw(model);assert.equal(card().children.length,2);
model.paused=false;model.overlay=false;ctx.draw(model);assert.equal(card().children.length,2);
assert.equal(card().children[1].textContent,entry.text);
console.log("PASS remote listener show, hide, pause, disabled, selected ID and original message");
