/**
 * v6.18.33: デバッグ用 JSON コマンド（デバッグモードが ON のときだけ、上のデバッグバーの
 * 「📋 貼って実行」から使える）。AI が返したコマンドを貼るだけで、環境調査・1フレーム描画の計測・
 * 実験フラグの切り替え・ベンチマークなどを実行し、結果を自己完結したテキストで返す。
 *
 * 形式: { "format": "vermilion-debug", "purpose": "…", "commands": [ { "cmd": "env" }, … ] }
 * "format": "vermilion-benchmark" の計測レシピも受け付ける（ベンチマークを開いて計測）。
 * "format": "vermilion-studio-patch" / "vermilion-studio-group-patch" の差分パッチも受け付ける（プロジェクトへ即適用）。
 * 仕様の詳細は DEBUG_COMMANDS.md（＝ DEBUG_REFERENCE の文章）を参照。
 */
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';
import { renderStageFrame, renderProfile, getShadowPoolStats } from './renderer.js?ver=8.4.2';
import { getAudioEnergyAtTime } from './audio.js?ver=8.4.2';
import { canvasBlurFilterSupported, shadowBlurBackend, getBlurPoolStats, shadowCanvasCpu } from './glBlur.js?ver=8.4.2';
import { getPendingExportInfo, discardPendingExports } from './exportResume.js?ver=8.4.2';
import { previewSettings } from './appSettings.js?ver=8.4.2';

export const DEBUG_FORMAT = 'vermilion-debug';
const FLAGS_KEY = 'vermilion_studio_debug_flags';
const WC_STRATEGY_KEY = 'vermilion_studio_wc_strategy2';
const MAX_COMMANDS = 20;

