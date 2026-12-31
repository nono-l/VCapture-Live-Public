import React from '/runtime/react.js';
import htm from '/runtime/htm.js';
const html=htm.bind(React.createElement);
function SampleSources({ refresh }) {
  const api = window.StudioHubs;
  if (!api) return null;
  const [cfg, set] = (0, React.useState)(() => JSON.parse(api.config()));
  const [draft, edit] = (0, React.useState)("");
  const [notice, say] = (0, React.useState)("");
  const [remove, ask] = (0, React.useState)("");
  function change(op, value) {
    const next = JSON.parse(api.update(op, value));
    set(next);
    ask("");
    if (next.error) {
      say(next.error);
      return;
    }
    if (op === "add") edit("");
    say(op === "remove" ? "\u767B\u9332\u3092\u524A\u9664\u3057\u307E\u3057\u305F" : op === "add" ? "\u8AAD\u307F\u8FBC\u307F\u5148\u306B\u8A2D\u5B9A\u3057\u307E\u3057\u305F" : "");
    if (refresh) refresh();
  }
  return html`
    <section data-no-i18n="1" className=${refresh ? "mx-4 mb-3 text-xs" : "p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2.5"}>
      <label className="block font-bold text-zinc-200">${refresh ? "\u8AAD\u307F\u8FBC\u307F\u5148" : "\u516C\u5F0F\u30B5\u30F3\u30D7\u30EB\u30CF\u30D6"}
        <select aria-label="公式サンプルハブ" value=${cfg.active}
          onChange=${(e) => change("use", e.target.value)}
          className="mt-1 block w-full min-w-0 rounded-lg border border-zinc-600 bg-zinc-950 px-2 py-2.5 text-xs font-normal text-zinc-100">
          ${cfg.bases.map((u, i) => html`<option key=${u} value=${u}>${u}${i === 0 ? "\uFF08\u6A19\u6E96\uFF09" : ""}</option>`)}
        </select>
      </label>
      ${!refresh && html`
        <p className="text-[11px] leading-relaxed text-zinc-400">「読込 → 公式サンプル」で使うハブを選べます。信頼できるハブのURLを登録してください。</p>
        <div className="flex gap-2 items-center">
          <input type="url" inputMode="url" aria-label="ハブのURL" placeholder="https://example.com/hub/"
            autoCapitalize="none" autoComplete="off" spellCheck=${false} maxLength=${1024}
            className="min-w-0 flex-1 rounded-lg border border-zinc-600 bg-zinc-950 text-zinc-100 p-2.5 text-sm"
            value=${draft} onInput=${(e) => {
    edit(e.target.value);
    say("");
    ask("");
  }}
            onKeyDown=${(e) => {
    e.stopPropagation();
    if (e.key === "Enter" && draft.trim()) {
      e.preventDefault();
      change("add", draft);
    }
  }} />
          <button type="button" onClick=${() => change("add", draft)} disabled=${!draft.trim()}
            className="py-2.5 px-4 rounded-lg bg-rose-600 text-white font-bold disabled:opacity-40">追加</button>
        </div>
        ${cfg.active !== cfg.bases[0] && html`
          <div className="flex gap-2 flex-wrap items-center text-[11px]">
            <button type="button" className="rounded-lg px-3 py-2 bg-zinc-800 text-zinc-200" onClick=${() => change("use", cfg.bases[0])}>標準に戻す</button>
            ${remove ? html`
              <button type="button" className="rounded-lg px-3 py-2 bg-rose-900 text-white" onClick=${() => change("remove", remove)}>削除を確定</button>
              <button type="button" className="px-2 py-2" onClick=${() => ask("")}>取消</button>
            ` : html`<button type="button" className="px-2 py-2 text-rose-300" onClick=${() => ask(cfg.active)}>選択中の登録を削除</button>`}
          </div>
        `}
      `}
      ${notice && html`<p role="status" className=${cfg.error ? "text-rose-300" : "text-emerald-300"}>${notice}</p>`}
    </section>
  `;
}
function sampleSnapshot(key) {
  try { return key && window.StudioHubs?.progress ? JSON.parse(window.StudioHubs.progress(key)) : {}; }
  catch { return {}; }
}
function sampleFailure(stat) {
  if (stat.http) return 'ハブからの応答は HTTP ' + stat.http + ' でした。';
  return ({
    timeout: '通信がタイムアウトしました。電波状況を確認して再試行してください。',
    unknown: 'ハブのアドレスを確認できません。通信状態と読み込み先を確認してください。',
    tls: 'ハブとの安全な接続を確認できませんでした。',
    invalid: '一覧の形式を確認できません。読み込み先を確認してください。',
    partial: 'データが途中で途切れました。もう一度お試しください。',
    error: 'ハブと通信できませんでした。読み込み先と接続を確認してください。'
  })[stat.phase] || '';
}
function SampleMeter({ ticket, zip = false, retry }) {
  const [stat, update] = React.useState(() => sampleSnapshot(ticket));
  React.useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => {
      const next = sampleSnapshot(ticket);
      if (!next.phase) next.elapsed = performance.now() - start;
      update(next);
    }, 300);
    return () => clearInterval(timer);
  }, [ticket]);
  const n = stat.received || 0, total = stat.total || 0;
  const sec = Math.floor((stat.elapsed || 0) / 1000);
  const idle = Math.floor((stat.idle ?? stat.elapsed ?? 0) / 1000);
  const slow = idle >= 5 && !['done','verify','closed'].includes(stat.phase);
  const pct = total > 0 ? Math.min(100, Math.floor(100 * n / total)) : null;
  const label = zip ? '作品ZIP' : 'サンプル一覧';
  const error = sampleFailure(stat);
  const stage = error ? '通信エラー' :
    stat.phase === 'done' ? (zip ? 'ZIP受信完了' : '一覧を表示中') :
    stat.phase === 'verify' ? '一覧の内容を確認中' :
    stat.phase === 'closed' ? '読み込み方法を確認中' :
    stat.phase === 'dns' ? 'ハブのアドレスを確認中' :
    stat.phase === 'connect' ? 'ハブに接続中' :
    stat.phase === 'response' ? 'ハブの応答待ち' :
    stat.phase === 'body' ? (n ? (slow ? '続きのデータ待ち' : label + 'を受信中') : '最初のデータ待ち') :
    '取得を開始しています';
  const size = x => x >= 1048576 ? (x/1048576).toFixed(2)+' MB' :
    x >= 1024 ? (x/1024).toFixed(1)+' KB' : x+' B';
  const color = error ? '#fda4af' : slow ? '#fcd68a' : '#74e4ce';
  return html`
    <section data-no-i18n="1" data-meter=${zip?'zip':'catalog'}
      style=${{padding:'14px',background:'#101014',border:'1px solid #39393f',borderRadius:'13px',fontSize:'12px',fontVariantNumeric:'tabular-nums'}}>
      <div style=${{display:'flex',alignItems:'center',gap:'8px'}}>
        ${!error && stat.phase !== 'done' && html`<span className="animate-spin" style=${{width:'14px',height:'14px',flexShrink:0,border:'2px solid #45454c',borderTopColor:color,borderRadius:'50%'}}></span>`}
        <strong role="status" style=${{flex:1,color:'#f4f4f5',fontSize:'13px'}}>${stage}</strong>
        ${pct !== null && html`<strong style=${{fontSize:'16px',color}}>${pct}%</strong>`}
      </div>
      ${pct !== null && html`<div role="progressbar" aria-label=${label+'の受信率'} aria-valuenow=${pct} aria-valuemin="0" aria-valuemax="100"
        style=${{marginTop:'10px',height:'5px',overflow:'hidden',background:'#33333b',borderRadius:'6px'}}>
        <div style=${{width:pct+'%',height:'100%',background:color,transition:'width .2s'}}></div></div>`}
      <div style=${{display:'flex',flexWrap:'wrap',justifyContent:'space-between',gap:'4px',marginTop:'9px',color:'#c8c8d3'}}>
        <span>受信 ${size(n)}${total>0?' / '+size(total):''}</span><span>経過 ${sec}秒</span>
      </div>
      ${(slow || error) && html`<div style=${{marginTop:'9px',color,lineHeight:1.6}}>
        ${error || (n ? '最後の受信から '+idle+'秒' : 'まだデータが届いていません。')}
        ${!zip && !error && html`<button type="button" onClick=${retry} style=${{display:'block',width:'100%',marginTop:'9px',padding:'10px',borderRadius:'8px',background:'#303037',color:'#fafafa',fontWeight:'bold'}}>接続し直す</button>`}
      </div>`}
    </section>`;
}

export {SampleSources,SampleMeter,sampleSnapshot,sampleFailure};
