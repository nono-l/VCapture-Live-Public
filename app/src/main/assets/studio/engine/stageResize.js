// v8.1.0: ステージサイズ変更時のクリップ座標変換 (純関数群)。
//
// 変換は2つの利用者選択で決まる:
//   - anchor (基準点): 旧キャンバスを新キャンバスのどこに置くか (9点)。
//     座標系は中心原点・y下向き。ax/ay は -1/0/+1 で、旧キャンバスの
//     アンカー点の座標は (ax*W0/2, ay*H0/2)、新キャンバスでは
//     (ax*W1/2, ay*H1/2) になる。
//   - mode: 'absolute' = 座標・サイズはそのまま、アンカーぶんだけ平行移動。
//           'ratio'    = アンカー点を基点に新旧比 (sx=W1/W0, sy=H1/H0) で拡縮。
//
// 変換対象はルートクリップ (parentId が無い、または親が集合内に居ない)
// のみ。リグの子は親ローカル座標なので変換しない (比率モードでも親の
// 累積スケールが比を運ぶ)。キーフレームも同じ規則で変換する。
// リグのポーズ (poses) はローカル空間のスナップショットなので対象外。
import { normalizeStageSize } from './renderer.js?ver=8.4.2';

export const STAGE_ANCHORS = [
  'top-left', 'top', 'top-right',
  'left', 'center', 'right',
  'bottom-left', 'bottom', 'bottom-right',
];

export function anchorFactors(anchor) {
  switch (anchor) {
    case 'top-left': return { ax: -1, ay: -1 };
    case 'top': return { ax: 0, ay: -1 };
    case 'top-right': return { ax: 1, ay: -1 };
    case 'left': return { ax: -1, ay: 0 };
    case 'right': return { ax: 1, ay: 0 };
    case 'bottom-left': return { ax: -1, ay: 1 };
    case 'bottom': return { ax: 0, ay: 1 };
    case 'bottom-right': return { ax: 1, ay: 1 };
    case 'center':
    default: return { ax: 0, ay: 0 };
  }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** 変換で触る対象 (ルートクリップ) かどうか。 */
export function isStageRootClip(clip, clipIds) {
  if (!clip) return false;
  if (!clip.parentId) return true;
  return clipIds ? !clipIds.has(clip.parentId) : false;
}

/** 変換対象の総数を数える (進捗表示の分母)。クリップ本体 + キーフレーム。 */
export function countStageConvertTargets(clips) {
  if (!Array.isArray(clips)) return 0;
  const ids = new Set(clips.map((c) => c?.id).filter(Boolean));
  let n = 0;
  for (const clip of clips) {
    if (!isStageRootClip(clip, ids)) continue;
    n += 1 + (Array.isArray(clip.keyframes) ? clip.keyframes.length : 0);
  }
  return n;
}

function convertTransformFields(obj, conv) {
  if (!obj || typeof obj !== 'object') return;
  if (isNum(obj.x)) obj.x = conv.x(obj.x);
  if (isNum(obj.y)) obj.y = conv.y(obj.y);
  if (conv.mode === 'ratio') {
    if (isNum(obj.scaleX)) obj.scaleX = obj.scaleX * conv.sx;
    if (isNum(obj.scaleY)) obj.scaleY = obj.scaleY * conv.sy;
  }
}

function convertOneClipInPlace(next, conv) {
  convertTransformFields(next, conv);
  if (Array.isArray(next.keyframes)) {
    for (const kf of next.keyframes) convertTransformFields(kf, conv);
  }
  if (conv.mode === 'ratio') {
    if (next.textStyle && isNum(next.textStyle.fontSize)) {
      next.textStyle = { ...next.textStyle, fontSize: next.textStyle.fontSize * conv.sx };
    }
    if (next.shapeStyle && (isNum(next.shapeStyle.width) || isNum(next.shapeStyle.height))) {
      next.shapeStyle = {
        ...next.shapeStyle,
        ...(isNum(next.shapeStyle.width) ? { width: next.shapeStyle.width * conv.sx } : {}),
        ...(isNum(next.shapeStyle.height) ? { height: next.shapeStyle.height * conv.sy } : {}),
      };
    }
    if (next.frameStyle && typeof next.frameStyle === 'object') {
      const fs = { ...next.frameStyle };
      const avg = (conv.sx + conv.sy) / 2;
      if (isNum(fs.borderWidth)) fs.borderWidth = fs.borderWidth * avg;
      if (isNum(fs.borderRadius)) fs.borderRadius = fs.borderRadius * avg;
      if (isNum(fs.shadowBlur)) fs.shadowBlur = fs.shadowBlur * avg;
      if (isNum(fs.shadowOffsetX)) fs.shadowOffsetX = fs.shadowOffsetX * conv.sx;
      if (isNum(fs.shadowOffsetY)) fs.shadowOffsetY = fs.shadowOffsetY * conv.sy;
      next.frameStyle = fs;
    }
  }
}

/**
 * 変換器を作る。同サイズ・不正なサイズでは null (変換不要/不可)。
 * convertClip(clip, clipIds) は変換済みコピーを返し、対象外は元の
 * オブジェクトをそのまま返す。チャンク分割実行でも全体の ID 集合を
 * 渡せるので、親子判定がスライス境界で化けない。
 */
export function createStageSizeConverter(fromSize, toSize, opts = {}) {
  const from = normalizeStageSize(fromSize);
  const to = normalizeStageSize(toSize);
  if (!from || !to) return null;
  if (from.width === to.width && from.height === to.height) return null;
  const { ax, ay } = anchorFactors(opts.anchor || 'center');
  const mode = opts.mode === 'ratio' ? 'ratio' : 'absolute';
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const conv = {
    mode,
    sx,
    sy,
    x: mode === 'ratio'
      ? (x) => ax * (to.width / 2) + (x - ax * (from.width / 2)) * sx
      : (x) => x + (ax * (to.width - from.width)) / 2,
    y: mode === 'ratio'
      ? (y) => ay * (to.height / 2) + (y - ay * (from.height / 2)) * sy
      : (y) => y + (ay * (to.height - from.height)) / 2,
  };
  return {
    from,
    to,
    mode,
    anchor: opts.anchor || 'center',
    convertClip(clip, clipIds) {
      if (!isStageRootClip(clip, clipIds)) return clip;
      const next = {
        ...clip,
        ...(clip.textStyle ? { textStyle: { ...clip.textStyle } } : {}),
        ...(clip.shapeStyle ? { shapeStyle: { ...clip.shapeStyle } } : {}),
        ...(clip.frameStyle ? { frameStyle: { ...clip.frameStyle } } : {}),
        ...(Array.isArray(clip.keyframes)
          ? { keyframes: clip.keyframes.map((kf) => (kf && typeof kf === 'object' ? { ...kf } : kf)) }
          : {}),
      };
      convertOneClipInPlace(next, conv);
      return next;
    },
  };
}

/** 一括版: clips 全体を変換した新しい配列を返す (入力は壊さない)。 */
export function convertClipsForStageSize(clips, fromSize, toSize, opts = {}) {
  if (!Array.isArray(clips)) return [];
  const converter = createStageSizeConverter(fromSize, toSize, opts);
  if (!converter) return clips.slice();
  const ids = new Set(clips.map((c) => c?.id).filter(Boolean));
  return clips.map((clip) => converter.convertClip(clip, ids));
}
