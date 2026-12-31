/**
 * v6.18.18: 書き出しベンチマーク。
 * 今のプロジェクトの一部（指定した長さ）を「並列なし」「並列あり」で続けて書き出し、
 * 1秒あたりに書き出せたフレーム数からスコアを出して比べる。
 * 書き出した動画には実時刻・経過時間・速度が焼き込まれ、最後に結果カード（歌ってみたのアウトロと同じカード）が付く。
 */
import React, { useState, useEffect, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { ExportProgressBox } from './exportProgress.js?ver=8.4.2';
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';
import { shadowBlurBackend } from './glBlur.js?ver=8.4.2';
import { deviceSummary, parseBenchmarkRecipe } from './benchmarkRecipe.js?ver=8.4.2';

let blurBackendCache = '';
function blurBackendNow() {
  if (!blurBackendCache) {
    try {
      blurBackendCache = shadowBlurBackend(() => document.createElement('canvas'));
    } catch (_) {
      blurBackendCache = 'native';
    }
  }
  return blurBackendCache;
}

const html = htm.bind(React.createElement);
const LENGTHS = [5, 10, 20, 30];

// v6.18.31: 別のAIに計測レシピを作ってもらうための説明（これだけで形式が分かるように）
const RECIPE_GUIDE = `VERMILION STUDIO（ブラウザの音ハメ動画エディタ）の「書き出しベンチマーク」用の計測レシピを、次の形式のJSONで作ってください。
ユーザーはこのJSONを貼るだけで、その条件の書き出しを順に実行し、結果をテキストで返してきます。

{
  "format": "vermilion-benchmark",
  "purpose": "この計測で確かめたいこと（結果テキストに記録されます）",
  "start": 0,          // 計測範囲の開始秒（曲の頭からの秒数）
  "length": 5,         // 計測する長さ（秒、0.5〜120）
  "fps": 12,           // 省略するとユーザーの書き出し設定のfps（1〜60）
  "runs": [            // 順に書き出す回（最大8）。1つ目が比較の基準（標準）
    { "key": "std", "name": "標準" },
    { "key": "gpu", "name": "影をGPUで", "shadowCpu": false }
  ]
}

runs の各回で指定できる項目（省略時は通常の書き出しと同じ）:
- "parallel": "auto"（ワーカーで並列描画を試す。iPhone/iPadでは使わない）| "off"
- "shadow": "full"（本番どおり）| "lite"（影の作業を半分の解像度）| "off"（影なし）
- "blur": "native"（ブラウザ標準。対応していなければ自動）| "canvas2d"（キャンバス重ね描きのぼかし）| "webgl"
- "shadowCpu": true | false（影の作業キャンバスを CPU 描画＝willReadFrequently ／ GPU に強制。省略時は自動＝ctx.filter が効かない Safari では CPU）
ビットレートは常に固定6Mbps、方式は常にWebCodecs高速。結果は各回のスコア（f/s×画素係数×100）・1フレームの時間の内訳・使った方式で返ってきます。`;

export function BenchmarkModal({ isOpen, onClose, audioDuration = 0, defaultStart = 0, exportConfig, exportState, onRun, onCancel, projectSummary = null, autoRecipe = null }) {
  const [lengthSec, setLengthSec] = useState(10);
  const isIOS = /iPhone|iPad|iPod/.test(typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  // v6.18.29: 比べる項目（並列の有無 / 影の重さ / ぼかしの方式）
  const [compare, setCompare] = useState(!isIOS); // iPhone・iPad は並列を使わないので既定OFF
  const [compareShadow, setCompareShadow] = useState(false);
  const [compareBlur, setCompareBlur] = useState(false);
  const [compareCpu, setCompareCpu] = useState(false);
  // v6.18.31: AIから受け取った計測レシピ（貼るだけで、その条件で計測を始める）
  const [recipeText, setRecipeText] = useState('');
  const [recipeMsg, setRecipeMsg] = useState('');
  const [lastRun, setLastRun] = useState(null); // { start, end, fps, recipe }
  // v6.18.32: 上のデバッグバーの「📋 貼って計測」から開いたときは、開いた直後にそのまま計測を始める
  const autoDoneRef = useRef(0);
  const startRecipeRef = useRef(null);
  useEffect(() => {
    if (!isOpen || !autoRecipe?.text || autoDoneRef.current === autoRecipe.nonce) return;
    autoDoneRef.current = autoRecipe.nonce;
    setRecipeText(autoRecipe.text);
    const t = setTimeout(() => startRecipeRef.current?.(autoRecipe.text), 300);
    return () => clearTimeout(t);
  }, [isOpen, autoRecipe]);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [shareMsg, setShareMsg] = useState('');
  if (!isOpen) return null;

  const dur = Math.max(0, Number(audioDuration) || 0);
  const start = Math.max(0, Math.min(Math.max(0, dur - 1), Number(defaultStart) || 0));
  const end = Math.min(dur, start + lengthSec);
  const dev = deviceSummary();
  // v8.3.0: 発行できる人がログイン中のときだけ、管理画面の「スマホのベンチマーク」へ案内する
  const benchAdminUrl = document.getElementById('vermilion-studio-root')?.dataset.benchAdmin || '';

  // 計測の本体：specs の各回を順に書き出す
  const runSpecs = async (specs, rStart, rEnd, fpsOverride = null, recipe = null) => {
    if (running || !onRun || dur <= 0) return;
    setRunning(true);
    setError('');
    setResults([]);
    setCopied(false);
    setLastRun({ start: rStart, end: rEnd, fps: fpsOverride, recipe });
    const out = [];
    try {
      for (const sp of specs) {
        // 前の書き出しの後片付け（画面の更新）を待ってから次へ
        await new Promise((r) => setTimeout(r, 400));
        const label = `${rStart.toFixed(1)}s〜${rEnd.toFixed(1)}s ／ ${sp.name}`;
        try {
          const res = await onRun({
            overrideStartTime: rStart,
            overrideEndTime: rEnd,
            fileNameSuffix: `bench_${sp.key}`,
            benchmark: { ...sp.bench, ...(fpsOverride ? { fps: fpsOverride } : {}), label },
          });
          if (!res) throw new Error('書き出しを開始できませんでした（ほかの書き出し中の可能性があります）');
          out.push({ key: sp.key, name: sp.name, ...res });
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          // 1回失敗しても、残りは測る
          out.push({ key: sp.key, name: sp.name, failed: String(err?.message || err) });
        }
        setResults([...out]);
      }
    } catch (err) {
      setError(err?.name === 'AbortError' ? '中止しました' : String(err?.message || err));
    } finally {
      setRunning(false);
    }
  };

  const run = () => {
    // 1回目は「標準」（通常の書き出しと同じ条件）。比べる項目ごとに1つだけ条件を変えた回を足す
    const specs = [{ key: 'std', name: '標準', bench: { parallel: 'auto' } }];
    if (compare) specs.push({ key: 'single', name: '並列なし', bench: { parallel: 'off' } });
    if (compareShadow) {
      specs.push({ key: 'lite', name: '影を軽量（半分の解像度）', bench: { parallel: 'auto', shadow: 'lite' } });
      specs.push({ key: 'noshadow', name: '影なし', bench: { parallel: 'auto', shadow: 'off' } });
    }
    if (compareBlur) specs.push({ key: 'webgl', name: 'ぼかしをWebGLで', bench: { parallel: 'auto', blur: 'webgl' } });
    if (compareCpu) {
      // v6.18.36: Safari は既定で CPU になったので、反対側（GPU / CPU）を比べる
      if (blurBackendNow() !== 'native') specs.push({ key: 'gpu', name: '影の作業をGPUで（比較）', bench: { parallel: 'auto', shadowCpu: false } });
      else specs.push({ key: 'cpu', name: '影の作業をCPUで（実験）', bench: { parallel: 'auto', shadowCpu: true } });
    }
    return runSpecs(specs, start, end, null, null);
  };

  // ---- AIの計測レシピ ----
  // 形式: {"format":"vermilion-benchmark","purpose":"…","start":0,"length":5,"fps":12,
  //        "runs":[{"key":"std","name":"標準"},{"key":"cpu","name":"影CPU","shadowCpu":true}]}
  // runs の各回: parallel 'auto'|'off' / shadow 'full'|'lite'|'off' / blur 'native'|'canvas2d'|'webgl' / shadowCpu true|false
  // v8.3.0: 解釈は benchmarkRecipe.js（短縮リンクのベンチマークと共通）
  const parseRecipe = (text) => parseBenchmarkRecipe(text, dur);
  const startRecipe = (text) => {
    setRecipeMsg('');
    try {
      const rc = parseRecipe(text);
      runSpecs(rc.specs, rc.start, rc.end, rc.fps, rc);
    } catch (err) {
      setRecipeMsg(`条件を読めませんでした：${err?.message || err}`);
    }
  };
  startRecipeRef.current = startRecipe;
  const pasteAndStart = async () => {
    setRecipeMsg('');
    try {
      const t = await navigator.clipboard.readText();
      setRecipeText(t);
      startRecipe(t);
    } catch (err) {
      setRecipeMsg('クリップボードを読めませんでした。下の欄に貼り付けて「この条件で計測」を押してください');
    }
  };

  const stdBench = results.find((r) => r.key === 'std')?.bench;
  // 標準に対する速さの比（1より大きい＝標準より速い）
  const ratioOf = (r) => (stdBench && r.bench && r.key !== 'std' && stdBench.fps > 0 ? r.bench.fps / stdBench.fps : null);

  // v6.18.25: 結果テキストは、これだけ読めば条件が分かるように（アプリの版・設定・端末・プロジェクト概要を含める）
  const summaryText = () => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const ec = exportConfig || {};
    const ps = projectSummary || {};
    const scr = typeof window !== 'undefined' ? `${window.screen?.width || '?'}×${window.screen?.height || '?'} @${window.devicePixelRatio || 1}x` : '?';
    const lines = [
      `# VERMILION STUDIO 書き出しベンチマーク結果`,
      `アプリ: VERMILION STUDIO v${APP_VERSION}（WordPressプラグイン／ブラウザの音ハメ動画エディタ）`,
      `計測日時: ${stamp}`,
      ``,
      `## 端末`,
      `OS/ブラウザ: ${dev.os} / ${dev.browser}`,
      `CPUコア: ${dev.cores}${dev.memory ? ` / メモリ約${dev.memory}GB` : ''} / 画面 ${scr}`,
      `UA: ${dev.ua}`,
      ``,
      ...(lastRun?.recipe
        ? [
            `## 計測の依頼（AIの計測レシピ）`,
            ...(lastRun.recipe.purpose ? [`目的: ${lastRun.recipe.purpose}`] : []),
            `レシピ: ${JSON.stringify(lastRun.recipe.raw)}`,
            ``,
          ]
        : []),
      `## 書き出し設定`,
      `範囲: ${(lastRun?.start ?? start).toFixed(1)}s〜${(lastRun?.end ?? end).toFixed(1)}s（${((lastRun?.end ?? end) - (lastRun?.start ?? start)).toFixed(1)}秒）`,
      `fps: ${lastRun?.fps ? `${lastRun.fps}（レシピで指定。通常の設定: ${ec.fps || '?'}）` : ec.fps || '?'} / 画質: ベンチマークは固定6.0Mbps（通常の設定: ${ec.sizeLimitEnabled ? `目標${ec.targetSizeMb}MB` : `固定${((Number(ec.bitrate) || 0) / 1e6).toFixed(1)}Mbps`}）/ 解像度設定: ${ec.exportResolution || 'auto'} / 方式設定: ${ec.exportEngine || 'auto'}（ベンチマークは常に高速方式）`,
      ``,
      `## プロジェクト概要`,
      `音源: ${ps.audioName || '?'}（${(Number(ps.duration) || 0).toFixed(1)}秒 / BPM ${ps.bpm ?? '?'}）`,
      `クリップ ${ps.clips ?? '?'} / リグ ${ps.rigs ?? '?'}（擬似ライト有効 ${ps.lightRigs ?? '?'}）/ 影を落とすパーツ ${ps.shadowCasters ?? '?'} / 素材 ${ps.assets ?? '?'}`,
      ``,
      `## 結果`,
      `スコア＝1秒あたりに書き出せたフレーム数 × 画素数係数（1280×720＝1）× 100。描画＋H.264圧縮の時間で、アプリを切り替えていた時間は除く`,
    ];
    for (const r of results) {
      const b = r.bench;
      const name = r.name || r.key;
      const ratio = ratioOf(r);
      if (!b) {
        lines.push(`- ${name}: 計測できず ${r.failed || r.engine || ''}`);
        continue;
      }
      lines.push(`- ${name}: SCORE ${b.score} / ${b.fps.toFixed(2)} f/s / ${b.frames}f を ${b.renderSec.toFixed(2)}秒（全体 ${Number(b.totalSec || 0).toFixed(1)}秒）${ratio ? ` ／ 標準の${ratio.toFixed(2)}倍の速さ` : ''}`);
      lines.push(`  出力: ${b.width}×${b.height} / ${b.targetFps}fps / 映像 ${((b.videoBitrate || 0) / 1e6).toFixed(1)}Mbps / 音声 ${Math.round((b.audioBitrate || 0) / 1000)}kbps`);
      lines.push(`  方式: ${b.engine} / 描画 ${b.mode} / エンコード ${b.encodeStrategy}${b.triedStrategies?.length ? `（失敗した方式: ${b.triedStrategies.join(', ')}）` : ''}`);
      lines.push(`  影のぼかし: ${b.shadowBlur || '?'}${b.parallelNote ? ` / ${b.parallelNote}` : ''}${b.pausedSec > 0.05 || b.recoveries ? ` / 一時停止 ${b.pausedSec.toFixed(1)}秒・エンコーダ再起動 ${b.recoveries}回` : ''}`);
      const bd = b.breakdown;
      if (bd) {
        const f = (v) => (Number(v) || 0).toFixed(1);
        const L = bd.loop;
        const R = bd.render;
        const other = Math.max(0, R.total - R.plain - R.rigBody - R.castBody - R.castShadow - R.flush);
        lines.push(`  1フレームの内訳(ms): 描画 ${f(L.render)} / 焼き込み ${f(L.decorate)} / VideoFrame作成 ${f(L.frame)} / encode呼び出し ${f(L.encode)} / 圧縮待ち ${f(L.wait)} / 画面更新 ${f(L.ui)}`);
        lines.push(`  描画の内訳(ms): 影を落とすパーツ本体 ${f(R.castBody)} / 影の計算と合成 ${f(R.castShadow)}（うちぼかし ${f(R.blur)}、影 ${f(R.casters)}個/フレーム）/ 影を落とさないリグ内パーツ ${f(R.rigBody)} / リグの合成 ${f(R.flush)} / リグ以外（背景・文字など）${f(R.plain)} / その他 ${f(other)}`);
      }
    }
    if (results.some((r) => r.bench?.breakdown)) {
      lines.push('注: 内訳はJavaScript側で測った時間。ブラウザの描画はGPUで後からまとめて実行されることがあり、その待ち時間は後の処理（VideoFrame作成・圧縮待ちなど）に現れる場合がある');
    }
    return lines.join('\n');
  };

  // v6.18.22: iPhone の Safari ではダウンロードより共有シートの方が扱いやすい（写真に保存・AirDrop など）
  const shareFiles = async (files, withText = false) => {
    setShareMsg('');
    const list = files.filter(Boolean);
    if (!list.length) return;
    const data = { title: 'VERMILION STUDIO 書き出しベンチマーク', files: list, ...(withText ? { text: summaryText() } : {}) };
    try {
      if (navigator.canShare && navigator.canShare(data)) {
        await navigator.share(data);
        return;
      }
      if (withText && navigator.canShare && navigator.canShare({ title: data.title, files: list })) {
        // 文章付きで共有できない端末：先に結果をコピーしてから動画だけ共有
        try {
          await navigator.clipboard.writeText(summaryText());
          setShareMsg('結果のテキストはコピーしました（動画だけ共有します）');
        } catch (_) {}
        await navigator.share({ title: data.title, files: list });
        return;
      }
      setShareMsg('この端末では共有シートが使えません。「保存」から保存してください');
    } catch (err) {
      if (err?.name !== 'AbortError') setShareMsg(`共有できませんでした：${err?.message || err}`);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText());
      setCopied(true);
    } catch (_) {
      setCopied(false);
    }
  };

  return html`
    <div className="fixed inset-0 z-[100090] bg-black/85 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-lg max-h-full flex flex-col rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/90">
          <div className="flex items-center gap-2">
            <${Icons.Zap} className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-bold">書き出しベンチマーク</span>
          </div>
          <button onClick=${running ? undefined : onClose} disabled=${running} className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30" title="閉じる">
            <${Icons.X} className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          <div className="text-[10px] text-zinc-400 leading-relaxed">
            <span>今のプロジェクトを実際に書き出して速さを測ります（書き出し設定は今のまま）。動画には実時刻・経過時間・速度が焼き込まれ、最後に結果カードが付きます。</span>
            <span>測っている間はアプリを切り替えないでください（切り替えた時間は計測から除きます）。</span>
          </div>

          <div className="p-2.5 rounded-xl border border-emerald-700/70 bg-emerald-950/30 space-y-2">
            <div className="text-[12px] font-bold text-emerald-200">🤖 AIから受け取った計測条件で測る</div>
            <div className="text-[10px] text-zinc-400 leading-relaxed">
              AIが返した計測レシピ（JSON）をコピーして「貼って計測」を押すだけで、その条件で計測を始めます。終わったら「結果をテキストでコピー」か「まとめて共有」でAIに返してください。
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick=${pasteAndStart}
                disabled=${running || dur <= 0 || exportState?.active}
                className="px-2 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-bold"
              >📋 貼って計測</button>
              <button
                onClick=${async () => {
                  try {
                    await navigator.clipboard.writeText(RECIPE_GUIDE);
                    setRecipeMsg('AI向けの説明をコピーしました。AIに貼って、計測レシピを作ってもらってください');
                  } catch (_) {
                    setRecipeMsg('コピーできませんでした');
                  }
                }}
                disabled=${running}
                className="px-2 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-100 text-[11px] font-semibold"
              >AI向けの説明をコピー</button>
            </div>
            <textarea
              value=${recipeText}
              onInput=${(e) => setRecipeText(e.target.value)}
              disabled=${running}
              placeholder="ここに計測レシピ（JSON）を貼り付けてもOK"
              className="w-full h-16 p-2 rounded-lg bg-black/60 border border-zinc-800 text-[10px] font-mono text-zinc-200 select-text"
            ></textarea>
            <button
              onClick=${() => startRecipe(recipeText)}
              disabled=${running || !recipeText.trim() || dur <= 0 || exportState?.active}
              className="w-full px-2 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white text-[11px] font-bold"
            >✅ この条件で計測</button>
            ${lastRun?.recipe
              ? html`<div className="text-[10px] text-emerald-200/90">
                  ${lastRun.recipe.purpose ? html`<div>目的: ${lastRun.recipe.purpose}</div>` : null}
                  <div>範囲 ${lastRun.start.toFixed(1)}s〜${lastRun.end.toFixed(1)}s ／ ${lastRun.fps ? `${lastRun.fps}fps` : '通常のfps'} ／ ${lastRun.recipe.specs.map((x) => x.name).join('・')}</div>
                </div>`
              : null}
            ${recipeMsg ? html`<div className="text-[10px] text-amber-300/90">${recipeMsg}</div>` : null}
          </div>

          ${benchAdminUrl
            ? html`<a
                href=${benchAdminUrl}
                target="_blank"
                rel="noopener"
                className="block p-2.5 rounded-xl border border-zinc-700 bg-zinc-900/70 text-[11px] text-sky-300 underline"
              >いろいろなスマホで測る短縮リンクを発行する</a>`
            : null}

          <div className="text-[10px] text-zinc-500">または、自分で条件を選んで測る：</div>
          <div className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-200">測る長さ</span>
              <div className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded border border-zinc-800">
                ${LENGTHS.map(
                  (L) => html`<button
                    key=${L}
                    type="button"
                    disabled=${running}
                    onClick=${() => setLengthSec(L)}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold ${lengthSec === L ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
                  >${L}秒</button>`
                )}
              </div>
            </div>
            <div className="text-[10px] text-zinc-500">
              ${`範囲 ${start.toFixed(1)}s〜${end.toFixed(1)}s（${defaultStart > 0 ? '書き出し範囲の先頭から' : '曲の先頭から'}）／ ${exportConfig?.fps || '?'}fps ／ 固定6Mbps`}
            </div>
            <label className="flex items-center gap-2 text-[11px] text-zinc-200">
              <input type="checkbox" checked=${compare} disabled=${running} onChange=${(e) => setCompare(e.target.checked)} />
              並列なしとも比べる
              ${isIOS ? '（iPhone・iPadは並列を使わないので同じ結果になります）' : ''}
            </label>
            <label className="flex items-center gap-2 text-[11px] text-zinc-200">
              <input type="checkbox" checked=${compareShadow} disabled=${running} onChange=${(e) => setCompareShadow(e.target.checked)} />
              影の重さを測る（影を軽量・影なしでも書き出す）
            </label>
            ${blurBackendNow() !== 'native'
              ? html`<label className="flex items-center gap-2 text-[11px] text-zinc-200">
                  <input type="checkbox" checked=${compareBlur} disabled=${running} onChange=${(e) => setCompareBlur(e.target.checked)} />
                  影のぼかし方式を比べる（キャンバス重ね描き／WebGL）
                </label>`
              : null}
            <label className="flex items-center gap-2 text-[11px] text-zinc-200">
              <input type="checkbox" checked=${compareCpu} disabled=${running} onChange=${(e) => setCompareCpu(e.target.checked)} />
              ${blurBackendNow() !== 'native' ? '影の作業をGPUで描いた場合と比べる' : '影の作業をCPUで描く（実験）'}
            </label>
            <div className="text-[10px] text-zinc-500">${`標準＋チェックした項目の回数だけ書き出します（${1 + (compare ? 1 : 0) + (compareShadow ? 2 : 0) + (compareBlur && blurBackendNow() !== 'native' ? 1 : 0) + (compareCpu ? 1 : 0)}回）`}</div>
            <div className="text-[10px] text-zinc-500">${`端末: ${dev.os} / ${dev.browser} / CPUコア ${dev.cores}${dev.memory ? ` / メモリ約${dev.memory}GB` : ''}`}</div>
          </div>

          ${running && exportState?.active ? html`<${ExportProgressBox} exportState=${exportState} onCancel=${onCancel} />` : null}

          ${error ? html`<div className="text-[11px] text-rose-300">${error}</div>` : null}

          ${results.length
            ? html`<div className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2">
                <div className="text-[12px] font-bold">結果</div>
                ${results.map(
                  (r) => html`<div key=${r.key} className="flex items-center justify-between gap-2 border-t border-zinc-800 pt-1.5">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-amber-300">${r.bench ? `SCORE ${r.bench.score}` : '計測できず'} <span className="text-zinc-300 font-normal">${r.name}</span>${ratioOf(r) ? html` <span className="text-emerald-300 font-normal">${`標準の${ratioOf(r).toFixed(2)}倍`}</span>` : null}</div>
                      ${r.bench ? html`<div className="text-[9px] text-zinc-500">${r.bench.mode}</div>` : null}
                      ${r.bench
                        ? html`<div className="text-[10px] text-zinc-400">${`${r.bench.fps.toFixed(2)} f/s ／ ${r.bench.frames}f を ${r.bench.renderSec.toFixed(2)}秒 ／ ${r.bench.width}×${r.bench.height}`}</div>
                            ${r.bench.parallelNote ? html`<div className="text-[10px] text-amber-300/80">${r.bench.parallelNote}</div>` : null}
                            ${r.bench.breakdown
                              ? html`<div className="text-[9px] text-zinc-400">${`1フレーム: 描画 ${r.bench.breakdown.loop.render.toFixed(0)}ms（影 ${r.bench.breakdown.render.castShadow.toFixed(0)}ms・本体 ${(r.bench.breakdown.render.castBody + r.bench.breakdown.render.rigBody).toFixed(0)}ms・背景/文字 ${r.bench.breakdown.render.plain.toFixed(0)}ms）／ VideoFrame ${r.bench.breakdown.loop.frame.toFixed(0)}ms ／ 圧縮待ち ${r.bench.breakdown.loop.wait.toFixed(0)}ms`}</div>`
                              : null}
                            <div className="text-[9px] text-zinc-500">${`エンコード: ${r.bench.encodeStrategy}${r.bench.triedStrategies?.length ? `（失敗: ${r.bench.triedStrategies.join(', ')}）` : ''}`}</div>`
                        : html`<div className="text-[10px] text-rose-300 break-all select-text">${r.failed || r.engine || ''}</div>`}
                    </div>
                    ${r.url
                      ? html`<div className="flex flex-col gap-1 shrink-0">
                          <button onClick=${() => shareFiles([r.file])} className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold">共有</button>
                          <a href=${r.url} download=${r.file?.name} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-center">保存</a>
                        </div>`
                      : null}
                  </div>`
                )}

                <div className="flex flex-wrap gap-1.5">
                  ${results.some((r) => r.file)
                    ? html`<button onClick=${() => shareFiles(results.map((r) => r.file), true)} className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold">動画と結果をまとめて共有</button>`
                    : null}
                  <button onClick=${copy} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]">${copied ? 'コピーしました' : '結果をテキストでコピー'}</button>
                </div>
                ${shareMsg ? html`<div className="text-[10px] text-amber-300/90">${shareMsg}</div>` : null}
              </div>`
            : null}
        </div>

        <div className="px-3 py-2 border-t border-zinc-800 flex justify-end gap-2 bg-zinc-900/90">
          <button onClick=${onClose} disabled=${running} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[11px]">閉じる</button>
          <button
            onClick=${run}
            disabled=${running || dur <= 0 || exportState?.active}
            className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-[11px] font-bold text-white"
          >${running ? '計測中…' : results.length ? 'もう一度測る' : '計測を始める'}</button>
        </div>
      </div>
    </div>
  `;
}