// ---------------------------------------------------------------------------
// 実験フラグ（端末に記憶。デバッグモードが ON の間だけ効く）
// ---------------------------------------------------------------------------
export function readDebugFlags() {
  try {
    const v = JSON.parse(window.localStorage.getItem(FLAGS_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch (_) {
    return {};
  }
}
function writeDebugFlags(flags) {
  try {
    window.localStorage.setItem(FLAGS_KEY, JSON.stringify(flags));
  } catch (_) {}
}
/** デバッグモードの ON/OFF に合わせて、実験フラグをグローバルに反映する */
export function applyDebugFlags(debugOn) {
  const f = debugOn ? readDebugFlags() : {};
  globalThis.__VST_FORCE_BLUR = f.forceBlur === 'webgl' || f.forceBlur === 'canvas2d' ? f.forceBlur : '';
  // shadowCpu: true / false で強制、未指定なら自動（Safari では CPU）
  if (f.shadowCpu === true || f.shadowCpu === false) globalThis.__VST_SHADOW_CPU = f.shadowCpu;
  else delete globalThis.__VST_SHADOW_CPU;
  return f;
}

// ---------------------------------------------------------------------------
// コンソールの警告・エラーを記録（デバッグモード中だけ）
// ---------------------------------------------------------------------------
const logBuf = [];
let logInstalled = false;
export function installDebugLog() {
  if (logInstalled || typeof console === 'undefined') return;
  logInstalled = true;
  for (const level of ['warn', 'error']) {
    const orig = console[level].bind(console);
    console[level] = (...args) => {
      try {
        const text = args
          .map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : (() => {
            try {
              return JSON.stringify(a);
            } catch (_) {
              return String(a);
            }
          })()))
          .join(' ')
          .slice(0, 500);
        logBuf.push({ at: new Date().toISOString().slice(11, 23), level, text });
        if (logBuf.length > 200) logBuf.shift();
      } catch (_) {}
      orig(...args);
    };
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('error', (e) => {
      logBuf.push({ at: new Date().toISOString().slice(11, 23), level: 'uncaught', text: String(e?.message || e).slice(0, 500) });
    });
    window.addEventListener('unhandledrejection', (e) => {
      logBuf.push({ at: new Date().toISOString().slice(11, 23), level: 'rejection', text: String(e?.reason?.message || e?.reason || e).slice(0, 500) });
    });
  }
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------
function stripJsonComments(text) {
  return String(text)
    .split('\n')
    .map((line) => {
      let q = 0;
      for (let k = 0; k < line.length - 1; k++) {
        if (line[k] === '"' && line[k - 1] !== '\\') q ^= 1;
        else if (!q && line[k] === '/' && line[k + 1] === '/') return line.slice(0, k);
      }
      return line;
    })
    .join('\n');
}
/** 貼られた文字列から JSON を取り出す（コードフェンス・前後の文章・行末コメント可） */
export function parseDebugPaste(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const i0 = t.indexOf('{');
  const i1 = t.lastIndexOf('}');
  if (i0 < 0 || i1 < i0) throw new Error('JSON（{ … }）が見つかりません');
  const obj = JSON.parse(stripJsonComments(t.slice(i0, i1 + 1)));
  if (obj.format === 'vermilion-benchmark') return { kind: 'benchmark', recipe: obj, raw: obj };
  const isStudioPatch =
    obj.format === 'vermilion-studio-patch' ||
    obj.format === 'vermilion-studio-group-patch' ||
    (!obj.format &&
      !Array.isArray(obj.assets) &&
      (obj.groups ||
        obj.groupNames ||
        obj.assetGroups ||
        obj.sceneGroups ||
        obj.addClips ||
        obj.deleteClipIds ||
        Array.isArray(obj.clips) ||
        Array.isArray(obj.vocalSections) ||
        Array.isArray(obj.vocalReview)));
  if (isStudioPatch) return { kind: 'patch', patch: obj, raw: obj };
  if (obj.format !== DEBUG_FORMAT) {
    throw new Error(`format が "${DEBUG_FORMAT}" / "vermilion-benchmark" / "vermilion-studio-patch" のいずれでもありません`);
  }
  const cmds = Array.isArray(obj.commands) ? obj.commands : obj.cmd ? [obj] : [];
  if (!cmds.length) throw new Error('commands（実行するコマンドの一覧）がありません');
  if (cmds.length > MAX_COMMANDS) throw new Error(`commands は${MAX_COMMANDS}個までにしてください`);
  return { kind: 'debug', purpose: String(obj.purpose || '').slice(0, 300), commands: cmds, raw: obj };
}

// ---------------------------------------------------------------------------
// 各コマンド
// ---------------------------------------------------------------------------
const nowIso = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

function deviceLines() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  return [
    `UA: ${nav.userAgent || '?'}`,
    `CPUコア: ${nav.hardwareConcurrency || '?'} / メモリ: ${nav.deviceMemory ? `約${nav.deviceMemory}GB` : '不明'} / 画面: ${window.screen?.width || '?'}×${window.screen?.height || '?'} @${window.devicePixelRatio || 1}x / 表示領域 ${window.innerWidth}×${window.innerHeight}`,
  ];
}

async function cmdEnv(args, ctx) {
  const lines = [...deviceLines()];
  const mk = () => document.createElement('canvas');
  lines.push(`キャンバスのぼかし(ctx.filter): ${canvasBlurFilterSupported(mk) ? '対応' : '非対応'} / 影のぼかし方式: ${shadowBlurBackend(mk)}`);
  lines.push(`OffscreenCanvas: ${typeof OffscreenCanvas !== 'undefined' ? 'あり' : 'なし'} / Worker: ${typeof Worker !== 'undefined' ? 'あり' : 'なし'} / createImageBitmap: ${typeof createImageBitmap === 'function' ? 'あり' : 'なし'}`);
  try {
    const c = mk();
    const gl = c.getContext('webgl');
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rend = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      lines.push(`WebGL: あり / ${rend} / 最大テクスチャ ${gl.getParameter(gl.MAX_TEXTURE_SIZE)}`);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } else lines.push('WebGL: なし');
  } catch (e) {
    lines.push(`WebGL: 確認失敗 ${e?.message || e}`);
  }
  lines.push(`VideoEncoder: ${typeof VideoEncoder !== 'undefined' ? 'あり' : 'なし'} / AudioEncoder: ${typeof AudioEncoder !== 'undefined' ? 'あり' : 'なし'} / MediaRecorder: ${typeof MediaRecorder !== 'undefined' ? 'あり' : 'なし'}`);
  const w = Math.max(16, Math.round(Number(args.width) || 720));
  const h = Math.max(16, Math.round(Number(args.height) || 1280));
  const fps = Math.max(1, Math.round(Number(args.fps) || 30));
  if (typeof VideoEncoder !== 'undefined') {
    const codecs = ['avc1.640028', 'avc1.4d0028', 'avc1.4d001f', 'avc1.420028', 'avc1.64001f', 'avc1.42001f', 'avc1.42E01E'];
    const res = [];
    for (const codec of codecs) {
      for (const hw of ['no-preference', 'prefer-hardware', 'prefer-software']) {
        try {
          const r = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: 6_000_000, framerate: fps, hardwareAcceleration: hw });
          res.push(`${codec}/${hw}:${r?.supported ? '○' : '×'}`);
        } catch (_) {
          res.push(`${codec}/${hw}:例外`);
        }
      }
    }
    lines.push(`H.264 対応（${w}×${h} ${fps}fps、ブラウザの申告。実際に動くとは限らない）: ${res.join(' ')}`);
  }
  if (typeof AudioEncoder !== 'undefined') {
    try {
      const r = await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 });
      lines.push(`AAC(AudioEncoder): ${r?.supported ? '○' : '×'}`);
    } catch (e) {
      lines.push(`AAC(AudioEncoder): 例外 ${e?.message || e}`);
    }
  }
  let strategy = '';
  try {
    strategy = window.localStorage.getItem(WC_STRATEGY_KEY) || '';
  } catch (_) {}
  lines.push(`覚えているエンコード方式: ${strategy || '（なし）'}`);
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) lines.push(`ブラウザの保存領域: 使用 ${(est.usage / 1e6).toFixed(1)}MB / 上限 ${(est.quota / 1e6).toFixed(0)}MB`);
  } catch (_) {}
  const pend = await getPendingExportInfo();
  lines.push(`途中保存された書き出し: ${pend ? `${pend.done}/${pend.total}フレーム` : 'なし'}`);
  const keys = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('vermilion')) keys.push(`${k}(${(window.localStorage.getItem(k) || '').length})`);
    }
  } catch (_) {}
  lines.push(`端末に記憶している設定: ${keys.sort().join(', ') || 'なし'}`);
  lines.push(`プレビュー設定: fps上限 ${previewSettings.fpsCap} / 解像度 ${previewSettings.resolution} / 影 ${previewSettings.shadow} / 影の自動調整 ${previewSettings.shadowAuto ? 'ON' : 'OFF'}`);
  try {
    const sp = getShadowPoolStats();
    const bp = getBlurPoolStats();
    lines.push(`影の作業キャンバス: ${sp.sets}組・${sp.canvases}枚・${sp.megaPixels.toFixed(1)}M画素（約${((sp.megaPixels * 4)).toFixed(0)}MB）サイズ ${sp.sizes.join(', ') || '-'} / ぼかし作業キャンバス: ${bp.canvases}枚・${bp.megaPixels.toFixed(1)}M画素 / WebGLぼかし初期化: ${bp.gl ? '済' : '未'}`);
  } catch (_) {}
  lines.push(`実験フラグ: ${JSON.stringify(readDebugFlags())}（現在の反映: forceBlur=${globalThis.__VST_FORCE_BLUR || '-'} 影の作業=${shadowCanvasCpu() ? 'CPU' : 'GPU'}${globalThis.__VST_SHADOW_CPU === undefined ? '（自動）' : '（指定）'}）`);
  return { lines };
}

