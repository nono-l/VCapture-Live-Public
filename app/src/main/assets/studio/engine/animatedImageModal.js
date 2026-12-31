import React, { useState, useEffect } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { formatClock } from './exportProgress.js?ver=8.4.2';
import { Icons } from './icons.js?ver=8.4.2';
import {
  ANIMATED_IMAGE_FORMATS,
  computeAnimatedImagePlan,
  detectNativeWebpEncodeSupport,
} from './exporter.js?ver=8.4.2';
import { getStageSize } from './renderer.js?ver=8.4.2';

const html = htm.bind(React.createElement);

// v8.1.0: 解像度ラベルは現在のステージ寸法 × 倍率で計算する。
const animDimsLabel = (factor) => {
  const s = getStageSize();
  const r = (v) => Math.max(2, Math.round(v / 2) * 2);
  return `${r(s.width * factor)}×${r(s.height * factor)}`;
};

export function AnimatedImageExportModal({
  isOpen,
  onClose,
  audioData,
  currentTime = 0,
  selectedClip = null,
  exportConfig,
  setExportConfig,
  exportRange,
  setExportRange,
  exportState,
  onExportAnimatedImage,
  onCancelExport,
  onShareExport,
  presetScope = null,
  onClearPresetScope,
}) {
  const [nativeWebpOk, setNativeWebpOk] = useState(null);
  const [scopeSolo, setScopeSolo] = useState(Boolean(presetScope?.solo));
  const [sessionExported, setSessionExported] = useState(false);

  useEffect(() => {
    let alive = true;
    detectNativeWebpEncodeSupport().then((ok) => {
      if (alive) setNativeWebpOk(Boolean(ok));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setScopeSolo(Boolean(presetScope?.solo));
      setSessionExported(false);
    }
  }, [isOpen, presetScope]);

  if (!isOpen) return null;

  const maxDuration = Math.max(0.1, Number(audioData?.duration) || 30);
  const animFmt = exportConfig?.animFormat || 'gif';
  const animFmtMeta = ANIMATED_IMAGE_FORMATS.find((f) => f.id === animFmt) || ANIMATED_IMAGE_FORMATS[0];

  const hasPresetRange =
    presetScope &&
    Number.isFinite(Number(presetScope.start)) &&
    Number.isFinite(Number(presetScope.end)) &&
    Number(presetScope.end) > Number(presetScope.start);

  const effUseRange = hasPresetRange ? true : Boolean(exportRange?.enabled);
  const effStart = hasPresetRange
    ? Math.max(0, Number(presetScope.start) || 0)
    : effUseRange
    ? Math.max(0, Number(exportRange?.start) || 0)
    : 0;
  const effEnd = hasPresetRange
    ? Math.min(maxDuration, Math.max(effStart + 0.1, Number(presetScope.end) || maxDuration))
    : effUseRange
    ? Math.min(maxDuration, Math.max(effStart + 0.1, Number(exportRange?.end) || maxDuration))
    : maxDuration;
  const targetDur = Math.max(0.1, effEnd - effStart);

  const plan = computeAnimatedImagePlan({
    format: animFmt,
    durationSec: targetDur,
    resolution: exportConfig?.animResolution || '360p',
    fps: Number(exportConfig?.animFps) || 12,
    gifColors: Number(exportConfig?.gifColors) || 256,
    gifDither: exportConfig?.gifDither !== false,
    webpQuality: Number(exportConfig?.webpQuality) || 80,
    transparentBg: Boolean(exportConfig?.animTransparentBg),
  });

  const isExporting = Boolean(exportState?.active);
  const hasCompletedAnim =
    sessionExported &&
    !isExporting &&
    Boolean(exportState?.url) &&
    Boolean(exportState?.file?.type?.startsWith('image/'));

  const isPortraitMobile =
    typeof window !== 'undefined' && (window.innerHeight > window.innerWidth || window.innerWidth <= 640);

  const setQuickRangeFromCurrent = (spanSec) => {
    if (presetScope) onClearPresetScope?.();
    const s = Math.max(0, Math.min(maxDuration - 0.1, Number(currentTime.toFixed(2))));
    const e = Math.min(maxDuration, Number((s + spanSec).toFixed(2)));
    setExportRange({
      enabled: true,
      start: s,
      end: Math.max(Number((s + 0.2).toFixed(2)), e),
    });
  };

  const handleStartExport = () => {
    if (!audioData || isExporting) return;
    setSessionExported(true);
    const suffix = presetScope
      ? `${presetScope.label || (presetScope.groupIds?.length === 1 ? presetScope.groupIds[0] : `${presetScope.groupIds?.length || 1}groups`)}${scopeSolo ? '_solo' : ''}`
      : '';
    onExportAnimatedImage?.({
      format: animFmt,
      overrideStartTime: hasPresetRange ? effStart : null,
      overrideEndTime: hasPresetRange ? effEnd : null,
      overrideSoloGroupIds:
        presetScope && scopeSolo && Array.isArray(presetScope.groupIds) && presetScope.groupIds.length > 0
          ? presetScope.groupIds
          : null,
      fileNameSuffix: suffix,
    });
  };

  return html`
    <div
      className="fixed inset-0 z-[100125] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      onClick=${() => {
        if (!isExporting) onClose?.();
      }}
    >
      <div
        className="w-full max-w-md max-h-[90vh] bg-zinc-900 border border-fuchsia-500/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick=${(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-950/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-fuchsia-600/25 border border-fuchsia-500/50 flex items-center justify-center text-fuchsia-300 shrink-0">
              <${Icons.Image} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-zinc-100 truncate">
                アニメーション画像 書き出し
              </h3>
              <p className="text-[10px] text-fuchsia-300/80 truncate">
                GIF / APNG / WebP（iPhone Safari対応）
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled=${isExporting}
            onClick=${onClose}
            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-xs font-semibold shrink-0"
          >
            閉じる
          </button>
        </div>

        <div className="p-3.5 overflow-y-auto space-y-3">
          ${isExporting && html`
            <div className="p-3.5 rounded-xl bg-fuchsia-950/40 border border-fuchsia-500/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-4 h-4 border-2 border-fuchsia-400 border-t-transparent rounded-full animate-spin shrink-0"></span>
                  <span className="text-xs font-bold text-fuchsia-100">
                    ${animFmtMeta.label} を書き出し中...
                  </span>
                </div>
                <span className="text-sm font-mono font-bold text-fuchsia-200">
                  ${Math.round((exportState.progress || 0) * 100)}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-zinc-950 overflow-hidden border border-fuchsia-800/60">
                <div
                  className="h-full bg-gradient-to-r from-fuchsia-500 to-rose-400 transition-all duration-150"
                  style=${{ width: `${Math.max(2, Math.min(100, Math.round((exportState.progress || 0) * 100)))}%` }}
                />
              </div>
              <!-- v6.18.6: フレーム数・経過・残り時間 -->
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono">
                <span className="text-zinc-200">${exportState.frames?.total ? `${exportState.frames.done}/${exportState.frames.total}フレーム` : '準備・仕上げ中'}</span>
                <span className="text-zinc-400">経過 ${formatClock(exportState.elapsedSec || 0)}</span>
                <span className="text-emerald-300 font-bold">
                  ${typeof exportState.etaSec === 'number' && Number.isFinite(exportState.etaSec) ? `残り 約${formatClock(exportState.etaSec)}` : '残り時間を計算中…'}
                </span>
              </div>
              <div className="text-[10px] font-mono text-zinc-500 break-all">
                ${exportState.label || 'レンダリング中...'}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick=${onCancelExport}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold"
                >
                  書き出しを中止する
                </button>
              </div>
            </div>
          `}

          ${hasCompletedAnim && html`
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-emerald-200">
                    ${String(exportState.format || animFmt).toUpperCase()} の書き出しが完了しました
                  </div>
                  <div className="text-[10px] font-mono text-emerald-300/80 truncate">
                    ${exportState.file?.name || ''} ${exportState.meta ? `| ${exportState.meta}` : ''}
                  </div>
                </div>
              </div>
              <div
                className="rounded-xl overflow-hidden border border-zinc-700 flex items-center justify-center max-h-[42vh] p-2"
                style=${{
                  backgroundImage:
                    'linear-gradient(45deg, #27272a 25%, #18181b 25%), linear-gradient(-45deg, #27272a 25%, #18181b 25%), linear-gradient(45deg, #18181b 75%, #27272a 75%), linear-gradient(-45deg, #18181b 75%, #27272a 75%)',
                  backgroundSize: '14px 14px',
                  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0px',
                }}
              >
                <img
                  src=${exportState.url}
                  alt=${exportState.file?.name || 'animated image preview'}
                  className="max-h-[38vh] max-w-full object-contain rounded"
                />
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                iPhone Safariでは「共有シートで保存」または上の画像を長押しして「写真に追加」／「ファイルに保存」できます。
              </p>
              <div className="grid grid-cols-2 gap-2">
                ${isPortraitMobile
                  ? html`
                      <button
                        type="button"
                        onClick=${onShareExport}
                        className="py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                      >
                        <${Icons.Share2} className="w-3.5 h-3.5" />
                        <span>共有シートで保存</span>
                      </button>
                      <a
                        href=${exportState.url}
                        download=${exportState.file?.name || 'vermilion_anim.gif'}
                        className="py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <${Icons.Download} className="w-3.5 h-3.5" />
                        <span>直接保存</span>
                      </a>
                    `
                  : html`
                      <a
                        href=${exportState.url}
                        download=${exportState.file?.name || 'vermilion_anim.gif'}
                        className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                      >
                        <${Icons.Download} className="w-3.5 h-3.5" />
                        <span>ファイル保存</span>
                      </a>
                      <button
                        type="button"
                        onClick=${onShareExport}
                        className="py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <${Icons.Share2} className="w-3.5 h-3.5" />
                        <span>共有</span>
                      </button>
                    `}
              </div>
            </div>
          `}

          ${presetScope && html`
            <div className="p-2.5 rounded-xl bg-sky-950/50 border border-sky-500/50 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-sky-200 truncate">
                  対象グループ: ${presetScope.label || presetScope.groupIds?.join(', ')}
                </div>
                <button
                  type="button"
                  disabled=${isExporting}
                  onClick=${() => onClearPresetScope?.()}
                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300 whitespace-nowrap"
                >
                  全体設定へ戻す
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                <span className="font-mono text-sky-300">
                  区間: ${effStart.toFixed(2)}s 〜 ${effEnd.toFixed(2)}s (${targetDur.toFixed(1)}s)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setScopeSolo(false)}
                    className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                      !scopeSolo
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    本番(全層)
                  </button>
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setScopeSolo(true)}
                    className=${`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                      scopeSolo
                        ? 'bg-sky-600 border-sky-500 text-white'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    グループのみ
                  </button>
                </div>
              </div>
            </div>
          `}

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-zinc-200">1. 出力形式</div>
            <div className="grid grid-cols-3 gap-1.5">
              ${ANIMATED_IMAGE_FORMATS.map((f) => html`
                <button
                  key=${f.id}
                  type="button"
                  disabled=${isExporting}
                  onClick=${() => setExportConfig((p) => ({ ...p, animFormat: f.id }))}
                  className=${`px-2.5 py-2 rounded-xl border text-left transition disabled:opacity-50 ${
                    animFmt === f.id
                      ? 'bg-fuchsia-600/30 border-fuchsia-400 text-white shadow'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800/70'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center justify-between">
                    <span>${f.label}</span>
                    <span className="text-[10px] font-mono opacity-75">.${f.ext}</span>
                  </div>
                  <div className="text-[9px] text-fuchsia-200/85 truncate mt-0.5">${f.badge}</div>
                </button>
              `)}
            </div>
            <div className="text-[10px] text-zinc-400 bg-zinc-950/80 px-2.5 py-1.5 rounded-lg border border-zinc-800/80">
              ${animFmtMeta.description}
              ${animFmt === 'webp' && nativeWebpOk === false && html`
                <div className="text-[9px] text-amber-300 mt-0.5">
                  ※ Safari環境を検知：初回のみ軽量WASMエンコーダを自動読込して生成します（完全オフラインはAPNG/GIF推奨）。
                </div>
              `}
            </div>
          </div>

          ${!hasPresetRange && html`
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-zinc-200">2. 書き出し範囲</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setExportRange((r) => ({ ...r, enabled: false }))}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                      !exportRange?.enabled
                        ? 'bg-fuchsia-600 border-fuchsia-500 text-white'
                        : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    フル尺 (${maxDuration.toFixed(1)}s)
                  </button>
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setExportRange((r) => ({ ...r, enabled: true }))}
                    className=${`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                      exportRange?.enabled
                        ? 'bg-fuchsia-600 border-fuchsia-500 text-white'
                        : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                    }`}
                  >
                    指定範囲
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                ${[3, 5, 10].map((sec) => html`
                  <button
                    key=${sec}
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setQuickRangeFromCurrent(sec)}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] text-zinc-200"
                  >
                    現在位置から${sec}秒
                  </button>
                `)}
                ${selectedClip && html`
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() =>
                      setExportRange({
                        enabled: true,
                        start: Number(selectedClip.startTime.toFixed(2)),
                        end: Number(selectedClip.endTime.toFixed(2)),
                      })
                    }
                    className="px-2 py-1 rounded bg-emerald-900/60 hover:bg-emerald-800/70 border border-emerald-600/50 text-[10px] text-emerald-200"
                  >
                    選択クリップ区間
                  </button>
                `}
              </div>

              ${exportRange?.enabled && html`
                <div className="p-2 rounded-lg bg-zinc-950/90 border border-zinc-800 flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="text-zinc-400">開始</span>
                  <input
                    type="number"
                    min="0"
                    max=${Math.max(0, Number((maxDuration - 0.1).toFixed(2)))}
                    step="0.1"
                    disabled=${isExporting}
                    value=${Number(exportRange.start) || 0}
                    onChange=${(e) => {
                      const s = Math.max(0, Math.min(maxDuration - 0.1, Number(e.target.value) || 0));
                      setExportRange((r) => ({ ...r, enabled: true, start: s, end: Math.max(s + 0.1, r.end) }));
                    }}
                    className="w-16 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-white text-center"
                  />
                  <span className="text-zinc-400">〜 終了</span>
                  <input
                    type="number"
                    min="0.1"
                    max=${Number(maxDuration.toFixed(2))}
                    step="0.1"
                    disabled=${isExporting}
                    value=${Number(exportRange.end ?? maxDuration)}
                    onChange=${(e) => {
                      const en = Math.max(0.1, Math.min(maxDuration, Number(e.target.value) || maxDuration));
                      setExportRange((r) => ({ ...r, enabled: true, end: Math.max(r.start + 0.1, en) }));
                    }}
                    className="w-16 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-white text-center"
                  />
                  <span className="font-mono text-fuchsia-300 ml-auto">(${targetDur.toFixed(1)}秒間)</span>
                </div>
              `}
            </div>
          `}

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-zinc-200">${hasPresetRange ? '2' : '3'}. 解像度・FPS・画質</div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] text-zinc-400 block">解像度</label>
                <select
                  disabled=${isExporting}
                  value=${exportConfig?.animResolution || '360p'}
                  onChange=${(e) => setExportConfig((p) => ({ ...p, animResolution: e.target.value }))}
                  className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-fuchsia-800/70 text-[11px] font-mono text-fuchsia-100"
                >
                  <option value="180p">${animDimsLabel(0.25)} (超軽量)</option>
                  <option value="270p">${animDimsLabel(0.375)} (軽量)</option>
                  <option value="360p">${animDimsLabel(0.5)} (標準・推奨)</option>
                  <option value="480p">${animDimsLabel(2 / 3)} (高画質)</option>
                  <option value="720p">${animDimsLabel(1)} (原寸)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-zinc-400 block">フレームレート (FPS)</label>
                <select
                  disabled=${isExporting}
                  value=${Number(exportConfig?.animFps) || 12}
                  onChange=${(e) => setExportConfig((p) => ({ ...p, animFps: Number(e.target.value) }))}
                  className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-fuchsia-800/70 text-[11px] font-mono text-fuchsia-100"
                >
                  <option value=${5}>5 FPS (コマ送り)</option>
                  <option value=${8}>8 FPS (超軽量)</option>
                  <option value=${10}>10 FPS (軽量)</option>
                  <option value=${12}>12 FPS (推奨)</option>
                  <option value=${15}>15 FPS (滑らか)</option>
                  <option value=${20}>20 FPS (高滑らか)</option>
                  <option value=${24}>24 FPS (シネマ)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] text-zinc-400 block">ループ再生</label>
                <select
                  disabled=${isExporting}
                  value=${Number(exportConfig?.animLoopCount ?? 0)}
                  onChange=${(e) => setExportConfig((p) => ({ ...p, animLoopCount: Number(e.target.value) }))}
                  className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-[11px] font-mono text-zinc-200"
                >
                  <option value=${0}>無限ループ</option>
                  <option value=${1}>1回のみ再生</option>
                  <option value=${3}>3回ループ</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-zinc-400 block">背景オプション</label>
                <label
                  className=${`w-full px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                    exportConfig?.animTransparentBg
                      ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 font-semibold'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled=${isExporting}
                    checked=${Boolean(exportConfig?.animTransparentBg)}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, animTransparentBg: e.target.checked }))}
                    className="accent-fuchsia-400"
                  />
                  <span>背景を透過する</span>
                </label>
              </div>
            </div>

            ${animFmt === 'gif' && html`
              <div className="p-2 rounded-lg bg-zinc-950/80 border border-zinc-800 flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="text-zinc-400">GIF色数:</span>
                ${[64, 128, 256].map((c) => html`
                  <button
                    key=${c}
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setExportConfig((p) => ({ ...p, gifColors: c }))}
                    className=${`px-2 py-0.5 rounded border font-mono ${
                      (Number(exportConfig?.gifColors) || 256) === c
                        ? 'bg-fuchsia-500/30 border-fuchsia-400 text-fuchsia-100 font-bold'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    ${c}色
                  </button>
                `)}
                <label
                  className=${`px-2 py-0.5 rounded border flex items-center gap-1 cursor-pointer ml-auto ${
                    exportConfig?.gifDither !== false
                      ? 'bg-fuchsia-500/20 border-fuchsia-500/70 text-fuchsia-100'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled=${isExporting}
                    checked=${exportConfig?.gifDither !== false}
                    onChange=${(e) => setExportConfig((p) => ({ ...p, gifDither: e.target.checked }))}
                    className="accent-fuchsia-400"
                  />
                  <span>ディザリング</span>
                </label>
              </div>
            `}

            ${animFmt === 'webp' && html`
              <div className="p-2 rounded-lg bg-zinc-950/80 border border-zinc-800 flex items-center gap-2 text-[10px]">
                <span className="text-zinc-400 whitespace-nowrap">WebP画質:</span>
                <input
                  type="range"
                  min="40"
                  max="100"
                  step="5"
                  disabled=${isExporting}
                  value=${Number(exportConfig?.webpQuality) || 80}
                  onChange=${(e) => setExportConfig((p) => ({ ...p, webpQuality: Number(e.target.value) }))}
                  className="flex-1 accent-fuchsia-400"
                />
                <span className="font-mono text-fuchsia-200 font-bold w-9 text-right">
                  ${Number(exportConfig?.webpQuality) || 80}%
                </span>
              </div>
            `}
          </div>

          <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-1.5">
            <div className="text-[11px] font-mono flex flex-wrap items-center justify-between gap-1">
              <span className="text-zinc-300">
                ${plan.resolutionLabel} / ${plan.targetFps}fps / 全${plan.totalFrames}f (${targetDur.toFixed(1)}s)
              </span>
              <span className=${plan.heavyWarning ? 'text-amber-300 font-bold' : 'text-fuchsia-300 font-bold'}>
                目安: 約${plan.estimatedMb.toFixed(1)}MB
              </span>
            </div>
            ${plan.heavyWarning && html`
              <div className="text-[10px] text-amber-200 bg-amber-950/50 border border-amber-600/50 rounded-lg px-2 py-1.5 flex flex-wrap items-center justify-between gap-1.5">
                <span>フレーム数が多めです（${plan.totalFrames}f）。スマホでは3〜15秒に絞ると高速＆軽量です。</span>
                ${!effUseRange && html`
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setQuickRangeFromCurrent(5)}
                    className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold whitespace-nowrap"
                  >
                    現在位置から5秒指定
                  </button>
                `}
              </div>
            `}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950/90 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled=${isExporting}
            onClick=${onClose}
            className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-300 text-xs font-semibold"
          >
            キャンセル
          </button>
          <button
            type="button"
            disabled=${isExporting || !audioData}
            onClick=${handleStartExport}
            className="flex-1 py-2 px-4 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
          >
            <${Icons.Image} className="w-4 h-4" />
            <span>
              ${isExporting
                ? `書き出し中 (${Math.round((exportState.progress || 0) * 100)}%)`
                : hasCompletedAnim
                ? `この設定で ${animFmtMeta.label} を再出力`
                : `${animFmtMeta.label} (.${animFmtMeta.ext}) を書き出す`}
            </span>
          </button>
        </div>
      </div>
    </div>
  `;
}
