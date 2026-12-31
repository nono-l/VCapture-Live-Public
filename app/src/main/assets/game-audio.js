// A 48 kHz stereo tap for the isolated game page. Browser audio elements are not intercepted.
(() => {
  const Native = window.AudioContext || window.webkitAudioContext;
  if (!Native || !window.AudioNode) return;
  const outputs = new WeakMap(), monitors = new Set();
  const connect = AudioNode.prototype.connect;
  const disconnect = AudioNode.prototype.disconnect;
  let live = false, monitor = false;
  window.vcGameAudio = (send, listen) => {
    live = !!send; monitor = !!listen;
    for (const g of monitors) g.gain.value = monitor ? 1 : 0;
  };
  function tap(ctx) {
    const mix = ctx.createGain(), local = ctx.createGain();
    local.gain.value = monitor ? 1 : 0;
    connect.call(mix,local);connect.call(local,ctx.destination);
    if (ctx.sampleRate === 48000 && ctx.createScriptProcessor) {
      const proc = ctx.createScriptProcessor(2048, 2, 2);
      const raw = new Int16Array(4096), bytes = new Uint8Array(raw.buffer);
      proc.onaudioprocess = event => {
        if (!live || !window.GameSound) return;
        for (let ch=0;ch<2;ch++) {
          const data = event.inputBuffer.getChannelData(ch);
          for (let i=0;i<2048;i++) raw[2*i+ch] = Math.max(-32768,Math.min(32767,data[i]*32767));
        }
        window.GameSound.pcm(btoa(String.fromCharCode(...bytes)));
      };
      connect.call(mix,proc);connect.call(proc,ctx.destination);
    }
    outputs.set(ctx.destination,mix);monitors.add(local);
    ctx.addEventListener('statechange',()=>{ if (ctx.state==='closed') monitors.delete(local); });
  }
  class GameContext extends Native {
    constructor(options) {
      super({...options,sampleRate:48000});
      tap(this);
    }
  }
  AudioNode.prototype.connect = function(target,...rest) {
    const result = connect.call(this,outputs.get(target)||target,...rest);
    return outputs.has(target)?target:result;
  };
  AudioNode.prototype.disconnect = function(...args) {
    if (outputs.has(args[0])) args[0]=outputs.get(args[0]);
    return disconnect.apply(this,args);
  };
  window.AudioContext=GameContext;
  if(window.webkitAudioContext)window.webkitAudioContext=GameContext;
})();