function cmdProject(args, ctx) {
  const clips = ctx.clips || [];
  const deckMap = ctx.deckMap || {};
  const lines = [];
  const byKind = {};
  for (const c of clips) {
    const k = c.isRig ? 'rig' : c.textStyle || typeof c.text === 'string' ? 'text' : c.shapeStyle ? 'shape' : c.assetId ? 'asset' : 'other';
    byKind[k] = (byKind[k] || 0) + 1;
  }
  lines.push(`音源: ${ctx.audioData?.name || '?'}（${(Number(ctx.audioData?.duration) || 0).toFixed(2)}秒）/ BPM ${ctx.bpm ?? '?'}`);
  lines.push(`クリップ ${clips.length}（${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' / ')}）/ レーン ${new Set(clips.map((c) => c.laneIdx)).size}`);
  const byId = new Map(clips.map((c) => [c.id, c]));
  const rootRig = (c) => {
    let x = c;
    let guard = 0;
    while (x && guard++ < 64) {
      if (x.isRig && !byId.get(x.parentId)?.isRig) return x;
      x = byId.get(x.parentId);
    }
    return null;
  };
  for (const rig of clips.filter((c) => c.isRig && !byId.get(c.parentId)?.isRig)) {
    const parts = clips.filter((c) => !c.isRig && rootRig(c) === rig);
    const L = rig.rigLight || {};
    lines.push(
      `リグ「${rig.name || rig.id}」: パーツ ${parts.length} / 影を落とす ${parts.filter((p) => p.castShadow).length} / 影を受けない ${parts.filter((p) => p.receiveShadow === false).length} / 影グループ ${new Set(parts.map((p) => p.shadowGroup).filter(Boolean)).size} / 擬似ライト ${L.enabled ? `ON（ぼかし ${L.blur} / 不透明度 ${L.opacity} / 角度 ${L.angle} / 距離 ${L.distance}）` : 'OFF'} / 表示優先度 ${rig.rigZOrder ? 'ON' : 'OFF'}`
    );
  }
  const used = new Set(clips.map((c) => c.assetId).filter(Boolean));
  const sizes = Object.values(deckMap)
    .filter((a) => used.has(a.id))
    .map((a) => {
      const w = a.canvas?.width || a.width || 0;
      const h = a.canvas?.height || a.height || 0;
      const frames = Array.isArray(a.frames) ? a.frames.length : 1;
      return { name: a.name || a.id, w, h, px: w * h * frames, frames };
    })
    .sort((a, b) => b.px - a.px);
  const total = sizes.reduce((s, x) => s + x.px, 0);
  lines.push(`使用中の素材 ${sizes.length}（画素の合計 ${(total / 1e6).toFixed(1)}M、メモリ目安 ${((total * 4) / 1e6).toFixed(0)}MB）`);
  lines.push(`大きい素材: ${sizes.slice(0, Math.max(1, Math.min(20, Number(args.top) || 5))).map((x) => `${x.name} ${x.w}×${x.h}${x.frames > 1 ? `×${x.frames}f` : ''}`).join(' / ')}`);
  const ec = ctx.exportConfig || {};
  lines.push(`書き出し設定: ${JSON.stringify({ fps: ec.fps, sizeLimitEnabled: ec.sizeLimitEnabled, targetSizeMb: ec.targetSizeMb, bitrate: ec.bitrate, exportResolution: ec.exportResolution, exportEngine: ec.exportEngine })}`);
  return { lines };
}

