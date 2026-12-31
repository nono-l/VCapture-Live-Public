/**
 * effectSetMakerModal.js — エフェクト制作（v8.1.9）。
 *
 * 組み込みプリセットの閲覧・複製と、プロジェクト定義エフェクトセットの
 * 手動作成・編集・削除を行う全画面モーダル。編集はモーダル内ドラフトに
 * 留め、「登録する／保存する」で初めて親へ渡す（プレビュー用の仮セットは
 * プロジェクト状態へ漏らさない）。入力欄は effectSets.js のレジストリ
 * 定義から生成し、検証・ガイドと同じパラメータ定義を使う。
 */
import React, { useEffect, useMemo, useRef, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete, DeleteModeSwitch } from './deleteGuard.js?ver=8.4.2';
import {
  BUILTIN_EFFECT_SETS,
  EFFECT_GROUPS,
  EFFECT_SET_MAX_EFFECTS,
  EFFECT_TYPE_REGISTRY,
  cloneEffectList,
  countEffectSetReferences,
  createDefaultEffect,
  deleteEffectSet,
  duplicateBuiltinEffectSet,
  moveEffectInList,
  normalizeEffectSetName,
  normalizeEffectSets,
  uniqueEffectSetName,
  updateEffectInList,
  upsertEffectSet,
} from './effectSets.js?ver=8.4.2';
import { renderStageFrame } from './renderer.js?ver=8.4.2';

const html = htm.bind(React.createElement);
const PREVIEW_SET_NAME = '__effect_maker_preview__';

