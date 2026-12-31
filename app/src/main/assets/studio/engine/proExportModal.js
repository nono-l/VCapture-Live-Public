import React, { useState, useEffect, useMemo } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { formatClock } from './exportProgress.js?ver=8.4.2';
import { Icons } from './icons.js?ver=8.4.2';
import {
  PRO_CONTAINERS,
  PRO_VIDEO_CODECS,
  PRO_AUDIO_CODECS,
  PRO_H264_PROFILES,
  PRO_EXPORT_PRESETS,
  computeExportPlan,
  normalizeProExportOptions,
  detectProExportSupport,
} from './exporter.js?ver=8.4.2';
import { getStageSize } from './renderer.js?ver=8.4.2';

const html = htm.bind(React.createElement);

// v8.1.0: 解像度はステージに対する倍率。ラベルの寸法は現在のステージ
// から計算する (既定ステージでは従来どおりの表示になる)。
const stageDimsLabel = (factor) => {
  const s = getStageSize();
  const r = (v) => Math.max(2, Math.round(v / 2) * 2);
  return `${r(s.width * factor)}×${r(s.height * factor)}`;
};
const resolutionOptions = () => [
  { id: 'auto', label: '自動', sub: 'ビットレート連動' },
  { id: '1080p', label: stageDimsLabel(1.5), sub: 'ステージ×1.5' },
  { id: '720p', label: stageDimsLabel(1), sub: 'ステージ原寸' },
  { id: '540p', label: stageDimsLabel(0.75), sub: 'ステージ×0.75' },
  { id: '360p', label: stageDimsLabel(0.5), sub: 'ステージ×0.5' },
];

const FPS_OPTIONS = [12, 15, 24, 30, 60];
const AUDIO_BITRATE_OPTIONS = [64_000, 96_000, 128_000, 192_000, 256_000, 320_000];
const AUDIO_RATE_OPTIONS = [
  { value: 48000, label: '48 kHz（動画標準）' },
  { value: 44100, label: '44.1 kHz（CD標準）' },
];
const KEYFRAME_OPTIONS = [
  { value: 1, label: '1秒（高シーク精度）' },
  { value: 2, label: '2秒（標準）' },
  { value: 3, label: '3秒（圧縮重視）' },
  { value: 5, label: '5秒（高圧縮）' },
];