async function cmdRenderFrame(args, ctx) {
  const clips = ctx.clips || [];
  const deckMap = ctx.deckMap || {};
  const dur = Number(ctx.audioData?.duration) || 0;
  const t = Math.max(0, Math.min(dur || 1e9, Number(args.t) || 0));
  const W = Math.max(90, Math.min(1440, Math.round(Number(args.width) || 720)));
  const H = Math.round((W * 16) / 9);
  const repeat = Math.max(1, Math.min(30, Math.round(Number(args.repeat) || 5)));
  const variants = Array.isArray(args.variants) && args.variants.length ? args.variants.slice(0, 6) : [{ name: '標準' }];
  const lines = [`時刻 ${t.toFixed(3)}秒 / ${W}×${H} / 各 ${repeat}回の平均（GPUの完了まで待って計測）`];
  const images = [];
  const energy = ctx.audioData ? getAudioEnergyAtTime(ctx.audioData, t) : 0;
  const prevBlur = globalThis.__VST_FORCE_BLUR;
  const prevCpu = globalThis.__VST_SHADOW_CPU;
  let stage = '準備';
  let sharedCanvas = null;
  let sharedCtx = null;
  try {
    for (let vi = 0; vi < variants.length; vi++) {
      const v = variants[vi];
      const name = String(v.name || JSON.stringify(v)).slice(0, 40);
      // v6.18.35: 1つの条件で失敗しても残りは測る。どの段階で失敗したかを記録する
      try {
      globalThis.__VST_FORCE_BLUR = v.blur === 'webgl' || v.blur === 'canvas2d' ? v.blur : prevBlur;
      if (v.shadowCpu === true || v.shadowCpu === false) globalThis.__VST_SHADOW_CPU = v.shadowCpu;
      else if (prevCpu === undefined) delete globalThis.__VST_SHADOW_CPU;
      else globalThis.__VST_SHADOW_CPU = prevCpu;
      const shadow = ['full', 'lite', 'off'].includes(v.shadow) ? v.shadow : 'full';
      stage = 'キャンバスの用意';
      // 条件ごとに新しいキャンバスを作らず1枚を使い回す（iPhone はキャンバスのメモリ上限が厳しい）
      if (!sharedCanvas) {
        sharedCanvas = document.createElement('canvas');
        sharedCanvas.width = W;
        sharedCanvas.height = H;
        sharedCtx = sharedCanvas.getContext('2d', { alpha: false });
        if (!sharedCtx) throw new Error('キャンバスを作れませんでした（メモリ不足の可能性）');
      }
      const cv = sharedCanvas;
      const c = sharedCtx;
      const draw = (tt) =>
        renderStageFrame({
          ctx: c,
          width: W,
          height: H,
          currentTime: tt,
          clips,
          deckMap,
          mutedLanes: ctx.mutedLanes || [],
          soloLanes: ctx.soloLanes || [],
          soloGroupIds: ctx.soloGroupIds || null,
          selectedClipId: null,
          snapGuides: null,
          showSafeZone: false,
          bgConfig: ctx.bgConfig,
          audioLevel: energy,
          vocalAudioLevel: null,
          isExport: true,
          shadowQuality: shadow,
        });
      stage = '1回目の描画（準備）';
      draw(t); // 準備（キャッシュ作成など）は計測に含めない
      stage = '描画結果の読み出し（getImageData）';
      c.getImageData(0, 0, 1, 1);
      stage = '計測の描画';
      renderProfile.reset();
      renderProfile.on = true;
      let sumJs = 0;
      let sumAll = 0;
      for (let k = 0; k < repeat; k++) {
        const t0 = performance.now();
        draw(t);
        const t1 = performance.now();
        c.getImageData(0, 0, 1, 1); // GPU の処理が終わるまで待つ
        const t2 = performance.now();
        sumJs += t1 - t0;
        sumAll += t2 - t0;
      }
      renderProfile.on = false;
      const P = renderProfile;
      const per = (x) => (x / Math.max(1, P.frames)).toFixed(1);
      lines.push(
        `- ${name}（影 ${shadow}${globalThis.__VST_FORCE_BLUR ? ` / ぼかし ${globalThis.__VST_FORCE_BLUR}` : ''}${shadowCanvasCpu() ? ' / 影の作業CPU' : ' / 影の作業GPU'}）: GPU完了まで ${(sumAll / repeat).toFixed(1)}ms / JS ${(sumJs / repeat).toFixed(1)}ms` +
          ` ｜ 内訳(JS): 影処理 ${per(P.ms.castShadow)}（ぼかし ${per(P.ms.blur)}）/ 影を落とすパーツ ${per(P.ms.castBody)} / リグ内パーツ ${per(P.ms.rigBody)} / リグ合成 ${per(P.ms.flush)} / その他クリップ ${per(P.ms.plain)} / 影 ${(P.casters / Math.max(1, P.frames)).toFixed(1)}個`
      );
      if (args.image !== false) {
        stage = '画像の作成（toBlob）';
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        if (blob) images.push(new File([blob], `vermilion_debug_frame_${t.toFixed(2)}s_${vi + 1}${(name.replace(/[^a-zA-Z0-9_-]+/g, '') && `_${name.replace(/[^a-zA-Z0-9_-]+/g, '')}`) || ''}.png`, { type: 'image/png' }));
      }
      } catch (err) {
        renderProfile.on = false;
        lines.push(`- ${name}: エラー（${stage}）${err?.name || ''} ${err?.message || err}`);
        lines.push(...stackLines(err));
      }
    }
  } finally {
    renderProfile.on = false;
    globalThis.__VST_FORCE_BLUR = prevBlur;
    if (prevCpu === undefined) delete globalThis.__VST_SHADOW_CPU;
    else globalThis.__VST_SHADOW_CPU = prevCpu;
    if (sharedCanvas) {
      // メモリを早めに返す
      sharedCanvas.width = 1;
      sharedCanvas.height = 1;
    }
  }
  return { lines, files: images };
}

