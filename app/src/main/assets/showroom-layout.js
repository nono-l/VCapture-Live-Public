/* Local presentation and explicit vote-tab selection. Native code receives a status and counts, never page content. */
((op, x, y) => {
  'use strict';
  if (window !== window.top || location.protocol !== 'https:' || location.port ||
      !['www.showroom-live.com','showroom-live.com'].includes(location.hostname)) return 'blocked';
  const id = '__vCaptureLayout082';
  const st = window[id] || (window[id] = {hidden:[], chain:[], index:0, focus:null, mode:0, raised:[]});
  const hideAttr='data-vcapture-082-hidden', frontAttr='data-vcapture-082-front',
        highAttr='data-vcapture-082-raised';
  const doc=document, body=doc.body;
  if(!body) return 'blocked';
  const vw=()=>window.visualViewport ? visualViewport.width : innerWidth;
  const vh=()=>window.visualViewport ? visualViewport.height : innerHeight;
  const vx=()=>window.visualViewport ? visualViewport.offsetLeft : 0;
  const vy=()=>window.visualViewport ? visualViewport.offsetTop : 0;
  function clear(){
    if(st.frame) st.frame.remove();
    st.frame=null; st.chain=[]; st.index=0;
  }
  function unfront(){
    if(st.fit){
      if(window.visualViewport){
        visualViewport.removeEventListener('resize',st.fit);
        visualViewport.removeEventListener('scroll',st.fit);
      }
      st.fit=null;
    }
    if(st.focus)st.focus.removeAttribute(frontAttr);
    for(const e of st.raised)e.removeAttribute(highAttr);
    st.focus=null; st.mode=0; st.raised=[];
  }
  function restore(item){
    item.el.removeAttribute(hideAttr);
    if(item.el.style.getPropertyValue('display')==='none' &&
       item.el.style.getPropertyPriority('display')==='important'){
      if(item.display)item.el.style.setProperty('display',item.display,item.priority);
      else item.el.style.removeProperty('display');
    }
  }
  function visible(e){
    const r=e.getBoundingClientRect(), style=getComputedStyle(e);
    return r.width>0 && r.height>0 && style.visibility!=='hidden' && style.display!=='none';
  }
  function floating(e){
    const style=getComputedStyle(e);
    return e.matches('[role=dialog],dialog,.modal') || ['absolute','fixed','sticky'].includes(style.position);
  }
  function candidates(e,live=false){
    const chain=[];
    for(;e && e!==body && e!==doc.documentElement;e=e.parentElement){
      if(!(e instanceof HTMLElement) || (!/^(DIV|SPAN|SECTION|ASIDE|ARTICLE|P|LI|UL|OL|FIGURE|IMG)$/.test(e.tagName) && !(live && e.matches('button,a,input[type=button],input[type=submit]'))) || !visible(e))continue;
      const r=e.getBoundingClientRect();
      if(r.width<4 || r.height<4)continue;
      if(e.parentElement===body && !floating(e) && r.width>=vw()*.96 && r.height>=vh()*.96)continue;
      chain.push(e);
    }
    return chain;
  }
  function highlight(){
    const e=st.chain[st.index];
    if(!e || !e.isConnected || !visible(e)){clear();return 'missing';}
    const r=e.getBoundingClientRect();
    const left=Math.max(vx(),r.left),top=Math.max(vy(),r.top);
    const width=Math.min(vx()+vw(),r.right)-left,height=Math.min(vy()+vh(),r.bottom)-top;
    if(width<=0 || height<=0){clear();return 'missing';}
    if(!st.frame){
      st.frame=doc.createElement('div');
      doc.documentElement.appendChild(st.frame);
    }
    st.frame.style.cssText='all:initial!important;position:fixed!important;display:block!important;'+
      'box-sizing:border-box!important;pointer-events:none!important;z-index:2147483647!important;'+
      'border:3px solid #ffab38!important;background:rgba(255,164,42,.21)!important;'+
      'box-shadow:0 0 0 2px #241300 inset!important;'+
      'left:'+left+'px!important;top:'+top+'px!important;width:'+width+'px!important;height:'+height+'px!important';
    st.bounds=[left,top,width,height];
    return 'select:'+(st.index+1)+':'+st.chain.length+':'+((top-vy()+height/2)>vh()/2?'top':'bottom')+':'+e.tagName;
  }
  st.hidden=st.hidden.filter(item=>{
    if(item.el.isConnected)return true;
    restore(item);return false;
  });
  if(st.focus && (!st.focus.isConnected || !visible(st.focus)))unfront();
  if(op==='pick' || op==='pickLive'){
    clear();
    const hit=doc.elementFromPoint(vx()+x*vw(),vy()+y*vh());
    st.chain=candidates(hit,op==='pickLive');
    let choice=st.chain.findIndex(el=>{
      const r=el.getBoundingClientRect();
      return floating(el) && r.width>=68 && r.height>=28 && r.width*r.height<vw()*vh()*.9;
    });
    if(choice<0)choice=st.chain.findIndex(el=>{
      const r=el.getBoundingClientRect();return r.width>=52 && r.height>=24;
    });
    st.index=Math.max(0,choice);
    return highlight();
  }
  if(op==='outer' || op==='inner'){
    st.index=Math.max(0,Math.min(st.chain.length-1,st.index+(op==='outer'?1:-1)));
    return highlight();
  }
  let chosen=null;
  if(op==='hide' || op==='raisePoll' || op==='raiseLive'){
    const e=st.chain[st.index],old=st.bounds;
    if(!e || !e.isConnected || !visible(e)){clear();return 'missing';}
    const check=highlight();
    if(!check.startsWith('select:') || old.some((v,i)=>Math.abs(v-st.bounds[i])>6)){clear();return 'moved';}
    if(op==='raisePoll' || op==='raiseLive'){chosen=e;clear();}
    else{
      if(st.hidden.length>=8){clear();return 'limit';}
      const item={el:e,display:e.style.getPropertyValue('display'),priority:e.style.getPropertyPriority('display')};
      clear();
      e.setAttribute(hideAttr,'');
      e.style.setProperty('display','none','important');
      st.hidden.push(item);
      if(st.focus && e.contains(st.focus))unfront();
    }
  }
  if(op==='cancel')clear();
  if(op==='undo' || op==='reset'){
    clear();
    if(!st.hidden.length && op==='undo')return 'empty';
    if(st.hidden.length)restore(st.hidden.pop());
    if(op==='reset'){
      while(st.hidden.length)restore(st.hidden.pop());
      unfront();
    }
  }
  function findObs(){
    // Find a visible heading or tab. Never read or copy field values.
    const labels=body.querySelectorAll('h1,h2,h3,h4,h5,h6,legend,label,li,span,div,dt,th,p,a,button,[role=tab]');
    let target=null,best=-1;
    for(const e of labels){
      if(e.childElementCount || e.closest('input,textarea,[contenteditable=true],pre,code'))continue;
      if(!e.firstChild || e.firstChild.nodeType!==3 || e.firstChild.length>42)continue;
      const label=e.firstChild.data.trim().replace(/\s/g,'');
      const score=/^外部エンコーダー?設定$|^ExternalEncoderSettings?$/i.test(label)?3:
        /^(OBS|OBSStudio|OBS設定)$/i.test(label)?2:/^(OBS)?(アクセスキー|AccessKey)$/i.test(label)?1:0;
      if(score<=best || score===0 || !visible(e))continue;
      const parent=candidates(e.parentElement).find(el=>{
        if(!/^(DIV|SPAN|SECTION|ARTICLE|ASIDE)$/.test(el.tagName))return false;
        const rect=el.getBoundingClientRect();
        return floating(el) && rect.width>=170 && rect.height>=76 && rect.height<Math.max(innerHeight*1.6,1200)
            && !(rect.width>=innerWidth*.97 && rect.height>=innerHeight*.97);
      });
      if(parent){target=parent;best=score;}
      if(best===3)break;
    }
    return target;
  }
  const excluded='textarea,select,[contenteditable],pre,code,[role=log],[role=feed],.chat,.comment,[class*="comment" i],[class*="chat-" i],[id*="comment" i],[aria-hidden=true],[inert]';
  const compact=t=>(t||'').replace(/[\s・／/｜|:：&＆]+/g,'');
  // Match short UI labels only. Never read a form field, answer or stream key.
  function labels(e){
    const names=[e.getAttribute('aria-label'),e.getAttribute('title'),e.getAttribute('alt')];
    if(e.matches('input[type=button],input[type=submit]'))names.push(e.getAttribute('value'));
    if(e.childElementCount<=6 && !e.querySelector('input,textarea,select,[contenteditable]')){
      names.push(e.textContent);
      const image=e.querySelector('img[alt]');
      if(image)names.push(image.alt);
    }
    return names.filter(t=>t && t.length<=42).map(compact);
  }
  function voteTab(){
    const selectors='[role=tab],[role=button],button,a,li,dt,div,span,label,[data-tab]';
    let winner=null,best=0;
    for(const e of body.querySelectorAll(selectors)){
      if(e.closest(excluded) || !labels(e).includes('投票テロップ') || !visible(e))continue;
      const parent=e.parentElement;
      const neighbors=parent && Array.from(parent.children).some(n=>n!==e &&
        labels(n).some(t=>/^(WELCOMEコメント|ライブタグ設定|ライブテーマ|スペシャルギフト)$/i.test(t)));
      const tab=e.matches('[role=tab],[data-tab]') || /tab/i.test(e.className+' '+e.id);
      const group=e.closest('[role=tablist],.tabs,.tab,ul,ol,nav') || /tab/i.test(parent.className);
      const score=(tab?10:0)+(neighbors?8:0)+(group?3:0)+(e.matches('button,a,[role=button]')?5:0);
      if(score<=best || (!tab && !neighbors && !group && !e.matches('button,a,[role=button]')))continue;
      // Prefer the actual control when the label is wrapped in a list item.
      const control=e.closest('button,a,[role=tab]') || e.querySelector('button,a,[role=tab]') || e;
      if(!visible(control) || !labels(control).includes('投票テロップ'))continue;
      winner=control;best=score;
    }
    return winner;
  }
  function openVoteTab(){
    let tab=voteTab();
    if(!tab)return null;
    const wrapper=tab.closest('li,[role=tab]') || tab;
    const selected='[aria-selected=true],[aria-pressed=true],[aria-current=true],.active,.selected,.is-active,.is-selected,.current,.on';
    const link=tab.closest('a[href]'), button=tab.closest('button');
    const actionLabel=labels(tab).some(t=>/開始|終了|送信|実施|投票する/.test(t));
    if(!actionLabel && !tab.matches(selected) && !wrapper.matches(selected) &&
       !tab.closest('label,[disabled],[aria-disabled=true],.disabled,[inert]') &&
       !(button && button.form && button.type!=='button') &&
       (!link || /^(?:#.*|javascript:void\(0\);?)?$/i.test(link.getAttribute('href').trim()))){
      // This is the only automatic click. Never activate a launch, vote or submission control.
      tab.click();
      if(!tab.isConnected || !visible(tab))tab=voteTab();
    }
    return tab;
  }
  function voteWindow(tab){
    if(!tab)return null;
    let fallback=null;
    for(let p=tab.parentElement;p && p!==body;p=p.parentElement){
      if(!p.matches('div,section,aside,article,form,fieldset,dialog,[role=dialog]') || !visible(p))continue;
      const r=p.getBoundingClientRect();
      if(r.width<112 || r.height<76 || p.matches('[role=tablist]'))continue;
      if(floating(p))return p;
      if(!fallback && (p.querySelector('[role=tabpanel],textarea,input,select') || r.height>=130))fallback=p;
    }
    return fallback;
  }
  function findLive(){
    // Raise the original control, keeping its listeners and disabled state intact.
    let best=-1,target=null;
    const control='button,a,[role=button],input[type=button],input[type=submit],[onclick]';
    for(const e of body.querySelectorAll(control+',div,span,li,img[alt],[aria-label]')){
      if(e.closest(excluded))continue;
      const names=labels(e);
      const regular=names.some(t=>/^(?:(?:ライブ|生)?配信|ライブ|LIVE|放送)(?:を)?(?:開始|スタート|終了|停止|終わる|始める|終える)(?:する)?$|^(?:GoLive|StartLive|EndLive|StopLive)$/i.test(t));
      if(!regular && !names.some(t=>/^(?:ライブ|生)?配信する$|^ライブをする$/.test(t)))continue;
      const el=e.closest(control) || e;
      if(!visible(el))continue;
      const key=el.id+' '+el.getAttribute('class');
      const styled=/(?:btn|button|live|broadcast|stream|start|stop|finish)/i.test(key);
      const score=(regular?20:0)+(el.matches(control)?10:0)+(styled?5:0)+
        (el.matches('button,input,[role=button]')?3:0)+(getComputedStyle(el).cursor==='pointer'?2:0)-
        (el.closest('nav,header,[role=navigation]')?6:0);
      if(score>best){target=el;best=score;}
    }
    return target;
  }
  function findPoll(){
    const ignored='input,'+excluded;
    const panel='div,span,section,aside,article,form,fieldset,dialog,[role=dialog],[role=tabpanel]';
    const title=/^(?:アンケート|投票)(?:の)?(?:設定|機能|管理|開始|終了|を開始|を終了|を作成|を実施|受付中|結果|中|パネル|数|テロップ)?$|^テロップ投票$|^(?:poll|survey|vote|voting|questionnaire|enquete)(?:settings?|results?)?$/i;
    const key=/(?:^|[^a-z])(?:enqu[eê]te|questionnaire|poll|survey|vote|voting)(?:$|[^a-z]|panel|window|modal|box|area|dialog|form|setting|tool|container|wrapper)/i;
    let best=-1,target=null;
    const matches=e=>key.test(e.id+' '+e.getAttribute('class'));
    for(const e of body.querySelectorAll('h1,h2,h3,h4,h5,h6,header,legend,label,li,span,strong,b,div,dt,th,p,a,button,section,aside,article,form,fieldset,dialog,[role=tab],[role=dialog],[aria-label],[title],img[alt]')){
      if(e.closest(ignored))continue;
      const tagged=matches(e);
      const named=[e.getAttribute('aria-label'),e.title,e.getAttribute('alt')].some(t=>t && t.length<=42 && title.test(compact(t)));
      let text='';
      if(e.childNodes.length<=6){
        for(const node of e.childNodes){
          if(node.nodeType===3 && node.length<=42)text+=node.data;
        }
      }
      if(!named && !tagged && !title.test(compact(text)))continue;
      if(!visible(e) || e.closest('[aria-hidden=true],[inert]'))continue;
      const launcher=e.closest('a,button,[role=button],[role=tab]');
      if(launcher && best<1){target=launcher;best=1;}
      for(let p=e;p && p!==body;p=p.parentElement){
        if(!p.matches(panel) || !visible(p))continue;
        const r=p.getBoundingClientRect();
        if(r.width<112 || r.height<54 || r.width>=innerWidth*.97 && r.height>=innerHeight*.97 && !p.matches('dialog,[role=dialog]'))continue;
        const specific=matches(p),floatingPanel=floating(p),controls=!!p.querySelector('button,select,input,textarea,[role=tab]');
        if(!specific && !floatingPanel && !controls && !p.matches('[role=tabpanel],section,aside,fieldset'))continue;
        if(!specific && !floatingPanel && r.width*r.height>innerWidth*innerHeight*.95)continue;
        const score=(specific?8:0)+(floatingPanel?4:0)+(controls?3:0)+(p.matches('dialog,[role=dialog],[role=tabpanel],form')?4:0)+
          (e.matches('h1,h2,h3,h4,h5,h6,legend,header,[role=heading]')?3:0)+(r.height>=105?2:0);
        if(score>best){target=p;best=score;}
        if(specific || floatingPanel || p.matches('dialog,[role=dialog]'))break;
      }
    }
    return target;
  }
  if(op==='front' || op==='poll' || op==='raisePoll' || op==='live' || op==='raiseLive'){
    clear();
    const mode=op==='front'?1:op==='live' || op==='raiseLive'?3:2;
    if(!chosen && st.mode===mode){unfront();}
    else{
      const tab=op==='poll'?openVoteTab():null;
      const target=chosen || (mode===1?findObs():mode===3?findLive():voteWindow(tab) || findPoll() || tab);
      if(!target)return 'notfound';
      unfront();
      if(!st.sheet || !st.sheet.isConnected){
        st.sheet=doc.createElement('style');
        (doc.head||doc.documentElement).appendChild(st.sheet);
      }
      st.fit=()=>{
        if(!st.focus || !st.focus.isConnected){unfront();return;}
        const rule='['+highAttr+']{z-index:2147483644!important;overflow:visible!important;transform:none!important;filter:none!important;perspective:none!important;contain:none!important;will-change:auto!important;clip-path:none!important}'+
          '['+frontAttr+']{position:fixed!important;z-index:2147483645!important;'+
          'top:'+(vy()+12)+'px!important;left:'+(vx()+12)+'px!important;right:auto!important;bottom:auto!important;'+
          'transform:none!important;margin:0!important;'+
          'box-sizing:border-box!important;max-height:'+Math.max(48,vh()-24)+'px!important;'+
          'max-width:'+Math.max(48,vw()-24)+'px!important;min-width:0!important;min-height:0!important;'+
          (mode===3?'min-height:44px!important;min-width:96px!important;white-space:normal!important;':'')+
          'overflow:auto!important;box-shadow:0 0 0 3px #71ebc9!important}';
        if(st.sheet.textContent!==rule)st.sheet.textContent=rule;
      };
      for(let p=target.parentElement;p && p!==body;p=p.parentElement){
        st.raised.push(p);p.setAttribute(highAttr,'');
      }
      target.setAttribute(frontAttr,'');st.focus=target;st.mode=mode;
      st.fit();
      if(window.visualViewport){
        visualViewport.addEventListener('resize',st.fit);
        visualViewport.addEventListener('scroll',st.fit);
      }
    }
  }
  return 'ok:'+st.hidden.length+':'+st.mode;
})