function hexFromColor(value) {
  const raw = String(value || '').trim();
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(raw);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) return `#${h.split('').map((c) => c + c).join('')}`.toLowerCase();
    return `#${h.slice(0, 6)}`.toLowerCase();
  }
  const fn = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/.exec(raw);
  if (fn) {
    return `#${[fn[1], fn[2], fn[3]]
      .map((v) => Math.max(0, Math.min(255, Math.round(Number(v)))).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return '#000000';
}

function makeSampleCutoutCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  // 皿
  ctx.fillStyle = '#e7e5e4';
  ctx.beginPath();
  ctx.ellipse(180, 252, 142, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d6d3d1';
  ctx.beginPath();
  ctx.ellipse(180, 246, 112, 25, 0, 0, Math.PI * 2);
  ctx.fill();
  // 耳
  ctx.fillStyle = '#f9a8d4';
  for (const [x, flip] of [[112, 1], [248, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, 92);
    ctx.lineTo(x + 22 * flip, 34);
    ctx.lineTo(x + 58 * flip, 88);
    ctx.closePath();
    ctx.fill();
  }
  // ゼリー猫の体
  const grad = ctx.createLinearGradient(70, 60, 290, 260);
  grad.addColorStop(0, '#fbcfe8');
  grad.addColorStop(0.55, '#f472b6');
  grad.addColorStop(1, '#db2777');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(180, 166, 112, 96, 0, 0, Math.PI * 2);
  ctx.fill();
  // ハイライトと顔
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(132, 112, 34, 18, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#500724';
  for (const x of [142, 218]) {
    ctx.beginPath();
    ctx.arc(x, 164, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#500724';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(168, 184, 12, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(192, 184, 12, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  return canvas;
}

export function EffectSetMakerModal({
  isOpen,
  onClose,
  effectSets = {},
  clips = [],
  onCommit,
}) {
  const [selected, setSelected] = useState(null); // { source:'builtin'|'project'|'new', name }
  const [draftName, setDraftName] = useState('');
  const [draftEffects, setDraftEffects] = useState([]);
  const [previousName, setPreviousName] = useState('');
  const [sampleText, setSampleText] = useState('Excel地獄');
  const [addType, setAddType] = useState('outline');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const canvasRef = useRef(null);
  const sampleCanvasRef = useRef(null);
  const wasOpenRef = useRef(false);

  const projectSets = useMemo(() => normalizeEffectSets(effectSets), [effectSets]);
  const projectNames = Object.keys(projectSets);
  const builtinNames = Object.keys(BUILTIN_EFFECT_SETS);
  const readOnly = selected?.source === 'builtin';
  const cleanDraftName = normalizeEffectSetName(draftName);
  const overridesBuiltin = Boolean(cleanDraftName && BUILTIN_EFFECT_SETS[cleanDraftName]);
  const collidesProject = Boolean(
    cleanDraftName && cleanDraftName !== previousName && Object.prototype.hasOwnProperty.call(projectSets, cleanDraftName)
  );
  const referenceCount = previousName ? countEffectSetReferences(clips, previousName) : 0;
  const hasDeformation = draftEffects.some((fx) => fx.type === 'jellyWobble' || fx.type === 'wave');
  const dirty = useMemo(() => {
    if (!selected) return false;
    if (selected.source === 'new') return true;
    const original = selected.source === 'builtin'
      ? cloneEffectList(BUILTIN_EFFECT_SETS[selected.name])
      : cloneEffectList(projectSets[selected.name]);
    return cleanDraftName !== selected.name || JSON.stringify(cloneEffectList(draftEffects)) !== JSON.stringify(original);
  }, [selected, cleanDraftName, draftEffects, projectSets]);

  const loadDraft = (source, name, effects, prevName = '') => {
    setSelected({ source, name });
    setDraftName(name);
    setDraftEffects(cloneEffectList(effects));
    setPreviousName(prevName);
    setError('');
  };

  // 開いた瞬間に選択が無ければ、プロジェクト定義→組み込みの順で1件開く。
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      if (!selected) {
        const firstProject = Object.keys(normalizeEffectSets(effectSets))[0];
        if (firstProject) loadDraft('project', firstProject, normalizeEffectSets(effectSets)[firstProject], firstProject);
        else loadDraft('builtin', builtinNames[0], BUILTIN_EFFECT_SETS[builtinNames[0]]);
      }
      setNotice('');
      setError('');
    }
    wasOpenRef.current = Boolean(isOpen);
    // selected / effectSets は開いた瞬間の値だけ使う
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // ライブプレビュー: 本描画 renderStageFrame に仮セットだけを渡す。
  useEffect(() => {
    if (!isOpen) return undefined;
    let raf = 0;
    let stopped = false;
    const startedAt = performance.now();
    const draw = (now) => {
      const canvas = canvasRef.current;
      if (!canvas || stopped) return;
      if (!sampleCanvasRef.current) sampleCanvasRef.current = makeSampleCutoutCanvas();
      const elapsed = Math.max(0, (now - startedAt) / 1000);
      const previewSets = { [PREVIEW_SET_NAME]: cloneEffectList(draftEffects) };
      const sampleAsset = {
        id: '__effect_maker_sample__',
        name: 'sample',
        canvas: sampleCanvasRef.current,
        logicalWidth: 360,
        logicalHeight: 300,
      };
      try {
        renderStageFrame({
          ctx: canvas.getContext('2d'),
          width: canvas.width,
          height: canvas.height,
          stageWidth: 720,
          stageHeight: 520,
          currentTime: elapsed,
          clips: [
            {
              id: '__effect_maker_text__', assetId: '__none__', lane: 3, zIndex: 20,
              startTime: 0, endTime: 9999, x: 0, y: -132, scale: 1, rotation: -2, opacity: 1,
              transitionIn: 'cut', effectSet: PREVIEW_SET_NAME,
              textStyle: {
                text: sampleText || 'Excel地獄', color: '#fff7d6', accentColor: '#f43f5e',
                outlineColor: '#09090b', style: 'flat', font: 'sans', fontSize: 96,
              },
            },
            {
              id: '__effect_maker_image__', assetId: sampleAsset.id, lane: 2, zIndex: 10,
              startTime: 0, endTime: 9999, x: 0, y: 126, scale: 0.72, rotation: 0, opacity: 1,
              transitionIn: 'cut', fitMode: 'native', effectSet: PREVIEW_SET_NAME,
            },
          ],
          deckMap: { [sampleAsset.id]: sampleAsset },
          mutedLanes: [false, false, false, false],
          soloLanes: [false, false, false, false],
          soloGroupIds: null,
          selectedClipId: null,
          snapGuides: null,
          showSafeZone: false,
          bgConfig: { c1: '#7f1d1d', c2: '#18181b' },
          audioLevel: 0,
          isExport: true,
          effectSets: previewSets,
        });
      } catch (err) {
        console.error('[VERMILION] エフェクト制作プレビュー描画に失敗:', err);
      }
      if (hasDeformation && !stopped) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [isOpen, draftEffects, sampleText, hasDeformation]);

  if (!isOpen) return null;

  const handleNew = () => {
    const name = uniqueEffectSetName('新しいエフェクト', projectSets);
    loadDraft('new', name, [createDefaultEffect('outline')].filter(Boolean));
    setNotice('新しいセットを作成中です。「登録する」でプロジェクトに保存されます');
  };

  const handleDuplicateBuiltin = (name) => {
    const result = duplicateBuiltinEffectSet(projectSets, name);
    if (!result.name) return;
    onCommit?.(result.projectSets, clips, { action: 'duplicate', name: result.name });
    loadDraft('project', result.name, result.projectSets[result.name], result.name);
    setNotice(`組み込み「${name}」を「${result.name}」として複製しました`);
  };

  const handleSave = () => {
    if (readOnly) return;
    if (!cleanDraftName) {
      setError('セット名を入力してください');
      return;
    }
    if (collidesProject) {
      setError(`同名のプロジェクト定義「${cleanDraftName}」が既にあります。別の名前を付けてください`);
      return;
    }
    const result = upsertEffectSet(projectSets, clips, {
      name: cleanDraftName,
      effects: draftEffects,
      previousName,
    });
    onCommit?.(result.projectSets, result.clips, {
      action: previousName ? 'save' : 'create',
      name: result.name,
      previousName,
      renamedReferences: result.renamedReferences,
    });
    loadDraft('project', result.name, result.projectSets[result.name], result.name);
    setNotice(
      result.renamedReferences > 0
        ? `「${result.name}」を保存し、参照クリップ${result.renamedReferences}件の名前も追従させました`
        : `「${result.name}」をプロジェクトに登録しました。クリップのエフェクトセット欄から選べます`
    );
  };

  const handleDelete = () => {
    if (!previousName || selected?.source !== 'project') return;
    const refs = countEffectSetReferences(clips, previousName);
    const message = refs > 0
      ? `「${previousName}」を削除しますか？\nこのセットを参照するクリップが${refs}件あります。削除後は警告が出て、セットなしで描画されます。`
      : `「${previousName}」を削除しますか？`;
    if (!window.confirm(message)) return;
    const result = deleteEffectSet(projectSets, clips, previousName);
    onCommit?.(result.projectSets, result.clips, { action: 'delete', name: previousName, references: refs });
    const remaining = Object.keys(result.projectSets);
    if (remaining.length > 0) loadDraft('project', remaining[0], result.projectSets[remaining[0]], remaining[0]);
    else loadDraft('builtin', builtinNames[0], BUILTIN_EFFECT_SETS[builtinNames[0]]);
    setNotice(`「${previousName}」を削除しました`);
  };

  const updateEffect = (index, patch) => {
    if (readOnly) return;
    setDraftEffects((prev) => updateEffectInList(prev, index, patch));
  };

  const renderParam = (fx, index, field) => {
    const value = fx[field.key];
    const key = `${index}-${field.key}`;
    if (field.kind === 'number') {
      const num = Number(value ?? field.default);
      return html`
        <label key=${key} className="block min-w-0">
          <span className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
            <span>${field.label}${field.unit ? ` (${field.unit})` : ''}</span>
            <input
              type="number" min=${field.min} max=${field.max} step=${field.step} value=${num}
              disabled=${readOnly}
              onInput=${(e) => updateEffect(index, { [field.key]: Number(e.target.value) })}
              className="w-20 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-100 disabled:opacity-50"
            />
          </span>
          <input
            type="range" min=${field.min} max=${field.max} step=${field.step} value=${num}
            disabled=${readOnly}
            onInput=${(e) => updateEffect(index, { [field.key]: Number(e.target.value) })}
            className="w-full accent-rose-400 disabled:opacity-50"
          />
        </label>
      `;
    }
    if (field.kind === 'color') {
      return html`
        <label key=${key} className="block min-w-0">
          <span className="block text-[10px] text-zinc-400 mb-1">${field.label}</span>
          <span className="flex items-center gap-1.5">
            <input
              type="color" value=${hexFromColor(value || field.default || '#000000')}
              disabled=${readOnly}
              onInput=${(e) => updateEffect(index, { [field.key]: e.target.value })}
              className="w-10 h-8 shrink-0 rounded bg-zinc-900 border border-zinc-700 disabled:opacity-50"
            />
            <input
              type="text" value=${value || ''} placeholder=${field.optional ? '空欄で自動' : field.default}
              disabled=${readOnly}
              onInput=${(e) => updateEffect(index, { [field.key]: e.target.value })}
              className="min-w-0 flex-1 px-1.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-mono text-zinc-100 disabled:opacity-50"
            />
          </span>
        </label>
      `;
    }
    if (field.kind === 'boolean') {
      return html`
        <label key=${key} className="flex items-center gap-2 text-[11px] text-zinc-300 py-1">
          <input
            type="checkbox" checked=${Boolean(value)} disabled=${readOnly}
            onChange=${(e) => updateEffect(index, { [field.key]: e.target.checked })}
            className="w-4 h-4 accent-rose-500 disabled:opacity-50"
          />
          <span>${field.label}</span>
        </label>
      `;
    }
    if (field.kind === 'select') {
      return html`
        <label key=${key} className="block min-w-0">
          <span className="block text-[10px] text-zinc-400 mb-1">${field.label}</span>
          <select
            value=${value ?? field.default} disabled=${readOnly}
            onChange=${(e) => updateEffect(index, { [field.key]: e.target.value })}
            className="w-full px-1.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] disabled:opacity-50"
          >
            ${(field.options || []).map((o) => html`<option key=${o.value} value=${o.value}>${o.label}</option>`)}
          </select>
        </label>
      `;
    }
    return null;
  };

  const listButton = (source, name, effects) => {
    const active = selected?.source === source && selected?.name === name;
    const refs = countEffectSetReferences(clips, name);
    const overridden = source === 'builtin' && Object.prototype.hasOwnProperty.call(projectSets, name);
    return html`
      <div key=${`${source}-${name}`} className=${`border-b border-zinc-800/70 ${active ? 'bg-zinc-800/80' : ''}`}>
        <button
          type="button"
          onClick=${() => loadDraft(source, name, effects, source === 'project' ? name : '')}
          className="w-full px-2.5 py-2 text-left hover:bg-zinc-900"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="flex-1 min-w-0 truncate text-[12px] font-bold">${name}</span>
            <span className=${`shrink-0 px-1.5 py-0.5 rounded border text-[9px] font-bold ${source === 'project' ? 'bg-rose-500/15 border-rose-500/50 text-rose-200' : 'bg-zinc-800 border-zinc-700 text-zinc-400'}`}>
              ${source === 'project' ? 'プロジェクト' : '組み込み'}
            </span>
          </span>
          <span className="block mt-0.5 text-[10px] text-zinc-500">
            ${`${cloneEffectList(effects).length}エフェクト${refs > 0 ? ` ・ 参照${refs}件` : ''}${overridden ? ' ・ プロジェクト定義で上書き中' : ''}`}
          </span>
        </button>
        ${source === 'builtin' && html`
          <div className="px-2.5 pb-2">
            <button
              type="button"
              onClick=${() => handleDuplicateBuiltin(name)}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[10px] font-bold flex items-center gap-1"
            >
              <${Icons.Copy} className="w-3 h-3" />
              <span>複製して編集</span>
            </button>
          </div>
        `}
      </div>
    `;
  };

  return html`
    <div className="fixed inset-0 z-[95] bg-zinc-950/[0.98] flex flex-col text-zinc-100">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 flex-wrap">
        <span className="text-sm font-bold flex items-center gap-1.5">
          <${Icons.Wand2} className="w-4 h-4 text-rose-300" />
          <span>エフェクト制作</span>
        </span>
        <span className="text-[11px] text-zinc-400">名前付きエフェクトセットを手で作って登録できます</span>
        <span className="flex-1"></span>
        <${DeleteModeSwitch} />
        <button
          type="button" onClick=${handleNew}
          className="px-2 py-1 rounded bg-rose-700 hover:bg-rose-600 border border-rose-400/70 text-[11px] font-bold text-white flex items-center gap-1"
        >
          <${Icons.Plus} className="w-3.5 h-3.5" />
          <span>新規作成</span>
        </button>
        <button
          type="button" onClick=${onClose}
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px] font-bold"
        >閉じる</button>
      </div>

      ${notice && html`<div className="px-3 py-1.5 text-[11px] bg-emerald-950/70 text-emerald-200 border-b border-emerald-900">${notice}</div>`}
      ${error && html`<div className="px-3 py-1.5 text-[11px] bg-rose-950/80 text-rose-200 border-b border-rose-900">${error}</div>`}

      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        <div className="md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-zinc-800 overflow-y-auto max-h-52 md:max-h-none">
          <div className="px-2.5 py-1.5 text-[10px] font-bold text-zinc-500">プロジェクト定義</div>
          ${projectNames.length === 0 && html`<div className="px-2.5 pb-2 text-[11px] text-zinc-500 leading-relaxed">まだありません。「新規作成」か、組み込みの「複製して編集」から作れます。</div>`}
          ${projectNames.map((name) => listButton('project', name, projectSets[name]))}
          <div className="px-2.5 py-1.5 text-[10px] font-bold text-zinc-500">組み込みプリセット（読み取り専用）</div>
          ${builtinNames.map((name) => listButton('builtin', name, BUILTIN_EFFECT_SETS[name]))}
        </div>

        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-3 space-y-3">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden">
            <canvas ref=${canvasRef} width=${720} height=${520} className="block w-full h-auto"></canvas>
            <div className="flex items-center gap-2 px-2.5 py-2 border-t border-zinc-800 flex-wrap">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <span>サンプル文字</span>
                <input
                  value=${sampleText}
                  onInput=${(e) => setSampleText(e.target.value)}
                  className="w-36 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[12px] text-zinc-100"
                />
              </label>
              <span className="text-[10px] text-zinc-500">文字と切り抜き画像の両方に、編集中の列をそのまま適用しています</span>
            </div>
          </div>

          <div className="flex items-end gap-2 flex-wrap">
            <label className="flex-1 min-w-52">
              <span className="block text-[10px] font-bold text-zinc-400 mb-1">セット名</span>
              <input
                value=${draftName}
                disabled=${readOnly}
                onInput=${(e) => { setDraftName(e.target.value); setError(''); }}
                placeholder="例: 蛍光ポスター"
                className="w-full px-2 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-[13px] font-bold disabled:opacity-60"
              />
            </label>
            ${readOnly
              ? html`
                  <button
                    type="button" onClick=${() => handleDuplicateBuiltin(selected.name)}
                    className="px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 border border-rose-400/70 text-[11px] font-bold text-white flex items-center gap-1"
                  >
                    <${Icons.Copy} className="w-3.5 h-3.5" />
                    <span>複製して編集</span>
                  </button>
                `
              : html`
                  <button
                    type="button" onClick=${handleSave}
                    className="px-3 py-1.5 rounded bg-rose-700 hover:bg-rose-600 border border-rose-400/70 text-[11px] font-bold text-white"
                  >${previousName ? '保存する' : '登録する'}</button>
                `}
            ${selected?.source === 'project' && html`
              <button
                type="button" data-del-guard="1" onClick=${guardDelete(handleDelete)}
                className="px-2.5 py-1.5 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-600/70 text-[11px] font-bold text-rose-200"
              >削除</button>
            `}
          </div>

          ${readOnly && html`<div className="text-[11px] text-zinc-400 leading-relaxed">組み込みプリセットは読み取り専用です。変えたい場合は「複製して編集」でプロジェクト定義として登録してください。</div>`}
          ${!readOnly && overridesBuiltin && html`<div className="text-[11px] text-amber-300 leading-relaxed">同名の組み込みプリセットがあります。このプロジェクト定義が組み込みより優先されます。</div>`}
          ${!readOnly && collidesProject && html`<div className="text-[11px] text-rose-300 leading-relaxed">同名のプロジェクト定義が既にあります。別の名前を付けてください。</div>`}
          ${!readOnly && previousName && cleanDraftName !== previousName && referenceCount > 0 && html`<div className="text-[11px] text-sky-300 leading-relaxed">${`名前を変えると、参照クリップ${referenceCount}件の指定も新しい名前へ追従します。`}</div>`}
          ${dirty && !readOnly && html`<div className="text-[10px] text-amber-300">未保存の変更があります（プレビューには反映済み）</div>`}

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-zinc-300">エフェクト列（上から順に適用）</span>
              <span className="text-[10px] text-zinc-500">${`${draftEffects.length} / ${EFFECT_SET_MAX_EFFECTS}`}</span>
            </div>
            ${draftEffects.length === 0 && html`<div className="p-3 rounded border border-dashed border-zinc-700 text-[11px] text-zinc-500">エフェクトがありません。下の追加欄から積み上げてください。</div>`}
            ${draftEffects.map((fx, index) => {
              const def = EFFECT_TYPE_REGISTRY[fx.type];
              if (!def) return null;
              return html`
                <div key=${`${index}-${fx.type}`} className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="shrink-0 w-6 h-6 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-mono text-zinc-400">${index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-bold">${def.label} <span className="font-mono font-normal text-zinc-500">${fx.type}</span></span>
                      <span className="block truncate text-[10px] text-zinc-500">${def.description}</span>
                    </span>
                    <button type="button" disabled=${readOnly || index === 0} onClick=${() => setDraftEffects((prev) => moveEffectInList(prev, index, -1))} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] disabled:opacity-40" title="上へ">↑</button>
                    <button type="button" disabled=${readOnly || index === draftEffects.length - 1} onClick=${() => setDraftEffects((prev) => moveEffectInList(prev, index, 1))} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] disabled:opacity-40" title="下へ">↓</button>
                    <button
                      type="button" data-del-guard="1" disabled=${readOnly}
                      onClick=${guardDelete(() => setDraftEffects((prev) => prev.filter((_, i) => i !== index)))}
                      className="px-2 py-1 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-800 text-[11px] font-bold text-rose-200 disabled:opacity-40"
                    >外す</button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
                    ${def.fields.map((field) => renderParam(fx, index, field))}
                  </div>
                </div>
              `;
            })}
          </div>

          ${!readOnly && html`
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5 space-y-2">
              <div className="text-[11px] font-bold text-zinc-300">エフェクトを追加</div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value=${addType} onChange=${(e) => setAddType(e.target.value)}
                  className="flex-1 min-w-52 px-1.5 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-[11px]"
                >
                  ${EFFECT_GROUPS.map((group) => html`
                    <optgroup key=${group.id} label=${group.label}>
                      ${Object.entries(EFFECT_TYPE_REGISTRY)
                        .filter(([, def]) => def.group === group.id)
                        .map(([type, def]) => html`<option key=${type} value=${type}>${`${def.label} (${type})`}</option>`)}
                    </optgroup>
                  `)}
                </select>
                <button
                  type="button"
                  disabled=${draftEffects.length >= EFFECT_SET_MAX_EFFECTS}
                  onClick=${() => {
                    const fx = createDefaultEffect(addType);
                    if (fx) setDraftEffects((prev) => [...prev, fx].slice(0, EFFECT_SET_MAX_EFFECTS));
                  }}
                  className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px] font-bold disabled:opacity-40 flex items-center gap-1"
                >
                  <${Icons.Plus} className="w-3.5 h-3.5" />
                  <span>末尾に追加</span>
                </button>
              </div>
              <div className="text-[10px] text-zinc-500 leading-relaxed">
                ${EFFECT_TYPE_REGISTRY[addType]
                  ? `${EFFECT_TYPE_REGISTRY[addType].description}。適用できるクリップ: ${EFFECT_TYPE_REGISTRY[addType].kinds.map((k) => ({ text: 'テキスト', image: '画像', video: '動画' }[k])).join('・')}`
                  : ''}
              </div>
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}