function cmdSetFlags(args) {
  const cur = readDebugFlags();
  const f = { ...cur, ...(args.flags || {}) };
  if (!['webgl', 'canvas2d'].includes(f.forceBlur)) delete f.forceBlur;
  if (f.shadowCpu !== true && f.shadowCpu !== false) delete f.shadowCpu;
  writeDebugFlags(f);
  applyDebugFlags(true);
  return { lines: [`実験フラグを保存しました: ${JSON.stringify(f)}（デバッグモードが ON の間、プレビューと通常の書き出しにも効きます）`] };
}

function cmdSetPreview(args) {
  const p = args.preview || args;
  const done = [];
  if (p.fpsCap !== undefined) {
    previewSettings.setFpsCap(p.fpsCap);
    done.push(`fps上限=${previewSettings.fpsCap}`);
  }
  if (p.resolution !== undefined) {
    previewSettings.setResolution(p.resolution);
    done.push(`解像度=${previewSettings.resolution}`);
  }
  if (p.shadow !== undefined) {
    previewSettings.setShadow(p.shadow);
    done.push(`影=${previewSettings.shadow}`);
  }
  if (p.shadowAuto !== undefined) {
    previewSettings.setShadowAuto(p.shadowAuto);
    done.push(`影の自動調整=${previewSettings.shadowAuto ? 'ON' : 'OFF'}`);
  }
  return { lines: [done.length ? `プレビュー設定を変更: ${done.join(' / ')}` : '変更する項目がありませんでした'] };
}

