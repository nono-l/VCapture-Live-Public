/**
 * v6.18.0: 素材追加の専用画面
 * - 画像・ショート動画・SE音声をドラッグ＆ドロップ／ファイル選択でまとめて受け付ける
 * - 追加前に一覧で名前（元のファイル名とは別の名前）を付けられる
 * - 既存素材や一覧内で名前が重なると警告（差分パッチは同じ name の素材を上書きするため）
 * - 追加先のアセットグループ（既存／新規）を選べる
 */
import React, { useState, useEffect, useRef, useMemo, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';

const html = htm.bind(React.createElement);

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v'];
const AUDIO_EXT = ['wav', 'mp3', 'm4a', 'ogg', 'aac'];
const MIDI_EXT = ['mid', 'midi'];

export function detectAssetKind(file) {
  const type = String(file?.type || '').toLowerCase();
  const ext = String(file?.name || '').split('.').pop().toLowerCase();
  if (type.startsWith('image/') || IMAGE_EXT.includes(ext)) return 'image';
  if (type.startsWith('video/') || VIDEO_EXT.includes(ext)) return 'video';
  // v8.0.0: MIDI は audio/midi 等の MIME で来ることがあるため audio より先に判定する。
  if (type === 'audio/midi' || type === 'audio/mid' || type === 'audio/x-midi' || MIDI_EXT.includes(ext)) return 'midi';
  if (type.startsWith('audio/') || AUDIO_EXT.includes(ext)) return 'audio';
  return null;
}

export function baseNameOf(fileName) {
  return String(fileName || '').replace(/\.[^.]+$/, '').trim() || '素材';
}

const normName = (s) => String(s || '').trim().toLowerCase();

const KIND_LABEL = { image: '画像', video: '動画', audio: 'SE', midi: 'MIDI' };
const KIND_CLASS = {
  image: 'bg-sky-950 border-sky-600/70 text-sky-200',
  video: 'bg-fuchsia-950 border-fuchsia-600/70 text-fuchsia-200',
  audio: 'bg-emerald-950 border-emerald-600/70 text-emerald-200',
  midi: 'bg-indigo-950 border-indigo-600/70 text-indigo-200',
};

let stagedSeq = 0;

export function AssetAddModal({
  isOpen,
  onClose,
  deck = [],
  assetGroups = [],
  maxShortMediaSec = 3,
  onAddStagedAssets,
}) {
  const [items, setItems] = useState([]); // { key, file, kind, name, url }
  const [rejected, setRejected] = useState([]);
  const [groupMode, setGroupMode] = useState('none'); // 'none' | 'existing' | 'new'
  const [groupId, setGroupId] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(null); // { done, total, current }
  const [result, setResult] = useState(null);
  const fileInputRef = useRef(null);

  // 画面を閉じたらプレビュー用URLを解放して一覧を空にする
  useEffect(() => {
    if (isOpen) return undefined;
    setItems((prev) => {
      prev.forEach((it) => it.url && URL.revokeObjectURL(it.url));
      return [];
    });
    setRejected([]);
    setResult(null);
    setBusy(null);
    return undefined;
  }, [isOpen]);

  const addFiles = useCallback((fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const ok = [];
    const ng = [];
    files.forEach((file) => {
      const kind = detectAssetKind(file);
      if (!kind) {
        ng.push(file.name);
        return;
      }
      stagedSeq += 1;
      ok.push({
        key: `stg-${Date.now()}-${stagedSeq}`,
        file,
        kind,
        name: baseNameOf(file.name),
        url: kind === 'image' ? URL.createObjectURL(file) : '',
      });
    });
    if (ok.length) setItems((prev) => [...prev, ...ok]);
    setRejected(ng);
    setResult(null);
  }, []);

  const updateItem = (key, patch) => setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const removeItem = (key) =>
    setItems((prev) => {
      const hit = prev.find((it) => it.key === key);
      if (hit?.url) URL.revokeObjectURL(hit.url);
      return prev.filter((it) => it.key !== key);
    });

  // 名前の重なりチェック（既存素材・一覧内）
  const deckNames = useMemo(() => new Set(deck.map((d) => normName(d.name))), [deck]);
  const conflicts = useMemo(() => {
    const count = new Map();
    items.forEach((it) => count.set(normName(it.name), (count.get(normName(it.name)) || 0) + 1));
    const out = new Map();
    items.forEach((it) => {
      const n = normName(it.name);
      if (!n) out.set(it.key, '名前が空です');
      else if (deckNames.has(n)) out.set(it.key, '既存の素材と同じ名前です');
      else if (count.get(n) > 1) out.set(it.key, '一覧内で名前が重なっています');
    });
    return out;
  }, [items, deckNames]);

  // 重なっている名前に「_2」「_3」…を付けて解消する
  const autoNumberConflicts = () => {
    const used = new Set(deckNames);
    setItems((prev) =>
      prev.map((it) => {
        let base = String(it.name || '').trim() || baseNameOf(it.file.name);
        let name = base;
        let n = 2;
        while (used.has(normName(name))) {
          name = `${base}_${n}`;
          n += 1;
        }
        used.add(normName(name));
        return name === it.name ? it : { ...it, name };
      })
    );
  };

  const applyPrefix = () => {
    const p = String(prefix || '');
    if (!p) return;
    setItems((prev) => prev.map((it) => (String(it.name).startsWith(p) ? it : { ...it, name: `${p}${it.name}` })));
  };
  const resetNames = () => setItems((prev) => prev.map((it) => ({ ...it, name: baseNameOf(it.file.name) })));

  const canSubmit =
    items.length > 0 &&
    !busy &&
    !Array.from(conflicts.values()).some((v) => v === '名前が空です') &&
    (groupMode !== 'new' || String(newGroupName).trim()) &&
    (groupMode !== 'existing' || groupId);

  const handleSubmit = async () => {
    if (!canSubmit || !onAddStagedAssets) return;
    setBusy({ done: 0, total: items.length, current: '' });
    try {
      const res = await onAddStagedAssets(
        items.map((it) => ({ file: it.file, kind: it.kind, name: String(it.name).trim() })),
        {
          groupId: groupMode === 'existing' ? groupId : '',
          newGroupName: groupMode === 'new' ? String(newGroupName).trim() : '',
          onProgress: (done, total, current) => setBusy({ done, total, current }),
        }
      );
      setResult(res || null);
      if (res && res.added > 0) {
        setItems((prev) => {
          const failed = new Set((res.failedIndexes || []).map((i) => prev[i]?.key));
          prev.forEach((it) => !failed.has(it.key) && it.url && URL.revokeObjectURL(it.url));
          return prev.filter((it) => failed.has(it.key));
        });
      }
    } finally {
      setBusy(null);
    }
  };

  if (!isOpen) return null;

  const counts = items.reduce((m, it) => ({ ...m, [it.kind]: (m[it.kind] || 0) + 1 }), {});
  const conflictCount = conflicts.size;

  return html`
    <div className="fixed inset-0 z-[100120] bg-black/90 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-3xl max-h-full flex flex-col rounded-2xl border border-sky-700/60 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 bg-zinc-900/90">
          <div className="flex items-center gap-2">
            <${Icons.Plus} className="w-4 h-4 text-sky-300" />
            <span className="text-sm font-bold">素材を追加</span>
            <span className="text-[10px] text-zinc-400">画像・ショート動画・SE音声</span>
          </div>
          <button onClick=${onClose} disabled=${Boolean(busy)} className="p-1 rounded hover:bg-zinc-800 disabled:opacity-40" title="閉じる">
            <${Icons.X} className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <!-- Drop zone -->
          <div
            onDragOver=${(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave=${() => setDragOver(false)}
            onDrop=${(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(e.dataTransfer?.files);
            }}
            onClick=${() => fileInputRef.current?.click()}
            className=${`rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
              dragOver ? 'border-sky-400 bg-sky-950/40' : 'border-zinc-700 hover:border-sky-600 bg-zinc-900/50'
            }`}
          >
            <div className="text-[12px] font-bold text-sky-200">ここにファイルをドロップ、またはタップして選択</div>
            <div className="mt-1 text-[10px] text-zinc-400 leading-snug">
              ${`画像（${IMAGE_EXT.join(' / ')}）・動画（${VIDEO_EXT.join(' / ')}、先頭${maxShortMediaSec}秒まで）・SE音声（${AUDIO_EXT.join(' / ')}、先頭${maxShortMediaSec}秒まで）。`}
              <br />
              複数まとめて選べます。画像は長辺1280pxを超えると縮小されます。
            </div>
            <input
              ref=${fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*"
              className="hidden"
              onChange=${(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          ${rejected.length > 0 && html`
            <div className="px-2 py-1.5 rounded bg-amber-950/60 border border-amber-700/60 text-[10px] text-amber-200">
              対応していない形式のため外しました: ${rejected.join('、')}
            </div>
          `}

          ${items.length > 0 && html`
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="text-[11px] font-bold text-zinc-200">
                  ${`追加する素材 ${items.length}点`}
                  <span className="ml-1 text-[10px] font-normal text-zinc-400">
                    ${['image', 'video', 'audio', 'midi'].filter((k) => counts[k]).map((k) => `${KIND_LABEL[k]}${counts[k]}`).join(' / ')}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <input
                    value=${prefix}
                    onChange=${(e) => setPrefix(e.target.value)}
                    placeholder="接頭辞（例: キャラA_）"
                    className="w-32 px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px]"
                  />
                  <button onClick=${applyPrefix} disabled=${!prefix} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[10px] font-bold">全部に付ける</button>
                  <button onClick=${resetNames} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px]">元のファイル名に戻す</button>
                  ${conflictCount > 0 && html`
                    <button onClick=${autoNumberConflicts} className="px-2 py-1 rounded bg-amber-700 hover:bg-amber-600 text-[10px] font-bold text-white">重なりに連番を付ける</button>
                  `}
                </div>
              </div>

              ${conflictCount > 0 && html`
                <div className="px-2 py-1.5 rounded bg-amber-950/50 border border-amber-700/50 text-[10px] text-amber-200 leading-snug">
                  ${`名前が重なっている素材が ${conflictCount} 点あります。`}追加はできますが、差分パッチやAIでの指定は名前で照合するため、別の名前にしておくのがおすすめです。
                </div>
              `}

              <div className="rounded-lg border border-zinc-800 divide-y divide-zinc-800">
                ${items.map(
                  (it) => html`
                    <div key=${it.key} className="flex items-center gap-2 p-1.5">
                      <div className="w-11 h-11 shrink-0 rounded bg-zinc-900 border border-zinc-800 overflow-hidden flex items-center justify-center">
                        ${it.kind === 'image'
                          ? html`<img src=${it.url} className="max-w-full max-h-full object-contain" />`
                          : it.kind === 'video'
                            ? html`<${Icons.Film} className="w-5 h-5 text-fuchsia-300" />`
                            : html`<${Icons.Volume2} className="w-5 h-5 text-emerald-300" />`}
                      </div>
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1">
                          <span className=${`px-1 py-0.5 rounded border text-[9px] font-bold shrink-0 ${KIND_CLASS[it.kind]}`}>${KIND_LABEL[it.kind]}</span>
                          <input
                            value=${it.name}
                            onChange=${(e) => updateItem(it.key, { name: e.target.value })}
                            className=${`flex-1 min-w-0 px-1.5 py-1 rounded bg-zinc-900 border text-[11px] font-bold ${
                              conflicts.has(it.key) ? 'border-amber-500 text-amber-100' : 'border-zinc-700 text-zinc-100'
                            }`}
                            title="素材の名前（保存時のファイル名にもなります）"
                          />
                        </div>
                        <div className="text-[9px] text-zinc-500 truncate">
                          ${`元のファイル: ${it.file.name}（${(it.file.size / 1024).toFixed(0)}KB）`}
                          ${conflicts.has(it.key) && html`<span className="ml-1 text-amber-300">⚠ ${conflicts.get(it.key)}</span>`}
                        </div>
                      </div>
                      <button onClick=${() => removeItem(it.key)} disabled=${Boolean(busy)} className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-rose-300 disabled:opacity-40" title="一覧から外す">
                        <${Icons.Trash2} className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  `
                )}
              </div>

              <!-- Asset group -->
              <div className="p-2 rounded-lg bg-zinc-900/70 border border-zinc-800 space-y-1.5">
                <div className="text-[10px] font-bold text-zinc-300">追加先のアセットグループ</div>
                <div className="flex flex-wrap items-center gap-1">
                  ${[
                    ['none', 'なし'],
                    ['existing', '既存のグループ'],
                    ['new', '新しいグループ'],
                  ].map(
                    ([v, label]) => html`
                      <button
                        key=${v}
                        onClick=${() => setGroupMode(v)}
                        disabled=${v === 'existing' && assetGroups.length === 0}
                        className=${`px-2 py-1 rounded border text-[10px] font-bold disabled:opacity-35 ${
                          groupMode === v ? 'bg-sky-700 border-sky-400 text-white' : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        ${label}
                      </button>
                    `
                  )}
                  ${groupMode === 'existing' && html`
                    <select value=${groupId} onChange=${(e) => setGroupId(e.target.value)} className="px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-[10px]">
                      <option value="">選択してください</option>
                      ${assetGroups.map((g) => html`<option key=${g.id} value=${g.id}>${g.name}（${(g.assetIds || []).length}）</option>`)}
                    </select>
                  `}
                  ${groupMode === 'new' && html`
                    <input
                      value=${newGroupName}
                      onChange=${(e) => setNewGroupName(e.target.value)}
                      placeholder="グループ名（例: キャラA立ち絵）"
                      className="flex-1 min-w-[140px] px-1.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-[10px]"
                    />
                  `}
                </div>
              </div>
            </div>
          `}

          ${result && html`
            <div className=${`px-2 py-1.5 rounded border text-[10px] leading-snug ${
              result.errors?.length ? 'bg-rose-950/50 border-rose-700/60 text-rose-200' : 'bg-emerald-950/50 border-emerald-700/60 text-emerald-200'
            }`}>
              ${`${result.added}点を追加しました${result.trimmed ? `（${result.trimmed}点は先頭${maxShortMediaSec}秒に自動トリム）` : ''}。`}
              ${result.errors?.length ? html`<div className="mt-0.5">読み込めなかったもの（一覧に残しています）: ${result.errors.join(' / ')}</div>` : ''}
            </div>
          `}
        </div>

        <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-2">
          <div className="text-[10px] text-zinc-400 min-w-0 truncate">
            ${busy ? `読み込み中 ${busy.done}/${busy.total} ${busy.current || ''}` : '名前は保存時のファイル名にもなります'}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick=${onClose} disabled=${Boolean(busy)} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-[11px]">閉じる</button>
            <button
              onClick=${handleSubmit}
              disabled=${!canSubmit}
              className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[11px] font-bold text-white"
            >
              ${busy ? '追加中...' : `${items.length}点を追加`}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}
