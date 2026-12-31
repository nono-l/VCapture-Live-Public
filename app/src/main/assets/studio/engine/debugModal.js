/**
 * v6.18.33: デバッグコマンドの実行画面（デバッグモードの「📋 貼って実行」から開く）。
 * 貼られた JSON を実行し、結果テキスト（と画像）をコピー・共有できる。
 */
import React, { useState, useEffect, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { parseDebugPaste, runDebugCommands, DEBUG_REFERENCE } from './debugCommands.js?ver=8.4.2';

const html = htm.bind(React.createElement);

export function DebugModal({ isOpen, onClose, autoPaste = null, getContext, onOpenBenchmark, onApplyPatch }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [result, setResult] = useState(null); // { text, files }
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState('');
  const doneRef = useRef(0);
  const runRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !autoPaste?.text || doneRef.current === autoPaste.nonce) return;
    doneRef.current = autoPaste.nonce;
    setText(autoPaste.text);
    const t = setTimeout(() => runRef.current?.(autoPaste.text), 200);
    return () => clearTimeout(t);
  }, [isOpen, autoPaste]);

  if (!isOpen) return null;

  const run = async (src) => {
    if (running) return;
    setMsg('');
    setResult(null);
    let parsed;
    try {
      parsed = parseDebugPaste(src);
    } catch (err) {
      setMsg(`読めませんでした：${err?.message || err}`);
      return;
    }
    if (parsed.kind === 'benchmark') {
      onOpenBenchmark?.(JSON.stringify(parsed.recipe));
      onClose?.();
      return;
    }
    if (parsed.kind === 'patch') {
      if (typeof onApplyPatch !== 'function') {
        setMsg('パッチ適用機能が利用できません');
        return;
      }
      const res = onApplyPatch(src, { sourceLabel: '貼って実行' });
      if (res?.ok) {
        onClose?.();
      } else {
        setMsg(res?.error || 'パッチの適用に失敗しました');
      }
      return;
    }
    setRunning(true);
    try {
      const ctx = getContext?.() || {};
      ctx.openBenchmark = (recipe) => onOpenBenchmark?.(JSON.stringify(recipe));
      const r = await runDebugCommands(parsed, ctx, (i, n, name) => setStatus(`${i + 1}/${n}: ${name} を実行中…`));
      setResult(r);
      setStatus('完了');
    } catch (err) {
      setMsg(`実行できませんでした：${err?.message || err}`);
      setStatus('');
    } finally {
      setRunning(false);
    }
  };
  runRef.current = run;

  const copy = async (t, done) => {
    try {
      await navigator.clipboard.writeText(t);
      setMsg(done);
    } catch (_) {
      setMsg('コピーできませんでした（結果の欄を長押しして選択してください）');
    }
  };
  const share = async () => {
    if (!result) return;
    const data = { title: 'VERMILION STUDIO デバッグ結果', text: result.text, ...(result.files?.length ? { files: result.files } : {}) };
    try {
      if (navigator.canShare && navigator.canShare(data)) await navigator.share(data);
      else if (navigator.share) await navigator.share({ title: data.title, text: result.text });
      else setMsg('この端末では共有シートが使えません。コピーしてください');
    } catch (err) {
      if (err?.name !== 'AbortError') setMsg(`共有できませんでした：${err?.message || err}`);
    }
  };
  const pasteRun = async () => {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      run(t);
    } catch (_) {
      setMsg('クリップボードを読めませんでした。下の欄に貼り付けて「実行」を押してください');
    }
  };

  return html`
    <div className="fixed inset-0 z-[100090] bg-black/85 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-lg max-h-full flex flex-col rounded-2xl border border-amber-700/60 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/90">
          <span className="text-sm font-bold">🧪 デバッグコマンド</span>
          <button onClick=${running ? undefined : onClose} disabled=${running} className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30" title="閉じる">
            <${Icons.X} className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
          <div className="text-[10px] text-zinc-400 leading-relaxed">
            AIから受け取ったデバッグコマンド・差分パッチ（vermilion-studio-patch）・計測レシピ（ベンチマーク）のJSONを実行します。デバッグ結果は「結果をコピー」か「共有」でAIに返してください。
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick=${pasteRun} disabled=${running} className="px-2 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-bold">📋 貼って実行</button>
            <button
              onClick=${() => copy(DEBUG_REFERENCE, 'AI向けリファレンスをコピーしました。AIに貼って、調べたいことを伝えてください')}
              disabled=${running}
              className="px-2 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[11px] font-semibold"
            >AI向けリファレンスをコピー</button>
          </div>
          <textarea
            value=${text}
            onInput=${(e) => setText(e.target.value)}
            disabled=${running}
            placeholder='{"format":"vermilion-debug","commands":[{"cmd":"env"}]}'
            className="w-full h-20 p-2 rounded-lg bg-black/60 border border-zinc-800 text-[10px] font-mono text-zinc-200"
            data-no-i18n
          ></textarea>
          <button
            onClick=${() => run(text)}
            disabled=${running || !text.trim()}
            className="w-full px-2 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-[11px] font-bold"
          >✅ 実行</button>
          ${status ? html`<div className="text-[10px] text-amber-200">${status}</div>` : null}
          ${msg ? html`<div className="text-[10px] text-amber-300/90">${msg}</div>` : null}
          ${result
            ? html`<div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <button onClick=${() => copy(result.text, '結果をコピーしました')} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]">結果をコピー</button>
                  <button onClick=${share} className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold">
                    共有${result.files?.length ? `（画像${result.files.length}枚つき）` : ''}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap break-all text-[10px] leading-snug p-2 rounded-lg bg-black/60 border border-zinc-800 select-text max-h-80 overflow-y-auto" data-no-i18n>${result.text}</pre>
              </div>`
            : null}
        </div>
      </div>
    </div>
  `;
}