async function cmdReset(args) {
  const what = Array.isArray(args.what) ? args.what : [args.what];
  const lines = [];
  for (const w of what) {
    if (w === 'encodeStrategy') {
      try {
        window.localStorage.removeItem(WC_STRATEGY_KEY);
      } catch (_) {}
      lines.push('覚えているエンコード方式を消しました（次の書き出しで最初から試します）');
    } else if (w === 'exportResume') {
      await discardPendingExports();
      lines.push('途中保存された書き出しを消しました');
    } else if (w === 'flags') {
      writeDebugFlags({});
      applyDebugFlags(true);
      lines.push('実験フラグを消しました');
    } else if (w === 'log') {
      logBuf.length = 0;
      lines.push('記録したログを消しました');
    } else lines.push(`不明な reset 対象: ${w}`);
  }
  return { lines };
}

function cmdLog(args) {
  const n = Math.max(1, Math.min(200, Number(args.last) || 50));
  const items = logBuf.slice(-n);
  return { lines: items.length ? items.map((x) => `[${x.at}] ${x.level}: ${x.text}`) : ['（警告・エラーの記録はありません。記録はデバッグモードを ON にしてから始まります）'] };
}

function stackLines(err) {
  const st = String(err?.stack || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 8);
  return st.length ? ['  スタック:', ...st.map((x) => `    ${x.replace(/https?:\/\/[^\s)]*\/assets\/studio\//g, '')}`)] : [];
}

// ---------------------------------------------------------------------------
// 実行
// ---------------------------------------------------------------------------
/**
 * @param parsed parseDebugPaste の戻り値（kind: 'debug'）
 * @param ctx { clips, deckMap, audioData, bpm, exportConfig, bgConfig, mutedLanes, soloLanes, soloGroupIds, openBenchmark(recipeObj) }
 * @param onStep (index, total, cmdName) => void
 * @returns { text, files }
 */
