import React, { useState, useMemo, useEffect, useRef } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';

const html = htm.bind(React.createElement);

export function ModularProjectModal({
  isOpen,
  onClose,
  activeTab,
  onChangeTab,
  audioData,
  deck = [],
  clips = [],
  selectedClipIds = [],
  groupNames = {},
  assetGroups = [],
  sceneGroups = [],
  soloGroupIds = null,
  onClearSoloGroups,
  exportActive = false,
  onPlayGroupRange,
  onExportGroupVideo,
  onExportGroupAnimatedImage,
  animFormat = 'gif',
  onCreateAssetGroup,
  onUpdateAssetGroup,
  onDeleteAssetGroup,
  onCreateSceneGroup,
  onUpdateSceneGroup,
  onDeleteSceneGroup,
  onAutoGenerateAssetGroups,
  onRenameGroup,
  onCreateNamedGroup,
  onSelectGroupById,
  onUngroupById,
  onSaveModularProjectZip,
  onExportGroupPatch,
  onExportAssetPack,
  onImportAssetPack,
  onImportGroupPatches,
}) {
  const [internalTab, setInternalTab] = useState('assetGroups');
  const tab = activeTab || internalTab;
  const setTab = (next) => {
    setInternalTab(next);
    onChangeTab?.(next);
  };
  const [groupExportSolo, setGroupExportSolo] = useState(false);
  const bodyScrollRef = useRef(null);
  const floatDragRef = useRef(null);
  const [groupsScrolled, setGroupsScrolled] = useState(false);
  const [floatMinimized, setFloatMinimized] = useState(false);
  const [floatDockedSide, setFloatDockedSide] = useState(null); // null | 'left' | 'right'
  const [floatShowCreate, setFloatShowCreate] = useState(false);
  const [floatPos, setFloatPos] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const w = Math.min(340, Math.max(270, vw - 24));
    return { x: Math.max(12, Math.round((vw - w) / 2)), y: Math.max(84, vh - 210) };
  });
  const [newAssetGroupName, setNewAssetGroupName] = useState('');
  const [expandedAssetGroupId, setExpandedAssetGroupId] = useState(null);
  const [assetSearch, setAssetSearch] = useState('');
  const [newSceneGroupName, setNewSceneGroupName] = useState('');
  const [expandedSceneGroupId, setExpandedSceneGroupId] = useState(null);
  const [sceneSearch, setSceneSearch] = useState('');

  const [newGroupName, setNewGroupName] = useState('');
  const [checkedGroupIds, setCheckedGroupIds] = useState([]);
  const [includeAssetsInGroupZip, setIncludeAssetsInGroupZip] = useState(true);

  const [packName, setPackName] = useState('assets_pack');
  const [checkedAssetIds, setCheckedAssetIds] = useState([]);
  const [activePackFilterGroupId, setActivePackFilterGroupId] = useState('all');
  const [replaceOnlyMatched, setReplaceOnlyMatched] = useState(false);

  const [notice, setNotice] = useState(null);

  const deckIdSet = useMemo(() => new Set(deck.map((d) => d.id)), [deck]);

  const groupsList = useMemo(() => {
    const map = new Map();
    (clips || []).forEach((c) => {
      if (!c.groupId) return;
      if (!map.has(c.groupId)) {
        map.set(c.groupId, {
          groupId: c.groupId,
          name: groupNames?.[c.groupId] || '',
          clips: [],
          minStart: c.startTime,
          maxEnd: c.endTime,
          assetIds: new Set(),
        });
      }
      const g = map.get(c.groupId);
      g.clips.push(c);
      if (c.startTime < g.minStart) g.minStart = c.startTime;
      if (c.endTime > g.maxEnd) g.maxEnd = c.endTime;
      if (c.assetId) g.assetIds.add(c.assetId);
    });
    return Array.from(map.values()).sort((a, b) => a.minStart - b.minStart);
  }, [clips, groupNames]);

  useEffect(() => {
    if (isOpen) {
      setNotice(null);
      setCheckedAssetIds(deck.map((d) => d.id));
    } else {
      setGroupsScrolled(false);
    }
  }, [isOpen, deck.length]);

  useEffect(() => {
    setGroupsScrolled(false);
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [tab]);

  const filteredPackDeck = useMemo(() => {
    if (activePackFilterGroupId === 'all') return deck;
    const grp = (assetGroups || []).find((g) => g.id === activePackFilterGroupId);
    if (!grp) return deck;
    const set = new Set(grp.assetIds || []);
    return deck.filter((d) => set.has(d.id));
  }, [deck, assetGroups, activePackFilterGroupId]);

  const groupMapById = useMemo(() => {
    const m = new Map();
    groupsList.forEach((g) => m.set(g.groupId, g));
    return m;
  }, [groupsList]);

  if (!isOpen) return null;

  const toggleGroupCheck = (gid) => {
    setCheckedGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((id) => id !== gid) : [...prev, gid]
    );
  };

  const toggleAssetCheck = (aid) => {
    setCheckedAssetIds((prev) =>
      prev.includes(aid) ? prev.filter((id) => id !== aid) : [...prev, aid]
    );
  };

  const handleToggleAssetInGroup = (groupObj, assetId) => {
    const cur = Array.isArray(groupObj.assetIds) ? groupObj.assetIds : [];
    const nextIds = cur.includes(assetId)
      ? cur.filter((id) => id !== assetId)
      : [...cur, assetId];
    onUpdateAssetGroup?.(groupObj.id, { assetIds: nextIds });
  };

  const handleCreateAssetGroupClick = () => {
    const label = newAssetGroupName.trim() || `アセットグループ ${(assetGroups || []).length + 1}`;
    const createdId = onCreateAssetGroup?.(label, []);
    setNewAssetGroupName('');
    if (createdId) setExpandedAssetGroupId(createdId);
    setNotice({
      type: 'success',
      text: `アセットグループ「${label}」を作成しました。所属させるアセットにチェックを入れてください（複数グループ所属OK）。`,
    });
  };

  const handleCreateGroupClick = () => {
    if ((selectedClipIds || []).length === 0) {
      setNotice({ type: 'error', text: 'タイムライン上でグループ化したいクリップを1個以上選択してください。' });
      return;
    }
    const label = newGroupName.trim();
    onCreateNamedGroup?.(label);
    setNewGroupName('');
    setNotice({
      type: 'success',
      text: `${selectedClipIds.length}個のクリップを${label ? `「${label}」として` : ''}グループ化しました。`,
    });
  };


  const handleToggleGroupInScene = (sceneObj, clipGroupId) => {
    const cur = Array.isArray(sceneObj.groupIds) ? sceneObj.groupIds : [];
    const nextIds = cur.includes(clipGroupId)
      ? cur.filter((id) => id !== clipGroupId)
      : [...cur, clipGroupId];
    onUpdateSceneGroup?.(sceneObj.id, { groupIds: nextIds });
  };

  const handleCreateSceneGroupFromIds = (idsToUse, customName = '') => {
    const validIds = Array.from(new Set((idsToUse || []).filter((id) => groupMapById.has(id))));
    const label =
      String(customName || '').trim() ||
      `シーン ${(sceneGroups || []).length + 1}`;
    const createdId = onCreateSceneGroup?.(label, validIds);
    setNewSceneGroupName('');
    if (createdId && validIds.length === 0) {
      setExpandedSceneGroupId(createdId);
    }
    setNotice({
      type: 'success',
      text:
        validIds.length > 0
          ? `シーングループ「${label}」を作成しました（${validIds.length}個のクリップグループを収録）。`
          : `シーングループ「${label}」を作成しました。所属させるクリップグループにチェックを入れてください。`,
    });
    return createdId;
  };

  const runAction = async (fn) => {
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice({ type: 'success', text: msg });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || String(err) });
    }
  };

  const handleBodyScroll = (e) => {
    if (tab !== 'groups') {
      if (groupsScrolled) setGroupsScrolled(false);
      return;
    }
    const st = e.currentTarget.scrollTop || 0;
    const shouldFloat = st > 110;
    if (shouldFloat !== groupsScrolled) {
      setGroupsScrolled(shouldFloat);
    }
  };

  const handleFloatDragDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    floatDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: floatPos.x,
      origY: floatPos.y,
    };
  };

  const handleFloatDragMove = (e) => {
    const d = floatDragRef.current;
    if (!d) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const nextX = d.origX + (e.clientX - d.startX);
    const nextY = Math.max(48, Math.min(vh - 64, d.origY + (e.clientY - d.startY)));
    setFloatPos({ x: nextX, y: nextY });
  };

  const handleFloatDragUp = () => {
    const d = floatDragRef.current;
    if (!d) return;
    floatDragRef.current = null;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const panelW = Math.min(340, Math.max(270, vw - 24));
    if (floatPos.x < -panelW * 0.25) {
      setFloatDockedSide('left');
      setFloatPos((p) => ({ x: 8, y: Math.max(64, Math.min(vh - 100, p.y)) }));
    } else if (floatPos.x + panelW > vw + panelW * 0.25) {
      setFloatDockedSide('right');
      setFloatPos((p) => ({ x: Math.max(8, vw - panelW - 8), y: Math.max(64, Math.min(vh - 100, p.y)) }));
    } else {
      setFloatPos((p) => ({
        x: Math.max(8, Math.min(vw - panelW - 8, p.x)),
        y: Math.max(52, Math.min(vh - 96, p.y)),
      }));
    }
  };

  const selectedGroupsForFloat = groupsList.filter((g) => checkedGroupIds.includes(g.groupId));
  const floatMinStart = selectedGroupsForFloat.length > 0 ? Math.min(...selectedGroupsForFloat.map((g) => g.minStart)) : 0;
  const floatMaxEnd = selectedGroupsForFloat.length > 0 ? Math.max(...selectedGroupsForFloat.map((g) => g.maxEnd)) : 0;
  const floatBatchLabel =
    selectedGroupsForFloat.length === 1
      ? selectedGroupsForFloat[0].name || selectedGroupsForFloat[0].groupId
      : `${selectedGroupsForFloat.length}グループ結合`;

  return html`
    <div className="fixed inset-0 z-[100075] bg-black/85 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-2xl max-h-[90dvh] rounded-2xl bg-zinc-900 border border-violet-600/60 shadow-2xl flex flex-col overflow-hidden">
        <!-- Header -->
        <div className="px-3.5 py-3 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-violet-600 text-white text-[10px] font-mono font-bold whitespace-nowrap shrink-0">
              v4.12.3 MODULAR
            </span>
            <h2 className="text-sm font-bold text-white truncate">
              分割セーブ / 分割ロード・アセットグループ管理
            </h2>
          </div>
          <button
            onClick=${onClose}
            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0"
          >
            閉じる
          </button>
        </div>

        <!-- Tabs -->
        <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            onClick=${() => setTab('assetGroups')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'assetGroups'
                ? 'bg-sky-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Image} className="w-3.5 h-3.5 shrink-0" />
            <span>アセットグループ (${(assetGroups || []).length})</span>
          </button>

          <button
            onClick=${() => setTab('save')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'save'
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.FolderArchive} className="w-3.5 h-3.5 shrink-0" />
            <span>分割セーブ</span>
          </button>

          <button
            onClick=${() => setTab('groups')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'groups'
                ? 'bg-violet-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Layers} className="w-3.5 h-3.5 shrink-0" />
            <span>クリップグループ (${groupsList.length})</span>
          </button>

          <button
            onClick=${() => setTab('scenes')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'scenes'
                ? 'bg-fuchsia-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Film} className="w-3.5 h-3.5 shrink-0" />
            <span>シーングループ (${(sceneGroups || []).length})</span>
          </button>

          <button
            onClick=${() => setTab('load')}
            className=${`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ${
              tab === 'load'
                ? 'bg-amber-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.FolderOpen} className="w-3.5 h-3.5 shrink-0" />
            <span>分割ロード / 入替</span>
          </button>
        </div>

        ${notice && html`
          <div
            className=${`px-3.5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
              notice.type === 'error'
                ? 'bg-rose-950/90 border-rose-700/60 text-rose-200'
                : 'bg-emerald-950/90 border-emerald-700/60 text-emerald-200'
            }`}
          >
            <span className="leading-snug min-w-0 break-words">${notice.text}</span>
            <button
              onClick=${() => setNotice(null)}
              className="px-2 py-0.5 rounded bg-black/30 text-[10px] whitespace-nowrap shrink-0"
            >
              閉じる
            </button>
          </div>
        `}

        <!-- Body -->
        <div ref=${bodyScrollRef} onScroll=${handleBodyScroll} className="flex-1 overflow-y-auto p-3.5 pb-28 space-y-3 text-xs">

          <!-- TAB 0 (NEW v4.1.0): ASSET GROUPS (Many-to-Many Collections) -->
          ${tab === 'assetGroups' && html`
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-zinc-950 border border-sky-700/50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-sky-200">新しいアセットグループを作成</span>
                  <button
                    type="button"
                    onClick=${() => runAction(() => onAutoGenerateAssetGroups?.())}
                    className="px-2.5 py-1 rounded-lg bg-sky-950 hover:bg-sky-900 border border-sky-500/60 text-[10px] font-bold text-sky-200 whitespace-nowrap shrink-0 flex items-center gap-1"
                    title="素材名の「_」の前などで自動的にグループ分けを作成します"
                  >
                    <${Icons.Wand2} className="w-3 h-3" />
                    <span>名前から自動分類</span>
                  </button>
                </div>
                <p className="text-[10px] text-zinc-400 leading-relaxed">
                  グループ側が所属アセットを管理するコレクション形式です。1つの素材が複数のグループに同時所属でき、グループごとに一括選択・パックZIP書出・パッド絞り込みができます。
                </p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value=${newAssetGroupName}
                    onChange=${(e) => setNewAssetGroupName(e.target.value)}
                    onKeyDown=${(e) => {
                      if (e.key === 'Enter') handleCreateAssetGroupClick();
                    }}
                    placeholder="グループ名（例: 水閣ぱる立ち絵 / シーン背景 / サビ主要）"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-sky-500 outline-none text-white text-xs select-text"
                  />
                  <button
                    type="button"
                    onClick=${handleCreateAssetGroupClick}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs whitespace-nowrap shrink-0 flex items-center gap-1"
                  >
                    <${Icons.Plus} className="w-3.5 h-3.5" />
                    <span>作成</span>
                  </button>
                </div>
              </div>

              ${(assetGroups || []).length === 0
                ? html`
                    <div className="p-5 text-center rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2 text-zinc-400">
                      <p>まだアセットグループがありません。</p>
                      <p className="text-[11px] text-zinc-500">
                        右上の「名前から自動分類」を押すと、<code className="text-sky-300">水閣ぱる_...</code> や <code className="text-sky-300">シーン...</code> などの名前ルールから一発でグループを作成できます。
                      </p>
                    </div>
                  `
                : html`
                    <div className="space-y-2">
                      ${(assetGroups || []).map((ag) => {
                        const validIds = (ag.assetIds || []).filter((id) => deckIdSet.has(id));
                        const isExpanded = expandedAssetGroupId === ag.id;
                        const query = assetSearch.trim().toLowerCase();
                        const visibleDeck = query
                          ? deck.filter((d) => String(d.name || '').toLowerCase().includes(query) || String(d.id || '').toLowerCase().includes(query))
                          : deck;

                        return html`
                          <div
                            key=${ag.id}
                            className=${`p-2.5 rounded-xl border space-y-2 ${
                              isExpanded
                                ? 'bg-sky-950/25 border-sky-500/70'
                                : 'bg-zinc-950 border-zinc-800'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value=${ag.name}
                                onChange=${(e) => onUpdateAssetGroup?.(ag.id, { name: e.target.value })}
                                className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 focus:border-sky-400 outline-none text-white font-bold text-xs select-text"
                              />
                              <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-500/40 text-sky-200 font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                                ${validIds.length}点
                              </span>
                              <button
                                type="button"
                                onClick=${guardDelete(() => onDeleteAssetGroup?.(ag.id))}
                                data-del-guard="1"
                                className="p-1.5 rounded bg-zinc-800 hover:bg-rose-950 text-rose-400 shrink-0"
                                title="このアセットグループを削除（素材自体は消えません）"
                              >
                                <${Icons.Trash2} className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick=${() => setExpandedAssetGroupId(isExpanded ? null : ag.id)}
                                className=${`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                                  isExpanded
                                    ? 'bg-sky-600 border-sky-400 text-white'
                                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-sky-200'
                                }`}
                              >
                                ${isExpanded ? '所属編集を閉じる ▲' : '所属アセットを編集 ▼'}
                              </button>

                              <button
                                type="button"
                                disabled=${validIds.length === 0}
                                onClick=${() => {
                                  setCheckedAssetIds(validIds);
                                  setPackName(ag.name || 'assets_pack');
                                  setActivePackFilterGroupId(ag.id);
                                  setTab('save');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-[11px] font-semibold text-amber-200 whitespace-nowrap shrink-0"
                              >
                                一括選択してセーブへ
                              </button>

                              <button
                                type="button"
                                disabled=${validIds.length === 0}
                                onClick=${() =>
                                  runAction(() =>
                                    onExportAssetPack?.({
                                      selectedAssetIds: validIds,
                                      packName: ag.name || 'assets_pack',
                                      assetGroups: [{ id: ag.id, name: ag.name, assetIds: validIds }],
                                    })
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1 ml-auto"
                              >
                                <${Icons.Download} className="w-3 h-3" />
                                <span>パックZIP書出</span>
                              </button>
                            </div>

                            ${isExpanded && html`
                              <div className="pt-2 border-t border-zinc-800 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value=${assetSearch}
                                    onChange=${(e) => setAssetSearch(e.target.value)}
                                    placeholder="素材名で絞り込み..."
                                    className="flex-1 min-w-[120px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white select-text"
                                  />
                                  <button
                                    type="button"
                                    onClick=${() =>
                                      onUpdateAssetGroup?.(ag.id, {
                                        assetIds: Array.from(new Set([...validIds, ...visibleDeck.map((d) => d.id)])),
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-200 whitespace-nowrap shrink-0"
                                  >
                                    表示分を全追加
                                  </button>
                                  <button
                                    type="button"
                                    onClick=${() => {
                                      const visibleSet = new Set(visibleDeck.map((d) => d.id));
                                      onUpdateAssetGroup?.(ag.id, {
                                        assetIds: validIds.filter((id) => !visibleSet.has(id)),
                                      });
                                    }}
                                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-400 whitespace-nowrap shrink-0"
                                  >
                                    表示分を解除
                                  </button>
                                </div>

                                <div className="max-h-52 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800">
                                  ${visibleDeck.map((item) => {
                                    const inGrp = validIds.includes(item.id);
                                    return html`
                                      <label
                                        key=${item.id}
                                        className=${`flex items-center gap-1.5 p-1 rounded border cursor-pointer text-[10px] ${
                                          inGrp
                                            ? 'bg-sky-950/60 border-sky-400/70 text-white font-semibold'
                                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked=${inGrp}
                                          onChange=${() => handleToggleAssetInGroup(ag, item.id)}
                                          className="accent-sky-400 shrink-0"
                                        />
                                        ${item.thumbUrl && html`
                                          <img src=${item.thumbUrl} alt="" className="w-5 h-6 rounded object-cover shrink-0 bg-black" />
                                        `}
                                        <span className="truncate">${item.name}</span>
                                      </label>
                                    `;
                                  })}
                                </div>
                              </div>
                            `}
                          </div>
                        `;
                      })}
                    </div>
                  `}
            </div>
          `}

          <!-- TAB 2: SPLIT SAVE (MODULAR PROJECT ZIP & ASSET PACK ZIP) -->
          ${tab === 'save' && html`
            <div className="space-y-3">
              <!-- Modular Split Project ZIP -->
              <div className="p-3.5 rounded-xl bg-zinc-950 border border-emerald-700/60 space-y-2.5">
                <div className="flex items-center gap-2">
                  <${Icons.FolderArchive} className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h3 className="text-sm font-bold text-emerald-200">
                    モジュラー分割プロジェクトZIPを保存（推奨）
                  </h3>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  通常の <code className="text-zinc-200">project.json</code>（アセットグループ定義含む）に加えて、各クリップグループを <code className="text-emerald-300">groups/01_グループ名.json</code> として別ファイルに分割してZIP書き出しします。
                </p>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono text-zinc-300 bg-zinc-900/90 px-2.5 py-1.5 rounded-lg border border-zinc-800">
                  <span>クリップグループ: ${groupsList.length} / アセットグループ: ${(assetGroups || []).length}</span>
                  <span>素材: ${deck.length}点 / クリップ: ${clips.length}個</span>
                </div>
                <button
                  disabled=${!audioData}
                  onClick=${() => runAction(() => onSaveModularProjectZip?.())}
                  className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs shadow flex items-center justify-center gap-1.5"
                >
                  <${Icons.Download} className="w-4 h-4" />
                  <span>グループ別JSON分割ZIPを保存</span>
                </button>
              </div>

              <!-- Asset Pack ZIP with Asset Group Quick Select -->
              <div className="p-3.5 rounded-xl bg-zinc-950 border border-sky-700/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <${Icons.Sparkles} className="w-4 h-4 text-sky-400 shrink-0" />
                    <h3 className="text-sm font-bold text-sky-200">
                      アセット素材パックZIPを保存
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick=${() =>
                        setCheckedAssetIds((prev) =>
                          Array.from(new Set([...prev, ...filteredPackDeck.map((d) => d.id)]))
                        )
                      }
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-semibold text-zinc-200 whitespace-nowrap shrink-0"
                    >
                      全選択
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        if (activePackFilterGroupId === 'all') {
                          setCheckedAssetIds([]);
                        } else {
                          const rmSet = new Set(filteredPackDeck.map((d) => d.id));
                          setCheckedAssetIds((prev) => prev.filter((id) => !rmSet.has(id)));
                        }
                      }}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-semibold text-zinc-400 whitespace-nowrap shrink-0"
                    >
                      解除
                    </button>
                  </div>
                </div>

                <!-- Asset Group Quick Filter & One-Tap Select Bar -->
                ${(assetGroups || []).length > 0 && html`
                  <div className="space-y-1.5 bg-zinc-900/70 p-2 rounded-lg border border-zinc-800">
                    <div className="flex items-center justify-between text-[10px] text-sky-300 font-semibold">
                      <span>グループで一括選択・絞り込み（タップで切替）</span>
                      <button
                        type="button"
                        onClick=${() => setTab('assetGroups')}
                        className="text-zinc-400 hover:text-white underline whitespace-nowrap shrink-0"
                      >
                        グループ編集
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick=${() => setActivePackFilterGroupId('all')}
                        className=${`px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                          activePackFilterGroupId === 'all'
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        すべて (${deck.length})
                      </button>
                      ${(assetGroups || []).map((ag) => {
                        const validIds = (ag.assetIds || []).filter((id) => deckIdSet.has(id));
                        const isActive = activePackFilterGroupId === ag.id;
                        return html`
                          <button
                            key=${ag.id}
                            type="button"
                            onClick=${() => {
                              setActivePackFilterGroupId(ag.id);
                              setCheckedAssetIds(validIds);
                              setPackName(ag.name || 'assets_pack');
                            }}
                            className=${`px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap ${
                              isActive
                                ? 'bg-sky-600 border-sky-400 text-white'
                                : 'bg-zinc-950 border-zinc-800 text-sky-200 hover:bg-zinc-800'
                            }`}
                            title="タップでこのグループの素材だけを一括選択します"
                          >
                            ${ag.name} (${validIds.length})
                          </button>
                        `;
                      })}
                    </div>
                  </div>
                `}

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-zinc-400 whitespace-nowrap shrink-0">パック名:</span>
                  <input
                    type="text"
                    value=${packName}
                    onChange=${(e) => setPackName(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white font-mono text-xs select-text"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-1.5 rounded-lg bg-zinc-900/70 border border-zinc-800">
                  ${filteredPackDeck.map((item) => {
                    const checked = checkedAssetIds.includes(item.id);
                    return html`
                      <label
                        key=${item.id}
                        className=${`flex items-center gap-1.5 p-1 rounded border cursor-pointer text-[10px] ${
                          checked
                            ? 'bg-sky-950/50 border-sky-500/60 text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked=${checked}
                          onChange=${() => toggleAssetCheck(item.id)}
                          className="accent-sky-400 shrink-0"
                        />
                        <span className="truncate">${item.name}</span>
                      </label>
                    `;
                  })}
                </div>

                <button
                  disabled=${checkedAssetIds.length === 0}
                  onClick=${() => {
                    const selSet = new Set(checkedAssetIds);
                    const relevantGroups = (assetGroups || [])
                      .map((ag) => ({
                        id: ag.id,
                        name: ag.name,
                        assetIds: (ag.assetIds || []).filter((id) => selSet.has(id)),
                      }))
                      .filter((ag) => ag.assetIds.length > 0);
                    runAction(() =>
                      onExportAssetPack?.({
                        selectedAssetIds: checkedAssetIds,
                        packName,
                        assetGroups: relevantGroups,
                      })
                    );
                  }}
                  className="w-full py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-xs shadow flex items-center justify-center gap-1.5"
                >
                  <${Icons.Download} className="w-4 h-4" />
                  <span>選択した素材 (${checkedAssetIds.length}点) をパックZIP保存</span>
                </button>
              </div>
            </div>
          `}

          <!-- TAB 3: TIMELINE CLIP GROUPS MANAGEMENT & PER-GROUP PATCH EXPORT -->
          ${tab === 'groups' && html`
            <div className="space-y-3">
              <!-- Create Named Group from Selection -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-violet-700/50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-violet-200">選択中クリップに名前をつけてグループ化</span>
                  <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap shrink-0">
                    選択中: ${(selectedClipIds || []).length}個
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value=${newGroupName}
                    onChange=${(e) => setNewGroupName(e.target.value)}
                    placeholder="グループ名（例: サビ1_ちびダンス / おじさん暴れ）"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-violet-500 outline-none text-white text-xs select-text"
                  />
                  <button
                    onClick=${handleCreateGroupClick}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs whitespace-nowrap shrink-0 flex items-center gap-1"
                  >
                    <${Icons.Link2} className="w-3.5 h-3.5" />
                    <span>作成</span>
                  </button>
                </div>
              </div>

              <!-- Batch Group Export & Playback Mode Bar -->
              ${groupsList.length > 0 && (() => {
                const selectedGroups = groupsList.filter((g) => checkedGroupIds.includes(g.groupId));
                const batchMinStart = selectedGroups.length > 0 ? Math.min(...selectedGroups.map((g) => g.minStart)) : 0;
                const batchMaxEnd = selectedGroups.length > 0 ? Math.max(...selectedGroups.map((g) => g.maxEnd)) : 0;
                const batchLabel =
                  selectedGroups.length === 1
                    ? selectedGroups[0].name || selectedGroups[0].groupId
                    : `${selectedGroups.length}グループ結合`;

                return html`
                  <div className="bg-zinc-950/90 px-3 py-2 rounded-xl border border-zinc-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick=${() => setCheckedGroupIds(groupsList.map((g) => g.groupId))}
                          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 whitespace-nowrap shrink-0"
                        >
                          全選択
                        </button>
                        <button
                          onClick=${() => setCheckedGroupIds([])}
                          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-400 whitespace-nowrap shrink-0"
                        >
                          解除
                        </button>
                        <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer ml-1">
                          <input
                            type="checkbox"
                            checked=${includeAssetsInGroupZip}
                            onChange=${(e) => setIncludeAssetsInGroupZip(e.target.checked)}
                            className="accent-emerald-400"
                          />
                          <span>素材同梱</span>
                        </label>
                      </div>

                      <!-- Video Export Layer Mode Toggle (Full Production vs Group Solo) -->
                      <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                        <span className="text-[9px] text-zinc-400 px-1 whitespace-nowrap">動画書出:</span>
                        <button
                          type="button"
                          onClick=${() => setGroupExportSolo(false)}
                          className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            !groupExportSolo ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                          title="その区間を全レイヤー合成（本番状態）で書き出します"
                        >
                          本番(全層)
                        </button>
                        <button
                          type="button"
                          onClick=${() => setGroupExportSolo(true)}
                          className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            groupExportSolo ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                          title="チェックしたグループに属するクリップだけ（ソロ）で書き出します"
                        >
                          グループのみ
                        </button>
                      </div>
                    </div>

                    ${selectedGroups.length > 0 && html`
                      <div className="pt-1.5 border-t border-zinc-800/80 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-mono text-violet-200 mr-auto">
                          選択${selectedGroups.length}件 (${batchMinStart.toFixed(1)}s〜${batchMaxEnd.toFixed(1)}s)
                        </span>
                        <button
                          type="button"
                          disabled=${!audioData}
                          onClick=${() =>
                            onPlayGroupRange?.({
                              groupIds: checkedGroupIds,
                              start: batchMinStart,
                              end: batchMaxEnd,
                              solo: true,
                              label: batchLabel,
                            })
                          }
                          className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0"
                        >
                          ▶ グループのみ再生
                        </button>
                        <button
                          type="button"
                          disabled=${!audioData}
                          onClick=${() =>
                            onPlayGroupRange?.({
                              groupIds: checkedGroupIds,
                              start: batchMinStart,
                              end: batchMaxEnd,
                              solo: false,
                              label: batchLabel,
                            })
                          }
                          className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0"
                        >
                          ▶ 本番再生
                        </button>
                        <button
                          type="button"
                          disabled=${!audioData || exportActive}
                          onClick=${() =>
                            onExportGroupVideo?.({
                              groupIds: checkedGroupIds,
                              start: batchMinStart,
                              end: batchMaxEnd,
                              solo: groupExportSolo,
                              aiDebugMode: false,
                              label: batchLabel,
                            })
                          }
                          className="px-2 py-1 rounded bg-rose-900 hover:bg-rose-800 border border-rose-500/60 disabled:opacity-40 text-rose-100 text-[10px] font-bold whitespace-nowrap shrink-0"
                        >
                          動画書出
                        </button>
                        <button
                          type="button"
                          disabled=${!audioData || exportActive}
                          onClick=${() =>
                            onExportGroupVideo?.({
                              groupIds: checkedGroupIds,
                              start: batchMinStart,
                              end: batchMaxEnd,
                              solo: groupExportSolo,
                              aiDebugMode: true,
                              label: batchLabel,
                            })
                          }
                          className="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0"
                        >
                          AI確認書出
                        </button>
                        <button
                          type="button"
                          disabled=${!audioData || exportActive}
                          onClick=${() =>
                            onExportGroupAnimatedImage?.({
                              groupIds: checkedGroupIds,
                              start: batchMinStart,
                              end: batchMaxEnd,
                              solo: groupExportSolo,
                              label: batchLabel,
                            })
                          }
                          className="px-2 py-1 rounded bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0"
                          title=${`選択グループをアニメーション画像 (${String(animFormat || 'gif').toUpperCase()}) で書き出し`}
                        >
                          ${String(animFormat || 'gif').toUpperCase()}書出
                        </button>
                        <button
                          type="button"
                          onClick=${() =>
                            runAction(() =>
                              onExportGroupPatch?.({
                                groupIds: checkedGroupIds,
                                asZip: true,
                                includeAssets: includeAssetsInGroupZip,
                              })
                            )
                          }
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1"
                        >
                          <${Icons.Download} className="w-3 h-3" />
                          <span>パッチZIP</span>
                        </button>
                        <button
                          type="button"
                          onClick=${() => {
                            handleCreateSceneGroupFromIds(checkedGroupIds, '');
                            setTab('scenes');
                          }}
                          className="px-2 py-1 rounded bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1"
                          title="チェック中のクリップグループを束ねて新しいシーングループを作成"
                        >
                          <${Icons.Film} className="w-3 h-3" />
                          <span>シーングループ化</span>
                        </button>
                      </div>
                    `}

                    ${Array.isArray(soloGroupIds) && soloGroupIds.length > 0 && html`
                      <div className="flex items-center justify-between gap-2 bg-sky-950/60 border border-sky-600/50 rounded-lg px-2 py-1 text-[10px] text-sky-200">
                        <span className="truncate">現在グループ単体(ソロ)表示中: ${soloGroupIds.join(', ')}</span>
                        <button
                          type="button"
                          onClick=${onClearSoloGroups}
                          className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-bold whitespace-nowrap shrink-0"
                        >
                          ソロ解除
                        </button>
                      </div>
                    `}
                  </div>
                `;
              })()}

              <!-- Group List -->
              ${groupsList.length === 0
                ? html`
                    <div className="p-6 text-center rounded-xl bg-zinc-950/70 border border-zinc-800 text-zinc-400">
                      まだクリップグループがありません。タイムラインでクリップを選択して上の「作成」から名前付きグループを作成できます。
                    </div>
                  `
                : html`
                    <div className="space-y-2">
                      ${groupsList.map((g) => {
                        const isChecked = checkedGroupIds.includes(g.groupId);
                        return html`
                          <div
                            key=${g.groupId}
                            className=${`p-2.5 rounded-xl border space-y-2 ${
                              isChecked
                                ? 'bg-violet-950/35 border-violet-500/70'
                                : 'bg-zinc-950 border-zinc-800'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="checkbox"
                                checked=${isChecked}
                                onChange=${() => toggleGroupCheck(g.groupId)}
                                className="w-4 h-4 accent-violet-500 cursor-pointer shrink-0"
                              />
                              <input
                                type="text"
                                value=${g.name}
                                placeholder=${g.groupId}
                                onChange=${(e) => onRenameGroup?.(g.groupId, e.target.value)}
                                className="flex-1 min-w-[140px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 focus:border-violet-400 outline-none text-white font-bold text-xs select-text"
                              />
                              <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap shrink-0">
                                ${g.clips.length}個 / ${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s
                              </span>
                            </div>

                            <!-- Group Play & Video Export Row (v4.2.0) -->
                            <div className="flex flex-wrap items-center gap-1 pl-6">
                              <button
                                type="button"
                                disabled=${!audioData}
                                onClick=${() =>
                                  onPlayGroupRange?.({
                                    groupIds: [g.groupId],
                                    start: g.minStart,
                                    end: g.maxEnd,
                                    solo: true,
                                    label: g.name || g.groupId,
                                  })
                                }
                                className="px-2 py-1 rounded bg-sky-600/90 hover:bg-sky-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title="このクリップグループだけを表示して開始〜終了までソロ再生"
                              >
                                <${Icons.Play} className="w-2.5 h-2.5" />
                                <span>グループのみ</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData}
                                onClick=${() =>
                                  onPlayGroupRange?.({
                                    groupIds: [g.groupId],
                                    start: g.minStart,
                                    end: g.maxEnd,
                                    solo: false,
                                    label: g.name || g.groupId,
                                  })
                                }
                                className="px-2 py-1 rounded bg-rose-600/90 hover:bg-rose-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title="この区間の最初から最後まで全レイヤー合成で本番再生"
                              >
                                <${Icons.Play} className="w-2.5 h-2.5" />
                                <span>本番再生</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || exportActive}
                                onClick=${() =>
                                  onExportGroupVideo?.({
                                    groupIds: [g.groupId],
                                    start: g.minStart,
                                    end: g.maxEnd,
                                    solo: groupExportSolo,
                                    aiDebugMode: false,
                                    label: g.name || g.groupId,
                                  })
                                }
                                className="px-2 py-1 rounded bg-rose-950 hover:bg-rose-900 border border-rose-500/60 disabled:opacity-40 text-rose-200 text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title=${`この区間(${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s)を通常動画書き出し（現在: ${groupExportSolo ? 'グループのみ' : '本番全層'}）`}
                              >
                                <${Icons.Download} className="w-2.5 h-2.5" />
                                <span>動画書出</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || exportActive}
                                onClick=${() =>
                                  onExportGroupVideo?.({
                                    groupIds: [g.groupId],
                                    start: g.minStart,
                                    end: g.maxEnd,
                                    solo: groupExportSolo,
                                    aiDebugMode: true,
                                    label: g.name || g.groupId,
                                  })
                                }
                                className="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title=${`この区間(${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s)をAI確認用HUD付き書き出し（現在: ${groupExportSolo ? 'グループのみ' : '本番全層'}）`}
                              >
                                <${Icons.Sparkles} className="w-2.5 h-2.5" />
                                <span>AI確認書出</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || exportActive}
                                onClick=${() =>
                                  onExportGroupAnimatedImage?.({
                                    groupIds: [g.groupId],
                                    start: g.minStart,
                                    end: g.maxEnd,
                                    solo: groupExportSolo,
                                    label: g.name || g.groupId,
                                  })
                                }
                                className="px-2 py-1 rounded bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title=${`この区間(${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s)をアニメーション画像(${String(animFormat || 'gif').toUpperCase()})で書き出し`}
                              >
                                <${Icons.Image} className="w-2.5 h-2.5" />
                                <span>${String(animFormat || 'gif').toUpperCase()}書出</span>
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1.5 pl-6">
                              <span className="text-[10px] font-mono text-zinc-500 truncate">
                                ID: ${g.groupId}
                              </span>
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  onClick=${() => {
                                    onSelectGroupById?.(g.groupId);
                                    onClose?.();
                                  }}
                                  className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-sky-300 font-semibold whitespace-nowrap shrink-0"
                                >
                                  選択・移動
                                </button>
                                <button
                                  onClick=${() =>
                                    runAction(() =>
                                      onExportGroupPatch?.({
                                        groupIds: [g.groupId],
                                        asZip: false,
                                        includeAssets: false,
                                      })
                                    )
                                  }
                                  className="px-2 py-0.5 rounded bg-indigo-950 hover:bg-indigo-900 border border-indigo-700/60 text-[10px] text-indigo-200 font-semibold whitespace-nowrap shrink-0"
                                  title="このグループだけのパッチJSONを保存（AI編集用）"
                                >
                                  .json書出
                                </button>
                                <button
                                  onClick=${() =>
                                    runAction(() =>
                                      onExportGroupPatch?.({
                                        groupIds: [g.groupId],
                                        asZip: true,
                                        includeAssets: includeAssetsInGroupZip,
                                      })
                                    )
                                  }
                                  className="px-2 py-0.5 rounded bg-emerald-950 hover:bg-emerald-900 border border-emerald-700/60 text-[10px] text-emerald-200 font-semibold whitespace-nowrap shrink-0"
                                  title="このグループのパッチJSONと使用素材をZIP書き出し"
                                >
                                  ZIP書出
                                </button>
                                <button
                                  onClick=${() => onUngroupById?.(g.groupId)}
                                  className="p-1 rounded bg-zinc-800 hover:bg-rose-950 text-rose-400 shrink-0"
                                  title="このグループを解除（クリップは消えません）"
                                >
                                  <${Icons.Unlink2} className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        `;
                      })}
                    </div>
                  `}
            </div>
          `}

          <!-- TAB 3.5 (NEW v4.4.0): SCENE GROUPS (Collection of Multiple Clip Groups) -->
          ${tab === 'scenes' && html`
            <div className="space-y-3">
              <!-- Create Scene Group Card -->
              <div className="p-3 rounded-xl bg-zinc-950 border border-fuchsia-700/60 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-fuchsia-200">新しいシーングループを作成</span>
                  <span className="text-[10px] font-mono text-zinc-400 whitespace-nowrap shrink-0">
                    クリップグループ選択中: ${checkedGroupIds.filter((id) => groupMapById.has(id)).length}件
                  </span>
                </div>
                <p className="text-[10px] text-zinc-400 leading-relaxed">
                  複数のクリップグループを1つの「シーン（例：第1幕_序 / サビ前半 / クライマックス）」として束ね、シーン単位でのソロ再生・本番再生・動画書出・パッチZIP一括書出ができます。
                </p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value=${newSceneGroupName}
                    onChange=${(e) => setNewSceneGroupName(e.target.value)}
                    onKeyDown=${(e) => {
                      if (e.key === 'Enter') {
                        handleCreateSceneGroupFromIds(checkedGroupIds, newSceneGroupName);
                      }
                    }}
                    placeholder="シーン名（例: 第1幕_序 / Aメロ演出 / ラストサビ）"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 focus:border-fuchsia-500 outline-none text-white text-xs select-text"
                  />
                  <button
                    type="button"
                    onClick=${() => handleCreateSceneGroupFromIds(checkedGroupIds, newSceneGroupName)}
                    className="px-3 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold text-xs whitespace-nowrap shrink-0 flex items-center gap-1"
                  >
                    <${Icons.Plus} className="w-3.5 h-3.5" />
                    <span>${checkedGroupIds.filter((id) => groupMapById.has(id)).length > 0 ? '選択分で作成' : '空で作成'}</span>
                  </button>
                </div>
              </div>

              <!-- Global Export Mode Toggle for Scene Groups -->
              ${(sceneGroups || []).length > 0 && html`
                <div className="bg-zinc-950/90 px-3 py-2 rounded-xl border border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked=${includeAssetsInGroupZip}
                      onChange=${(e) => setIncludeAssetsInGroupZip(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>パッチZIP書出に素材同梱</span>
                  </label>

                  <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                    <span className="text-[9px] text-zinc-400 px-1 whitespace-nowrap">動画書出:</span>
                    <button
                      type="button"
                      onClick=${() => setGroupExportSolo(false)}
                      className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                        !groupExportSolo ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      本番(全層)
                    </button>
                    <button
                      type="button"
                      onClick=${() => setGroupExportSolo(true)}
                      className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                        groupExportSolo ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      シーンのみ
                    </button>
                  </div>
                </div>
              `}

              <!-- Scene Group Cards -->
              ${(sceneGroups || []).length === 0
                ? html`
                    <div className="p-6 text-center rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2 text-zinc-400">
                      <p>まだシーングループがありません。</p>
                      <p className="text-[11px] text-zinc-500">
                        「クリップグループ」タブで複数のグループにチェックを入れて「シーングループ化」を押すか、上の入力欄から新しく作成できます。
                      </p>
                    </div>
                  `
                : html`
                    <div className="space-y-2">
                      ${(sceneGroups || []).map((sg) => {
                        const validGroupObjs = (sg.groupIds || [])
                          .map((id) => groupMapById.get(id))
                          .filter(Boolean);
                        const validIds = validGroupObjs.map((g) => g.groupId);
                        const totalClipsCount = validGroupObjs.reduce((sum, g) => sum + g.clips.length, 0);
                        const hasRange = validGroupObjs.length > 0;
                        const minStart = hasRange ? Math.min(...validGroupObjs.map((g) => g.minStart)) : 0;
                        const maxEnd = hasRange ? Math.max(...validGroupObjs.map((g) => g.maxEnd)) : 0;
                        const isExpanded = expandedSceneGroupId === sg.id;
                        const q = sceneSearch.trim().toLowerCase();
                        const visibleGroups = q
                          ? groupsList.filter(
                              (g) =>
                                String(g.name || '').toLowerCase().includes(q) ||
                                String(g.groupId || '').toLowerCase().includes(q)
                            )
                          : groupsList;

                        return html`
                          <div
                            key=${sg.id}
                            className=${`p-2.5 rounded-xl border space-y-2 ${
                              isExpanded
                                ? 'bg-fuchsia-950/25 border-fuchsia-500/70'
                                : 'bg-zinc-950 border-zinc-800'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value=${sg.name}
                                onChange=${(e) => onUpdateSceneGroup?.(sg.id, { name: e.target.value })}
                                className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 focus:border-fuchsia-400 outline-none text-white font-bold text-xs select-text"
                              />
                              <span className="px-2 py-0.5 rounded-full bg-fuchsia-500/20 border border-fuchsia-500/40 text-fuchsia-200 font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                                ${validIds.length}G / ${totalClipsCount}個
                              </span>
                              <button
                                type="button"
                                onClick=${guardDelete(() => onDeleteSceneGroup?.(sg.id))}
                                data-del-guard="1"
                                className="p-1.5 rounded bg-zinc-800 hover:bg-rose-950 text-rose-400 shrink-0"
                                title="このシーングループを削除（中のクリップグループ・クリップは消えません）"
                              >
                                <${Icons.Trash2} className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            ${hasRange && html`
                              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                <span className="font-mono text-zinc-400 mr-1">
                                  ${minStart.toFixed(1)}s〜${maxEnd.toFixed(1)}s:
                                </span>
                                ${validGroupObjs.map((g) => html`
                                  <span
                                    key=${g.groupId}
                                    className="px-1.5 py-0.5 rounded bg-violet-950/80 border border-violet-700/60 text-violet-200 truncate max-w-[140px]"
                                  >
                                    ${g.name || g.groupId}
                                  </span>
                                `)}
                              </div>
                            `}

                            <!-- Scene Play & Export Buttons -->
                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                disabled=${!audioData || !hasRange}
                                onClick=${() =>
                                  onPlayGroupRange?.({
                                    groupIds: validIds,
                                    start: minStart,
                                    end: maxEnd,
                                    solo: true,
                                    label: sg.name || sg.id,
                                    sourceTab: 'scenes',
                                  })
                                }
                                className="px-2 py-1 rounded bg-sky-600/90 hover:bg-sky-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title="このシーングループに含まれるクリップグループだけを表示してソロ再生"
                              >
                                <${Icons.Play} className="w-2.5 h-2.5" />
                                <span>シーンのみ</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || !hasRange}
                                onClick=${() =>
                                  onPlayGroupRange?.({
                                    groupIds: validIds,
                                    start: minStart,
                                    end: maxEnd,
                                    solo: false,
                                    label: sg.name || sg.id,
                                    sourceTab: 'scenes',
                                  })
                                }
                                className="px-2 py-1 rounded bg-rose-600/90 hover:bg-rose-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title="このシーン区間の最初から最後まで全レイヤー合成で本番再生"
                              >
                                <${Icons.Play} className="w-2.5 h-2.5" />
                                <span>本番再生</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || !hasRange || exportActive}
                                onClick=${() =>
                                  onExportGroupVideo?.({
                                    groupIds: validIds,
                                    start: minStart,
                                    end: maxEnd,
                                    solo: groupExportSolo,
                                    aiDebugMode: false,
                                    label: sg.name || sg.id,
                                  })
                                }
                                className="px-2 py-1 rounded bg-rose-950 hover:bg-rose-900 border border-rose-500/60 disabled:opacity-40 text-rose-200 text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                              >
                                <${Icons.Download} className="w-2.5 h-2.5" />
                                <span>動画書出</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || !hasRange || exportActive}
                                onClick=${() =>
                                  onExportGroupVideo?.({
                                    groupIds: validIds,
                                    start: minStart,
                                    end: maxEnd,
                                    solo: groupExportSolo,
                                    aiDebugMode: true,
                                    label: sg.name || sg.id,
                                  })
                                }
                                className="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                              >
                                <${Icons.Sparkles} className="w-2.5 h-2.5" />
                                <span>AI確認書出</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!audioData || !hasRange || exportActive}
                                onClick=${() =>
                                  onExportGroupAnimatedImage?.({
                                    groupIds: validIds,
                                    start: minStart,
                                    end: maxEnd,
                                    solo: groupExportSolo,
                                    label: sg.name || sg.id,
                                  })
                                }
                                className="px-2 py-1 rounded bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5"
                                title=${`このシーン区間をアニメーション画像(${String(animFormat || 'gif').toUpperCase()})で書き出し`}
                              >
                                <${Icons.Image} className="w-2.5 h-2.5" />
                                <span>${String(animFormat || 'gif').toUpperCase()}書出</span>
                              </button>
                              <button
                                type="button"
                                disabled=${!hasRange}
                                onClick=${() =>
                                  runAction(() =>
                                    onExportGroupPatch?.({
                                      groupIds: validIds,
                                      asZip: true,
                                      includeAssets: includeAssetsInGroupZip,
                                      sceneName: sg.name || sg.id,
                                    })
                                  )
                                }
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-0.5 ml-auto"
                              >
                                <${Icons.Download} className="w-2.5 h-2.5" />
                                <span>パッチZIP</span>
                              </button>
                            </div>

                            <!-- Edit Member Clip Groups / Select in Clip Groups Tab -->
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/70">
                              <button
                                type="button"
                                onClick=${() => setExpandedSceneGroupId(isExpanded ? null : sg.id)}
                                className=${`px-2.5 py-1 rounded-lg border text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                                  isExpanded
                                    ? 'bg-fuchsia-600 border-fuchsia-400 text-white'
                                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-fuchsia-200'
                                }`}
                              >
                                ${isExpanded ? '所属クリップグループ編集を閉じる ▲' : '所属クリップグループを編集 ▼'}
                              </button>
                              <button
                                type="button"
                                disabled=${!hasRange}
                                onClick=${() => {
                                  setCheckedGroupIds(validIds);
                                  setTab('groups');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-700 text-[10px] font-semibold text-violet-200 whitespace-nowrap shrink-0"
                              >
                                クリップ側で一括選択
                              </button>
                            </div>

                            ${isExpanded && html`
                              <div className="pt-2 border-t border-zinc-800 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value=${sceneSearch}
                                    onChange=${(e) => setSceneSearch(e.target.value)}
                                    placeholder="クリップグループ名で絞り込み..."
                                    className="flex-1 min-w-[120px] px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] text-white select-text"
                                  />
                                  <button
                                    type="button"
                                    onClick=${() =>
                                      onUpdateSceneGroup?.(sg.id, {
                                        groupIds: Array.from(new Set([...validIds, ...visibleGroups.map((g) => g.groupId)])),
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-fuchsia-200 whitespace-nowrap shrink-0"
                                  >
                                    表示分を全追加
                                  </button>
                                  <button
                                    type="button"
                                    onClick=${() => {
                                      const visibleSet = new Set(visibleGroups.map((g) => g.groupId));
                                      onUpdateSceneGroup?.(sg.id, {
                                        groupIds: validIds.filter((id) => !visibleSet.has(id)),
                                      });
                                    }}
                                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-400 whitespace-nowrap shrink-0"
                                  >
                                    表示分を解除
                                  </button>
                                </div>

                                ${visibleGroups.length === 0
                                  ? html`<div className="text-[10px] text-zinc-500 p-2 text-center">対象のクリップグループがありません</div>`
                                  : html`
                                      <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800">
                                        ${visibleGroups.map((g) => {
                                          const inScene = validIds.includes(g.groupId);
                                          return html`
                                            <label
                                              key=${g.groupId}
                                              className=${`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border cursor-pointer text-[10px] ${
                                                inScene
                                                  ? 'bg-fuchsia-950/60 border-fuchsia-400/70 text-white font-semibold'
                                                  : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                                              }`}
                                            >
                                              <div className="flex items-center gap-1.5 min-w-0">
                                                <input
                                                  type="checkbox"
                                                  checked=${inScene}
                                                  onChange=${() => handleToggleGroupInScene(sg, g.groupId)}
                                                  className="accent-fuchsia-400 shrink-0"
                                                />
                                                <span className="truncate">${g.name || g.groupId}</span>
                                              </div>
                                              <span className="font-mono text-[9px] text-zinc-400 whitespace-nowrap shrink-0">
                                                ${g.minStart.toFixed(1)}s〜${g.maxEnd.toFixed(1)}s (${g.clips.length})
                                              </span>
                                            </label>
                                          `;
                                        })}
                                      </div>
                                    `}
                              </div>
                            `}
                          </div>
                        `;
                      })}
                    </div>
                  `}
            </div>
          `}

          <!-- TAB 4: SPLIT LOAD (ASSET PACK SWAP & GROUP PATCH MERGE) -->
          ${tab === 'load' && html`
            <div className="space-y-3">
              <!-- Asset Pack Swap Load -->
              <div className="p-3.5 rounded-xl bg-zinc-950 border border-amber-600/60 space-y-2.5">
                <div className="flex items-center gap-2">
                  <${Icons.ArrowLeftRight} className="w-4 h-4 text-amber-400 shrink-0" />
                  <h3 className="text-sm font-bold text-amber-200">
                    アセット素材パックZIPでまとめて入れ替えロード
                  </h3>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  現在のタイムライン・キーフレーム・エフェクトを一切崩さずに、素材パックZIP（または画像・動画・SEをまとめたZIP）内の素材で <strong className="text-amber-200">IDまたは名前が一致する既存素材を一括差し替え</strong> ます。パックに含まれるアセットグループ定義も自動で取り込まれます。
                </p>

                <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer bg-zinc-900 px-2.5 py-1.5 rounded-lg border border-zinc-800">
                  <input
                    type="checkbox"
                    checked=${replaceOnlyMatched}
                    onChange=${(e) => setReplaceOnlyMatched(e.target.checked)}
                    className="accent-amber-400 shrink-0"
                  />
                  <span>既存素材とID/名前が一致するものだけ差し替える（未一致の新規素材は追加しない）</span>
                </label>

                <label className="w-full py-2.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow cursor-pointer flex items-center justify-center gap-1.5">
                  <${Icons.FolderOpen} className="w-4 h-4" />
                  <span>素材パックZIPを選択して一括入れ替え</span>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    onChange=${(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        runAction(() => onImportAssetPack?.(f, { replaceOnlyMatched }));
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <!-- Group Patch Split Load -->
              <div className="p-3.5 rounded-xl bg-zinc-950 border border-violet-600/60 space-y-2.5">
                <div className="flex items-center gap-2">
                  <${Icons.Layers} className="w-4 h-4 text-violet-400 shrink-0" />
                  <h3 className="text-sm font-bold text-violet-200">
                    グループパッチZIP / JSON を分割ロード（部分差し替え・追加）
                  </h3>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  グループ別のパッチZIP（<code className="text-violet-300">groups/*.json</code>＋素材）や単体のグループJSON（<code className="text-violet-300">vermilion-studio-group-patch</code>）を読み込みます。<strong className="text-violet-200">同じグループIDのクリップだけを置換</strong>し、他のグループや音源には影響しません（複数ファイル同時選択OK）。
                </p>

                <label className=${`w-full py-2.5 px-3 rounded-lg font-bold text-xs shadow flex items-center justify-center gap-1.5 ${
                  audioData
                    ? 'bg-violet-600 hover:bg-violet-500 text-white cursor-pointer'
                    : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                }`}>
                  <${Icons.FolderOpen} className="w-4 h-4" />
                  <span>グループパッチZIP / JSON を選択（複数可）</span>
                  <input
                    type="file"
                    accept=".zip,.json,application/zip,application/json"
                    multiple
                    disabled=${!audioData}
                    onChange=${(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length > 0) {
                        runAction(() => onImportGroupPatches?.(files));
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          `}

        </div>
      </div>

      <!-- Floating Detached Group Batch Toolbar (appears automatically when scrolling down in Clip Groups tab, draggable & edge-dockable like Floating PV) -->
      ${tab === 'groups' && groupsList.length > 0 && groupsScrolled && (
        floatDockedSide
          ? html`
              <div
                style=${{
                  top: `${floatPos.y}px`,
                  ...(floatDockedSide === 'left' ? { left: 0 } : { right: 0 }),
                }}
                className=${`fixed z-[85] bg-zinc-900/95 border border-violet-500/80 shadow-2xl backdrop-blur-md flex flex-col items-center gap-1.5 py-2 px-1.5 ${
                  floatDockedSide === 'left' ? 'rounded-r-2xl border-l-0' : 'rounded-l-2xl border-r-0'
                }`}
              >
                <button
                  type="button"
                  onClick=${() => {
                    setFloatDockedSide(null);
                    setFloatMinimized(false);
                  }}
                  className="px-1.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold flex flex-col items-center gap-0.5 shadow"
                  title="グループ操作ウィンドウを展開"
                >
                  ${floatDockedSide === 'left'
                    ? html`<${Icons.ChevronRight} className="w-3.5 h-3.5" />`
                    : html`<${Icons.ChevronLeft} className="w-3.5 h-3.5" />`}
                  <span>操作</span>
                  <span className="font-mono text-[9px] text-violet-100">(${selectedGroupsForFloat.length})</span>
                </button>
              </div>
            `
          : html`
              <div
                style=${{
                  left: `${floatPos.x}px`,
                  top: `${floatPos.y}px`,
                  width: 'min(340px, calc(100vw - 16px))',
                }}
                className="fixed z-[85] rounded-2xl overflow-hidden bg-zinc-950/95 border-2 border-violet-500/80 shadow-[0_12px_36px_rgba(0,0,0,0.9)] backdrop-blur-md select-none"
              >
                <!-- Draggable Header Bar -->
                <div
                  onPointerDown=${handleFloatDragDown}
                  onPointerMove=${handleFloatDragMove}
                  onPointerUp=${handleFloatDragUp}
                  className="px-2.5 py-1.5 bg-violet-950/90 border-b border-violet-700/60 flex items-center justify-between gap-1.5 cursor-move touch-none"
                  title="ドラッグで自由移動（左右の端へ押し込むと最小化）"
                >
                  <div className="flex items-center gap-1.5 min-w-0 pointer-events-none">
                    <span className="text-[10px] font-bold text-violet-200 whitespace-nowrap">✥ グループ操作</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-violet-600 text-white font-mono text-[9px] font-bold whitespace-nowrap">
                      選択 ${selectedGroupsForFloat.length}件
                    </span>
                    ${selectedGroupsForFloat.length > 0 && html`
                      <span className="text-[9px] font-mono text-violet-200/80 truncate">
                        ${floatMinStart.toFixed(1)}s〜${floatMaxEnd.toFixed(1)}s
                      </span>
                    `}
                  </div>

                  <div className="flex items-center gap-1 shrink-0" onPointerDown=${(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick=${() => {
                        if (bodyScrollRef.current) {
                          bodyScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      }}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[9px] font-bold text-zinc-200 whitespace-nowrap"
                      title="リストの一番上へ戻る"
                    >
                      ▲上へ
                    </button>
                    <button
                      type="button"
                      onClick=${() => setFloatMinimized((v) => !v)}
                      className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-amber-300 flex items-center justify-center"
                      title=${floatMinimized ? '展開する' : '折りたたむ'}
                    >
                      ${floatMinimized ? '▼' : '▲'}
                    </button>
                    <button
                      type="button"
                      onClick=${() => {
                        const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
                        setFloatDockedSide(floatPos.x < vw / 3 ? 'left' : 'right');
                      }}
                      className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] font-bold text-sky-300 flex items-center justify-center"
                      title="画面端に最小化"
                    >
                      _
                    </button>
                  </div>
                </div>

                ${!floatMinimized && html`
                  <div className="p-2 space-y-2 text-[10px]">
                    <!-- Row 1: Select All / Clear / Bundle Assets / Video Mode / +Create Toggle -->
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick=${() => setCheckedGroupIds(groupsList.map((g) => g.groupId))}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold whitespace-nowrap"
                        >
                          全選択
                        </button>
                        <button
                          type="button"
                          onClick=${() => setCheckedGroupIds([])}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 font-semibold whitespace-nowrap"
                        >
                          解除
                        </button>
                        <label className="flex items-center gap-1 text-zinc-300 cursor-pointer ml-0.5">
                          <input
                            type="checkbox"
                            checked=${includeAssetsInGroupZip}
                            onChange=${(e) => setIncludeAssetsInGroupZip(e.target.checked)}
                            className="accent-emerald-400"
                          />
                          <span className="whitespace-nowrap">素材同梱</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick=${() => setFloatShowCreate((v) => !v)}
                        className=${`px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${
                          floatShowCreate
                            ? 'bg-violet-600 border-violet-400 text-white'
                            : 'bg-zinc-900 border-zinc-700 text-violet-300 hover:bg-zinc-800'
                        }`}
                      >
                        +新規作成(${(selectedClipIds || []).length})
                      </button>
                    </div>

                    ${floatShowCreate && html`
                      <div className="flex gap-1 pt-1 border-t border-zinc-800">
                        <input
                          type="text"
                          value=${newGroupName}
                          onChange=${(e) => setNewGroupName(e.target.value)}
                          placeholder="新規グループ名..."
                          className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-white text-[11px] select-text"
                        />
                        <button
                          type="button"
                          onClick=${handleCreateGroupClick}
                          className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-bold whitespace-nowrap shrink-0"
                        >
                          作成
                        </button>
                      </div>
                    `}

                    <!-- Row 2: Export Layer Mode Toggle -->
                    <div className="flex items-center justify-between gap-1 bg-zinc-900/90 px-2 py-1 rounded-lg border border-zinc-800">
                      <span className="text-[9px] text-zinc-400 whitespace-nowrap">動画書出モード:</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick=${() => setGroupExportSolo(false)}
                          className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            !groupExportSolo ? 'bg-rose-600 text-white' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          本番(全層)
                        </button>
                        <button
                          type="button"
                          onClick=${() => setGroupExportSolo(true)}
                          className=${`px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                            groupExportSolo ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          グループのみ
                        </button>
                      </div>
                    </div>

                    <!-- Row 3: Action Buttons (Play Solo / Play Production / Export Video / AI Export / Patch ZIP) -->
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        disabled=${!audioData || selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          onPlayGroupRange?.({
                            groupIds: checkedGroupIds,
                            start: floatMinStart,
                            end: floatMaxEnd,
                            solo: true,
                            label: floatBatchLabel,
                          })
                        }
                        className="py-1.5 px-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                      >
                        ▶ グループのみ再生
                      </button>
                      <button
                        type="button"
                        disabled=${!audioData || selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          onPlayGroupRange?.({
                            groupIds: checkedGroupIds,
                            start: floatMinStart,
                            end: floatMaxEnd,
                            solo: false,
                            label: floatBatchLabel,
                          })
                        }
                        className="py-1.5 px-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                      >
                        ▶ 本番再生
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1">
                      <button
                        type="button"
                        disabled=${!audioData || exportActive || selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          onExportGroupVideo?.({
                            groupIds: checkedGroupIds,
                            start: floatMinStart,
                            end: floatMaxEnd,
                            solo: groupExportSolo,
                            aiDebugMode: false,
                            label: floatBatchLabel,
                          })
                        }
                        className="py-1.5 px-1 rounded-lg bg-rose-900 hover:bg-rose-800 border border-rose-500/60 disabled:opacity-35 text-rose-100 font-bold whitespace-nowrap"
                      >
                        動画書出
                      </button>
                      <button
                        type="button"
                        disabled=${!audioData || exportActive || selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          onExportGroupVideo?.({
                            groupIds: checkedGroupIds,
                            start: floatMinStart,
                            end: floatMaxEnd,
                            solo: groupExportSolo,
                            aiDebugMode: true,
                            label: floatBatchLabel,
                          })
                        }
                        className="py-1.5 px-1 rounded-lg bg-cyan-700 hover:bg-cyan-600 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                      >
                        AI確認
                      </button>
                      <button
                        type="button"
                        disabled=${!audioData || exportActive || selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          onExportGroupAnimatedImage?.({
                            groupIds: checkedGroupIds,
                            start: floatMinStart,
                            end: floatMaxEnd,
                            solo: groupExportSolo,
                            label: floatBatchLabel,
                          })
                        }
                        className="py-1.5 px-1 rounded-lg bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                      >
                        ${String(animFormat || 'gif').toUpperCase()}書出
                      </button>
                      <button
                        type="button"
                        disabled=${selectedGroupsForFloat.length === 0}
                        onClick=${() =>
                          runAction(() =>
                            onExportGroupPatch?.({
                              groupIds: checkedGroupIds,
                              asZip: true,
                              includeAssets: includeAssetsInGroupZip,
                            })
                          )
                        }
                        className="py-1.5 px-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                      >
                        パッチZIP(${selectedGroupsForFloat.length})
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled=${selectedGroupsForFloat.length === 0}
                      onClick=${() => {
                        handleCreateSceneGroupFromIds(checkedGroupIds, '');
                        setTab('scenes');
                      }}
                      className="w-full py-1.5 px-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-35 text-white font-bold whitespace-nowrap"
                    >
                      + 選択${selectedGroupsForFloat.length}件をシーングループ化
                    </button>

                    ${Array.isArray(soloGroupIds) && soloGroupIds.length > 0 && html`
                      <button
                        type="button"
                        onClick=${onClearSoloGroups}
                        className="w-full py-1 rounded bg-sky-950 hover:bg-sky-900 border border-sky-500/60 text-sky-200 font-bold"
                      >
                        グループ単体(ソロ)表示を解除
                      </button>
                    `}
                  </div>
                `}
              </div>
            `
      )}
    </div>
  `;
}