export function ProExportModal({
  isOpen,
  onClose,
  audioData,
  currentTime = 0,
  exportConfig,
  setExportConfig,
  exportRange,
  setExportRange,
  exportState,
  onExportVideo,
  onCancelExport,
  onShareExport,
}) {
  const [supportInfo, setSupportInfo] = useState(null);
  const [checkingSupport, setCheckingSupport] = useState(false);
  const [sessionExported, setSessionExported] = useState(false);

  const proOpts = useMemo(
    () =>
      normalizeProExportOptions({
        container: exportConfig?.proContainer || 'mp4',
        videoCodec: exportConfig?.proVideoCodec || 'avc',
        h264Profile: exportConfig?.proH264Profile || 'auto',
        bitrateMode: exportConfig?.proBitrateMode || 'variable',
        keyFrameIntervalSec: exportConfig?.proKeyFrameIntervalSec ?? 2,
        hardwareAcceleration: exportConfig?.proHardwareAcceleration || 'no-preference',
        audioCodec: exportConfig?.proAudioCodec || 'aac',
        audioBitrate: exportConfig?.proAudioBitrate ?? 128_000,
        audioSampleRate: exportConfig?.proAudioSampleRate ?? 48000,
        audioChannels: exportConfig?.proAudioChannels ?? 2,
      }),
    [exportConfig]
  );

  const maxDuration = Math.max(0.1, Number(audioData?.duration) || 30);
  const useRange = Boolean(exportRange?.enabled);
  const effStart = useRange ? Math.max(0, Number(exportRange?.start) || 0) : 0;
  const effEnd = useRange
    ? Math.min(maxDuration, Math.max(effStart + 0.1, Number(exportRange?.end) || maxDuration))
    : maxDuration;
  const targetDur = Math.max(0.1, effEnd - effStart);

  const plan = useMemo(
    () =>
      computeExportPlan({
        durationSec: targetDur,
        sizeLimitEnabled: Boolean(exportConfig?.sizeLimitEnabled),
        targetSizeMb: Number(exportConfig?.targetSizeMb) || 50,
        fixedBitrate: Number(exportConfig?.bitrate) || 6_000_000,
        exportResolution: exportConfig?.exportResolution || 'auto',
        fps: Number(exportConfig?.fps) || 30,
        audioBitrateOverride: proOpts.audioCodec === 'none' ? 0 : proOpts.audioBitrate,
      }),
    [
      targetDur,
      exportConfig?.sizeLimitEnabled,
      exportConfig?.targetSizeMb,
      exportConfig?.bitrate,
      exportConfig?.exportResolution,
      exportConfig?.fps,
      proOpts.audioCodec,
      proOpts.audioBitrate,
    ]
  );

  useEffect(() => {
    if (isOpen) {
      setSessionExported(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    setCheckingSupport(true);
    detectProExportSupport({
      ...proOpts,
      width: plan.outWidth,
      height: plan.outHeight,
      fps: plan.targetFps,
      videoBitrate: plan.videoBitrate,
      audioBitrate: plan.audioBitrate,
      exportEngine: exportConfig?.exportEngine || 'auto',
    })
      .then((res) => {
        if (alive) {
          setSupportInfo(res);
          setCheckingSupport(false);
        }
      })
      .catch(() => {
        if (alive) {
          setSupportInfo(null);
          setCheckingSupport(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [
    isOpen,
    proOpts.container,
    proOpts.videoCodec,
    proOpts.h264Profile,
    proOpts.bitrateMode,
    proOpts.hardwareAcceleration,
    proOpts.audioCodec,
    proOpts.audioSampleRate,
    proOpts.audioChannels,
    plan.outWidth,
    plan.outHeight,
    plan.targetFps,
    plan.videoBitrate,
    plan.audioBitrate,
    exportConfig?.exportEngine,
  ]);

  if (!isOpen) return null;

  const isExporting = Boolean(exportState?.active);
  const hasCompletedVideo =
    sessionExported &&
    !isExporting &&
    Boolean(exportState?.url) &&
    Boolean(exportState?.file?.type?.startsWith('video/'));

  const activeContainerMeta =
    PRO_CONTAINERS.find((c) => c.id === proOpts.container) || PRO_CONTAINERS[0];

  const updatePro = (patch) => {
    setExportConfig((prev) => {
      const nextRaw = {
        container: patch.proContainer ?? prev.proContainer ?? 'mp4',
        videoCodec: patch.proVideoCodec ?? prev.proVideoCodec ?? 'avc',
        h264Profile: patch.proH264Profile ?? prev.proH264Profile ?? 'auto',
        bitrateMode: patch.proBitrateMode ?? prev.proBitrateMode ?? 'variable',
        keyFrameIntervalSec: patch.proKeyFrameIntervalSec ?? prev.proKeyFrameIntervalSec ?? 2,
        hardwareAcceleration: patch.proHardwareAcceleration ?? prev.proHardwareAcceleration ?? 'no-preference',
        audioCodec: patch.proAudioCodec ?? prev.proAudioCodec ?? 'aac',
        audioBitrate: patch.proAudioBitrate ?? prev.proAudioBitrate ?? 128_000,
        audioSampleRate: patch.proAudioSampleRate ?? prev.proAudioSampleRate ?? 48000,
        audioChannels: patch.proAudioChannels ?? prev.proAudioChannels ?? 2,
      };
      const norm = normalizeProExportOptions(nextRaw);
      return {
        ...prev,
        ...patch,
        proContainer: norm.container,
        proVideoCodec: norm.videoCodec,
        proH264Profile: norm.h264Profile,
        proBitrateMode: norm.bitrateMode,
        proKeyFrameIntervalSec: norm.keyFrameIntervalSec,
        proHardwareAcceleration: norm.hardwareAcceleration,
        proAudioCodec: norm.audioCodec,
        proAudioBitrate: norm.audioBitrate,
        proAudioSampleRate: norm.audioSampleRate,
        proAudioChannels: norm.audioChannels,
      };
    });
  };

  const applyPreset = (preset) => {
    setExportConfig((prev) => ({
      ...prev,
      sizeLimitEnabled: Boolean(preset.sizeLimitEnabled),
      ...(preset.targetSizeMb ? { targetSizeMb: preset.targetSizeMb } : {}),
      ...(preset.bitrate ? { bitrate: preset.bitrate } : {}),
      exportResolution: preset.exportResolution,
      fps: preset.fps,
      exportEngine: preset.exportEngine || 'auto',
      proContainer: preset.container,
      proVideoCodec: preset.videoCodec,
      proH264Profile: preset.h264Profile || 'auto',
      proBitrateMode: preset.bitrateMode || 'variable',
      proKeyFrameIntervalSec: preset.keyFrameIntervalSec ?? 2,
      proHardwareAcceleration: preset.hardwareAcceleration || 'no-preference',
      proAudioCodec: preset.audioCodec,
      proAudioBitrate: preset.audioBitrate ?? 128_000,
      proAudioSampleRate: preset.audioSampleRate ?? 48000,
      proAudioChannels: preset.audioChannels ?? 2,
    }));
  };

  const setQuickRangeFromCurrent = (spanSec) => {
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
    onExportVideo?.({
      aiDebugMode: false,
      useProExport: true,
      proExport: proOpts,
    });
  };

  const totalFrames = Math.max(1, Math.ceil(targetDur * plan.targetFps));
  const bitrateMbps = Number((Number(exportConfig?.bitrate || 6_000_000) / 1_000_000).toFixed(1));

  const statusBadge = (() => {
    if (checkingSupport) {
      return html`<span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700">対応確認中…</span>`;
    }
    if (!supportInfo) return null;
    if (supportInfo.level === 'webcodecs') {
      return html`<span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-600/60">WebCodecs 高速対応</span>`;
    }
    if (supportInfo.level === 'mediarecorder') {
      return html`<span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950/90 text-amber-300 border border-amber-600/60">互換録画モード対応</span>`;
    }
    return html`<span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950/90 text-rose-300 border border-rose-600/60">この端末では非対応</span>`;
  })();

  return html`
    <div
      className="fixed inset-0 z-[100140] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick=${(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose?.();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92dvh] bg-zinc-950 border border-zinc-700/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-zinc-100">
        <!-- ヘッダー -->
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/90 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center text-white shrink-0">
              <${Icons.Sliders} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white">プロ書き出し</h2>
                ${statusBadge}
              </div>
              <p className="text-[10px] text-zinc-400 truncate">コンテナ形式・映像コーデック・音声フォーマット・ビットレートを詳細指定</p>
            </div>
          </div>
          <button
            type="button"
            onClick=${onClose}
            disabled=${isExporting}
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 disabled:opacity-40"
            title="閉じる"
          >
            <${Icons.X} className="w-4 h-4" />
          </button>
        </div>

        <!-- 本体 -->
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <!-- プリセット -->
          <section className="space-y-2">
            <div className="text-[11px] font-bold text-zinc-300 flex items-center gap-1.5">
              <${Icons.Sparkles} className="w-3.5 h-3.5 text-amber-400" />
              <span>クイックプリセット</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              ${PRO_EXPORT_PRESETS.map(
                (p) => html`
                  <button
                    key=${p.id}
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => applyPreset(p)}
                    className="text-left px-2.5 py-2 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:bg-zinc-800/90 hover:border-rose-500/50 transition disabled:opacity-40"
                  >
                    <div className="text-[11px] font-bold text-zinc-100">${p.label}</div>
                    <div className="text-[9px] text-zinc-400 leading-snug mt-0.5">${p.desc}</div>
                  </button>
                `
              )}
            </div>
          </section>

          <!-- コンテナ形式 & エンコード方式 -->
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
            <div className="text-[11px] font-bold text-zinc-200 flex items-center gap-1.5">
              <${Icons.Film} className="w-3.5 h-3.5 text-rose-400" />
              <span>コンテナ形式・エンコード方式</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              ${PRO_CONTAINERS.map((c) => {
                const active = proOpts.container === c.id;
                return html`
                  <button
                    key=${c.id}
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => updatePro({ proContainer: c.id })}
                    className=${`px-2.5 py-2 rounded-xl border text-left transition disabled:opacity-40 ${
                      active
                        ? 'border-rose-500 bg-rose-950/50 text-white'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono">${c.label}</div>
                    <div className="text-[9px] text-zinc-400 mt-0.5 leading-snug">${c.desc}</div>
                  </button>
                `;
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled=${isExporting}
                onClick=${() => setExportConfig((prev) => ({ ...prev, exportEngine: 'auto' }))}
                className=${`px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition disabled:opacity-40 ${
                  (exportConfig?.exportEngine || 'auto') === 'auto'
                    ? 'border-cyan-500 bg-cyan-950/40 text-cyan-100 font-bold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800'
                }`}
              >
                <div>WebCodecs 高速（推奨）</div>
                <div className="text-[9px] font-normal text-zinc-400">フレーム落ちなし・オフライン処理</div>
              </button>
              <button
                type="button"
                disabled=${isExporting}
                onClick=${() => setExportConfig((prev) => ({ ...prev, exportEngine: 'realtime' }))}
                className=${`px-2.5 py-1.5 rounded-lg border text-left text-[11px] transition disabled:opacity-40 ${
                  exportConfig?.exportEngine === 'realtime'
                    ? 'border-cyan-500 bg-cyan-950/40 text-cyan-100 font-bold'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800'
                }`}
              >
                <div>MediaRecorder（互換）</div>
                <div className="text-[9px] font-normal text-zinc-400">ブラウザ録画方式・実時間処理</div>
              </button>
            </div>
          </section>

          <!-- 映像フォーマット -->
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
            <div className="text-[11px] font-bold text-zinc-200 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <${Icons.Camera} className="w-3.5 h-3.5 text-cyan-400" />
                <span>映像フォーマット</span>
              </span>
              <span className="text-[10px] font-mono text-zinc-400">${`${plan.outWidth}×${plan.outHeight} / ${plan.targetFps}fps`}</span>
            </div>

            <!-- 映像コーデック -->
            <div className="space-y-1">
              <div className="text-[10px] text-zinc-400">映像コーデック</div>
              <div className="flex flex-wrap gap-1.5">
                ${PRO_VIDEO_CODECS.map((vc) => {
                  const allowed = activeContainerMeta.videoCodecs.includes(vc.id);
                  const active = proOpts.videoCodec === vc.id;
                  return html`
                    <button
                      key=${vc.id}
                      type="button"
                      disabled=${isExporting || !allowed}
                      onClick=${() => updatePro({ proVideoCodec: vc.id })}
                      className=${`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                        !allowed
                          ? 'border-zinc-800/60 bg-zinc-950/40 text-zinc-600 cursor-not-allowed'
                          : active
                          ? 'border-cyan-500 bg-cyan-950/50 text-cyan-100'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                      }`}
                      title=${allowed ? vc.desc : `${activeContainerMeta.label}では選択できません`}
                    >
                      ${vc.label}
                    </button>
                  `;
                })}
              </div>
            </div>

            <!-- H.264 プロファイル -->
            ${proOpts.videoCodec === 'avc' && html`
              <div className="space-y-1">
                <div className="text-[10px] text-zinc-400">H.264 プロファイル</div>
                <div className="grid grid-cols-4 gap-1.5">
                  ${PRO_H264_PROFILES.map((pf) => {
                    const active = proOpts.h264Profile === pf.id;
                    return html`
                      <button
                        key=${pf.id}
                        type="button"
                        disabled=${isExporting}
                        onClick=${() => updatePro({ proH264Profile: pf.id })}
                        className=${`px-2 py-1 rounded-lg border text-[10px] font-semibold transition disabled:opacity-40 ${
                          active
                            ? 'border-cyan-500 bg-cyan-950/50 text-cyan-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:bg-zinc-800'
                        }`}
                      >
                        ${pf.label}
                      </button>
                    `;
                  })}
                </div>
              </div>
            `}

            <!-- 解像度 & FPS -->
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="text-[10px] text-zinc-400">解像度</div>
                <select
                  value=${exportConfig?.exportResolution || 'auto'}
                  disabled=${isExporting}
                  onChange=${(e) => setExportConfig((prev) => ({ ...prev, exportResolution: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-100"
                >
                  ${resolutionOptions().map(
                    (r) => html`<option key=${r.id} value=${r.id}>${`${r.label}（${r.sub}）`}</option>`
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <div className="text-[10px] text-zinc-400">フレームレート（FPS）</div>
                <div className="grid grid-cols-5 gap-1">
                  ${FPS_OPTIONS.map((f) => {
                    const active = Number(exportConfig?.fps) === f;
                    return html`
                      <button
                        key=${f}
                        type="button"
                        disabled=${isExporting}
                        onClick=${() => setExportConfig((prev) => ({ ...prev, fps: f }))}
                        className=${`py-1.5 rounded-lg border text-[11px] font-mono font-bold transition disabled:opacity-40 ${
                          active
                            ? 'border-cyan-500 bg-cyan-950/50 text-cyan-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        ${f}
                      </button>
                    `;
                  })}
                </div>
              </div>
            </div>

            <!-- ビットレート指定方式 -->
            <div className="space-y-2 pt-1 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] text-zinc-400">映像ビットレート制御</div>
                <div className="flex rounded-lg overflow-hidden border border-zinc-700 text-[10px]">
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setExportConfig((prev) => ({ ...prev, sizeLimitEnabled: false }))}
                    className=${`px-2.5 py-1 font-bold ${
                      !exportConfig?.sizeLimitEnabled ? 'bg-rose-600 text-white' : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    固定Mbps
                  </button>
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setExportConfig((prev) => ({ ...prev, sizeLimitEnabled: true }))}
                    className=${`px-2.5 py-1 font-bold ${
                      exportConfig?.sizeLimitEnabled ? 'bg-rose-600 text-white' : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    目標MB
                  </button>
                </div>
              </div>

              ${exportConfig?.sizeLimitEnabled
                ? html`
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min="2"
                        max="500"
                        step="1"
                        disabled=${isExporting}
                        value=${Math.max(2, Math.min(500, Number(exportConfig?.targetSizeMb) || 50))}
                        onChange=${(e) =>
                          setExportConfig((prev) => ({ ...prev, targetSizeMb: Number(e.target.value) || 50 }))
                        }
                        className="flex-1 accent-rose-500"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="1"
                          max="4096"
                          disabled=${isExporting}
                          value=${Number(exportConfig?.targetSizeMb) || 50}
                          onChange=${(e) =>
                            setExportConfig((prev) => ({
                              ...prev,
                              targetSizeMb: Math.max(1, Math.min(4096, Number(e.target.value) || 50)),
                            }))
                          }
                          className="w-16 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono text-right"
                        />
                        <span className="text-[11px] text-zinc-400 font-mono">MB</span>
                      </div>
                    </div>
                  `
                : html`
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min="0.5"
                        max="30"
                        step="0.5"
                        disabled=${isExporting}
                        value=${Math.max(0.5, Math.min(30, bitrateMbps))}
                        onChange=${(e) =>
                          setExportConfig((prev) => ({
                            ...prev,
                            bitrate: Math.round((Number(e.target.value) || 6) * 1_000_000),
                          }))
                        }
                        className="flex-1 accent-rose-500"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="0.2"
                          max="30"
                          step="0.5"
                          disabled=${isExporting}
                          value=${bitrateMbps}
                          onChange=${(e) =>
                            setExportConfig((prev) => ({
                              ...prev,
                              bitrate: Math.round(
                                Math.max(0.2, Math.min(30, Number(e.target.value) || 6)) * 1_000_000
                              ),
                            }))
                          }
                          className="w-16 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono text-right"
                        />
                        <span className="text-[11px] text-zinc-400 font-mono">Mbps</span>
                      </div>
                    </div>
                  `}

              <!-- レート制御・キーフレーム・ハードウェア加速 -->
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">レート制御</div>
                  <select
                    value=${proOpts.bitrateMode}
                    disabled=${isExporting}
                    onChange=${(e) => updatePro({ proBitrateMode: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px]"
                  >
                    <option value="variable">VBR（画質優先）</option>
                    <option value="constant">CBR（安定・配信向け）</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">キーフレーム間隔</div>
                  <select
                    value=${proOpts.keyFrameIntervalSec}
                    disabled=${isExporting}
                    onChange=${(e) => updatePro({ proKeyFrameIntervalSec: Number(e.target.value) || 2 })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px]"
                  >
                    ${KEYFRAME_OPTIONS.map(
                      (k) => html`<option key=${k.value} value=${k.value}>${k.label}</option>`
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">エンコーダ処理</div>
                  <select
                    value=${proOpts.hardwareAcceleration}
                    disabled=${isExporting}
                    onChange=${(e) => updatePro({ proHardwareAcceleration: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px]"
                  >
                    <option value="no-preference">自動（推奨）</option>
                    <option value="prefer-hardware">ハードウェア優先</option>
                    <option value="prefer-software">ソフトウェア優先</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          <!-- 音声フォーマット -->
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
            <div className="text-[11px] font-bold text-zinc-200 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <${Icons.Volume2} className="w-3.5 h-3.5 text-emerald-400" />
                <span>音声フォーマット</span>
              </span>
              <span className="text-[10px] font-mono text-zinc-400">
                ${proOpts.audioCodec === 'none'
                  ? '無音'
                  : `${proOpts.audioCodec.toUpperCase()} / ${Math.round(plan.audioBitrate / 1000)}kbps / ${
                      proOpts.audioSampleRate / 1000
                    }kHz`}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              ${PRO_AUDIO_CODECS.map((ac) => {
                const allowed = activeContainerMeta.audioCodecs.includes(ac.id);
                const active = proOpts.audioCodec === ac.id;
                return html`
                  <button
                    key=${ac.id}
                    type="button"
                    disabled=${isExporting || !allowed}
                    onClick=${() => updatePro({ proAudioCodec: ac.id })}
                    className=${`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                      !allowed
                        ? 'border-zinc-800/60 bg-zinc-950/40 text-zinc-600 cursor-not-allowed'
                        : active
                        ? 'border-emerald-500 bg-emerald-950/50 text-emerald-100'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                    }`}
                    title=${allowed ? ac.desc : `${activeContainerMeta.label}では選択できません`}
                  >
                    ${ac.label}
                  </button>
                `;
              })}
            </div>

            ${proOpts.audioCodec !== 'none' && html`
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">音声ビットレート</div>
                  <select
                    value=${proOpts.audioBitrate}
                    disabled=${isExporting}
                    onChange=${(e) => updatePro({ proAudioBitrate: Number(e.target.value) || 128_000 })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-mono"
                  >
                    ${AUDIO_BITRATE_OPTIONS.map(
                      (br) => html`<option key=${br} value=${br}>${`${Math.round(br / 1000)} kbps`}</option>`
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">サンプルレート</div>
                  <select
                    value=${proOpts.audioSampleRate}
                    disabled=${isExporting || proOpts.audioCodec === 'opus'}
                    onChange=${(e) => updatePro({ proAudioSampleRate: Number(e.target.value) || 48000 })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] disabled:opacity-50"
                  >
                    ${AUDIO_RATE_OPTIONS.map(
                      (r) => html`<option key=${r.value} value=${r.value}>${r.label}</option>`
                    )}
                  </select>
                  ${proOpts.audioCodec === 'opus' && html`
                    <div className="text-[9px] text-zinc-500">Opus は 48kHz 固定です</div>
                  `}
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-zinc-400">チャンネル</div>
                  <select
                    value=${proOpts.audioChannels}
                    disabled=${isExporting}
                    onChange=${(e) => updatePro({ proAudioChannels: Number(e.target.value) || 2 })}
                    className="w-full px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px]"
                  >
                    <option value=${2}>ステレオ（2ch）</option>
                    <option value=${1}>モノラル（1ch）</option>
                  </select>
                </div>
              </div>
            `}
          </section>

          <!-- 書き出し範囲 -->
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-zinc-200">書き出し範囲</div>
              <div className="flex rounded-lg overflow-hidden border border-zinc-700 text-[10px]">
                <button
                  type="button"
                  disabled=${isExporting}
                  onClick=${() => setExportRange((prev) => ({ ...prev, enabled: false }))}
                  className=${`px-2.5 py-1 font-bold ${
                    !useRange ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'
                  }`}
                >
                  フル尺
                </button>
                <button
                  type="button"
                  disabled=${isExporting}
                  onClick=${() => setExportRange((prev) => ({ ...prev, enabled: true }))}
                  className=${`px-2.5 py-1 font-bold ${
                    useRange ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'
                  }`}
                >
                  範囲指定
                </button>
              </div>
            </div>

            ${useRange && html`
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                  <span>開始</span>
                  <input
                    type="number"
                    min="0"
                    max=${maxDuration}
                    step="0.1"
                    disabled=${isExporting}
                    value=${Number(effStart.toFixed(2))}
                    onChange=${(e) =>
                      setExportRange((prev) => ({
                        ...prev,
                        enabled: true,
                        start: Math.max(0, Math.min(maxDuration - 0.1, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-18 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono"
                  />
                  <span>秒</span>
                </label>
                <span className="text-zinc-500">〜</span>
                <label className="flex items-center gap-1 text-[11px] text-zinc-300">
                  <span>終了</span>
                  <input
                    type="number"
                    min="0.1"
                    max=${maxDuration}
                    step="0.1"
                    disabled=${isExporting}
                    value=${Number(effEnd.toFixed(2))}
                    onChange=${(e) =>
                      setExportRange((prev) => ({
                        ...prev,
                        enabled: true,
                        end: Math.max(effStart + 0.1, Math.min(maxDuration, Number(e.target.value) || maxDuration)),
                      }))
                    }
                    className="w-18 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono"
                  />
                  <span>秒</span>
                </label>
                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setQuickRangeFromCurrent(5)}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                  >
                    現在位置から5秒
                  </button>
                  <button
                    type="button"
                    disabled=${isExporting}
                    onClick=${() => setQuickRangeFromCurrent(15)}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200"
                  >
                    現在位置から15秒
                  </button>
                </div>
              </div>
            `}
          </section>

          <!-- ライブ見積り & 対応状況メッセージ -->
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-3 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-zinc-950/70 px-2 py-1.5 border border-zinc-800/80">
                <div className="text-[9px] text-zinc-500">推定ファイルサイズ</div>
                <div className="text-xs font-bold font-mono text-rose-300">${`約 ${plan.estimatedMb.toFixed(1)} MB`}</div>
              </div>
              <div className="rounded-lg bg-zinc-950/70 px-2 py-1.5 border border-zinc-800/80">
                <div className="text-[9px] text-zinc-500">映像ビットレート</div>
                <div className="text-xs font-bold font-mono text-cyan-300">${`${(plan.videoBitrate / 1_000_000).toFixed(2)} Mbps`}</div>
              </div>
              <div className="rounded-lg bg-zinc-950/70 px-2 py-1.5 border border-zinc-800/80">
                <div className="text-[9px] text-zinc-500">出力時間 / フレーム</div>
                <div className="text-xs font-bold font-mono text-zinc-200">${`${targetDur.toFixed(1)}秒 / ${totalFrames}f`}</div>
              </div>
              <div className="rounded-lg bg-zinc-950/70 px-2 py-1.5 border border-zinc-800/80">
                <div className="text-[9px] text-zinc-500">出力形式</div>
                <div className="text-xs font-bold font-mono text-amber-300">
                  ${`${proOpts.container.toUpperCase()} (${proOpts.videoCodec.toUpperCase()})`}
                </div>
              </div>
            </div>

            ${supportInfo?.message && html`
              <div
                className=${`text-[10px] rounded-lg px-2.5 py-1.5 border ${
                  supportInfo.level === 'webcodecs'
                    ? 'bg-emerald-950/40 border-emerald-800/50 text-emerald-200'
                    : supportInfo.level === 'mediarecorder'
                    ? 'bg-amber-950/40 border-amber-800/50 text-amber-200'
                    : 'bg-rose-950/40 border-rose-800/50 text-rose-200'
                }`}
              >
                ${supportInfo.message}
              </div>
            `}
          </section>

          <!-- 書き出し進捗 / 完了バー -->
          ${isExporting && html`
            <div className="rounded-xl border border-rose-700/50 bg-rose-950/30 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-rose-200">${exportState.label || '書き出し中...'}</span>
                <span className="font-mono text-rose-300">
                  ${`${(Number(exportState.progress || 0) * 100).toFixed(1)}%${
                    typeof exportState.etaSec === 'number' ? ` / 残り約${formatClock(exportState.etaSec)}` : ''
                  }`}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-150"
                  style=${{ width: `${Math.max(2, Math.min(100, (exportState.progress || 0) * 100))}%` }}
                />
              </div>
            </div>
          `}

          ${hasCompletedVideo && html`
            <div className="rounded-xl border border-emerald-600/60 bg-emerald-950/35 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-emerald-200">プロ書き出しが完了しました</div>
                <div className="text-[10px] text-emerald-300/80 truncate">${`${exportState.file.name} (${exportState.meta})`}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <a
                  href=${exportState.url}
                  download=${exportState.file.name}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                >
                  <${Icons.Download} className="w-3.5 h-3.5" />
                  <span>保存</span>
                </a>
                ${onShareExport && html`
                  <button
                    type="button"
                    onClick=${onShareExport}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-1"
                  >
                    <${Icons.Share2} className="w-3.5 h-3.5" />
                    <span>共有</span>
                  </button>
                `}
              </div>
            </div>
          `}
        </div>

        <!-- フッター -->
        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick=${onClose}
            disabled=${isExporting}
            className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 disabled:opacity-40"
          >
            閉じる
          </button>

          ${isExporting
            ? html`
                <button
                  type="button"
                  onClick=${onCancelExport}
                  className="px-4 py-2 rounded-lg bg-zinc-700 hover:bg-rose-700 text-xs font-bold text-white"
                >
                  書き出しを中止
                </button>
              `
            : html`
                <button
                  type="button"
                  disabled=${!audioData || supportInfo?.level === 'unsupported'}
                  onClick=${handleStartExport}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5 shadow-lg"
                >
                  <${Icons.Download} className="w-4 h-4" />
                  <span>この設定で書き出す</span>
                </button>
              `}
        </div>
      </div>
    </div>
  `;
}