export async function runDebugCommands(parsed, ctx, onStep) {
  const out = [
    `# VERMILION STUDIO デバッグ結果`,
    `アプリ: VERMILION STUDIO v${APP_VERSION}（WordPressプラグイン／ブラウザの音ハメ動画エディタ）`,
    `実行日時: ${nowIso()}`,
    ...deviceLines(),
  ];
  if (parsed.purpose) out.push(`目的: ${parsed.purpose}`);
  out.push(`コマンド: ${JSON.stringify(parsed.raw)}`, '');
  const files = [];
  for (let i = 0; i < parsed.commands.length; i++) {
    const c = parsed.commands[i] || {};
    const name = String(c.cmd || '');
    onStep?.(i, parsed.commands.length, name);
    out.push(`## ${i + 1}. ${name}`);
    try {
      let r;
      if (name === 'env') r = await cmdEnv(c, ctx);
      else if (name === 'project') r = cmdProject(c, ctx);
      else if (name === 'renderFrame') r = await cmdRenderFrame(c, ctx);
      else if (name === 'setFlags') r = cmdSetFlags(c);
      else if (name === 'setPreview') r = cmdSetPreview(c);
      else if (name === 'reset') r = await cmdReset(c);
      else if (name === 'log') r = cmdLog(c);
      else if (name === 'benchmark') {
        const recipe = { format: 'vermilion-benchmark', ...c };
        delete recipe.cmd;
        ctx.openBenchmark?.(recipe);
        r = { lines: ['ベンチマーク画面を開いて計測を始めました。結果はベンチマーク画面の「結果をテキストでコピー」で返してください'] };
      } else r = { lines: [`不明なコマンドです（使えるもの: env / project / renderFrame / setFlags / setPreview / reset / log / benchmark）`] };
      out.push(...r.lines);
      if (r.files) files.push(...r.files);
    } catch (err) {
      out.push(`エラー: ${err?.name || ''} ${err?.message || err}`);
      out.push(...stackLines(err));
    }
    out.push('');
    await new Promise((res) => setTimeout(res, 0));
  }
  return { text: out.join('\n'), files };
}

// ---------------------------------------------------------------------------
// AI 向けリファレンス（DEBUG_COMMANDS.md と同じ内容）
// ---------------------------------------------------------------------------
export const DEBUG_REFERENCE = `# VERMILION STUDIO デバッグコマンド リファレンス（AI向け）

VERMILION STUDIO は WordPress プラグインとして動く、ブラウザの音ハメ動画エディタです（Canvas 2D で描画し、WebCodecs の H.264 で mp4 に書き出す）。
ユーザーが設定 →「全般」→「デバッグモード」を ON にすると、編集画面の上に「🧪 デバッグ」バーが出ます。
バーの「📋 貼って実行」は、クリップボードの JSON を読み取って実行し、結果を自己完結したテキスト（アプリの版・端末・目的・コマンド・結果）で表示します。ユーザーはそれをコピー／共有して AI に返します。

## 形式
\`\`\`json
{
  "format": "vermilion-debug",
  "purpose": "この調査で確かめたいこと（結果に記録される）",
  "commands": [
    { "cmd": "env" },
    { "cmd": "renderFrame", "t": 4.5, "variants": [ { "name": "標準" }, { "name": "影なし", "shadow": "off" } ] }
  ]
}
\`\`\`
- commands は最大20個。上から順に実行し、1つが失敗しても続ける（失敗したコマンドにはエラーとスタックが出る）。
- コードフェンスや前後の文章、行末の // コメントが付いていても読める。
- "format": "vermilion-benchmark" の計測レシピを貼った場合は、ベンチマーク画面を開いて計測する（下記 benchmark と同じ）。
- "format": "vermilion-studio-patch" / "vermilion-studio-group-patch" の差分パッチJSONを貼った場合は、そのままプロジェクトへ適用する（Undo履歴にも積まれる）。

## コマンド一覧
### env — 端末・ブラウザの調査
引数: width, height, fps（H.264 対応を確かめる大きさ。省略時 720×1280・30fps）
結果: UA・コア数・メモリ・画面、ctx.filter（ぼかし）対応と影のぼかし方式、OffscreenCanvas / Worker / createImageBitmap、WebGL の GPU 名と最大テクスチャ、VideoEncoder / AudioEncoder / MediaRecorder の有無、H.264 各プロファイル×ハードウェア指定の isConfigSupported 結果、AAC 対応、覚えているエンコード方式、保存領域、途中保存された書き出し、端末に記憶している設定キー、プレビュー設定、影とぼかしの作業キャンバスの使用量（枚数・画素数）、実験フラグ。

### project — 開いているプロジェクトの概要
引数: top（大きい素材を何個出すか、既定5）
結果: 音源・BPM、クリップの種類別の数、リグごとのパーツ数・影を落とす数・影グループ・擬似ライト設定・表示優先度、使用中の素材数と画素の合計（メモリ目安）、大きい素材、書き出し設定。

### renderFrame — 1フレームを描いて時間を測る（書き出しと同じ描き方）
引数:
- t: 曲の頭からの秒（既定0）
- width: 描く幅（90〜1440、既定720。高さは 16:9 縦）
- repeat: 計測回数（1〜30、既定5。最初の1回は準備として除外）
- variants: 条件の一覧（最大6）。各要素 { "name", "shadow": "full"|"lite"|"off", "blur": "canvas2d"|"webgl", "shadowCpu": true|false（省略時は自動） }
- image: false で画像を作らない（既定は各条件の PNG を作り、共有できる。ファイル名は条件の番号つき）
- 注: 影が off のときは、リグのパーツも「その他クリップ」に数えられる
- 1つの条件で失敗しても残りは測る。失敗した条件には、失敗した段階（準備の描画／読み出し／計測の描画／画像の作成）とスタックが出る
結果: 条件ごとに「GPU完了まで」（描画命令＋GPUの実処理。getImageData で完了を待つ）と「JS」の時間、JS側の内訳（影処理・うちぼかし・影を落とすパーツ・リグ内パーツ・リグ合成・その他クリップ・影の個数）。

### setFlags — 実験フラグを端末に保存（デバッグモードが ON の間、プレビューと通常の書き出しにも効く）
引数: flags { "forceBlur": "webgl"|"canvas2d"|null, "shadowCpu": true|false }
- forceBlur: ブラウザ標準のぼかし（ctx.filter）が使える端末でも、指定した方式で影をぼかす
- shadowCpu: true＝影の作業キャンバスを CPU 描画（willReadFrequently）に、false＝GPU に強制。null は自動（ctx.filter が効かない Safari では CPU）

### setPreview — プレビュー設定を変える
引数: fpsCap（"auto" | 60 | 30 | 24 など）、resolution（"fit" | "full"）、shadow（"full" | "lite" | "off"）、shadowAuto（true | false）

### reset — 記憶している状態を消す
引数: what（文字列または配列）: "encodeStrategy"（成功したエンコード方式の記憶）/ "exportResume"（途中保存された書き出し）/ "flags"（実験フラグ）/ "log"（ログ）

### log — 記録した警告・エラーを見る
引数: last（直近何件、既定50、最大200）。デバッグモードを ON にした後の console.warn / console.error / 未処理の例外を記録している。

### benchmark — 書き出しベンチマーク（実際に mp4 を書き出して速さを測る）
引数は計測レシピと同じ: purpose, start, length, fps, runs[{ key, name, parallel: "auto"|"off", shadow: "full"|"lite"|"off", blur: "native"|"canvas2d"|"webgl", shadowCpu: true|false（省略時は自動） }]（最大8回。1回目が比較の基準）
ベンチマーク画面が開いて計測が始まる。結果（スコア＝f/s×画素係数×100、1フレームの時間の内訳、使った方式）はベンチマーク画面からユーザーが返す。ビットレートは固定6Mbps、方式は WebCodecs 高速。

## 読み方のヒント
- 描画は GPU で遅れて実行されることがある。書き出しでは「VideoFrame作成」、renderFrame では「GPU完了まで」と「JS」の差が、GPU の実処理の目安。
- iPhone / iPad の Safari は ctx.filter（ぼかし）に対応しておらず、影のぼかしは代わりの方式（キャンバス重ね描き／WebGL）になる。
- 書き出しのエンコード方式表記は「渡し方/コーデック」（canvas＝キャンバスから直接、rgba＝画素データ、bitmap＝ImageBitmap）。
`;
