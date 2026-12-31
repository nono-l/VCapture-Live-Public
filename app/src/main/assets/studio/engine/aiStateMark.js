/**
 * v8.1.10: AI確認用動画と引き継ぎテキストに焼き込む「状態の印」。
 *
 * どのプロジェクトのどの状態から書き出したかを、動画のフレームと
 * 引き継ぎテキストの両方から読めるようにする。両者は app.js が同じ
 * state から1回だけ作った印のオブジェクトを受け取って表示するため、
 * 同じ状態から書き出した動画とテキストは必ず同じ印になる。
 *
 * - hash: 状態ハッシュ（FNV-1a 32bit・16進8桁）。クリップ全件（キーを
 *   並べ替えた JSON）・bpm・beatOffset・ステージ寸法・背景色・
 *   プロジェクト定義エフェクトセット・音源名と長さ・素材の id/名前/種別
 *   から作る。選択状態・再生位置・書き出し設定・保存日時は含めない
 *   （同じ編集状態なら何度書き出しても同じ値）。
 * - clipCount: クリップ総数（範囲やグループで絞る前の全件）。
 * - fileName: 最後に開いたプロジェクトのファイル名（記録があるときだけ）。
 * - projectName: 保存名のベース（fileNameBase）。
 * - lastPatch: 最後に適用したAIパッチ（aiEditHistory の最新件）の
 *   日時・要約（トップレベル aiComment）・読込元。
 *
 * 純粋モジュール（DOM・React・他モジュールへの依存なし）。
 */

export const AI_STATE_MARK_VERSION = 1;

function isPlainObject(v) {
  if (!v || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** キーを並べ替えた JSON（関数・undefined・プレーンでないオブジェクトは落とす） */
export function stableStringify(value) {
  const seen = new WeakSet();
  const walk = (v) => {
    if (v === null) return 'null';
    const t = typeof v;
    if (t === 'number') return Number.isFinite(v) ? JSON.stringify(v) : 'null';
    if (t === 'string' || t === 'boolean') return JSON.stringify(v);
    if (t === 'undefined' || t === 'function' || t === 'symbol' || t === 'bigint') return undefined;
    if (Array.isArray(v)) {
      if (seen.has(v)) return 'null';
      seen.add(v);
      const out = v.map((x) => {
        const s = walk(x);
        return s === undefined ? 'null' : s;
      });
      seen.delete(v);
      return `[${out.join(',')}]`;
    }
    if (!isPlainObject(v)) return undefined; // canvas・Blob・画像要素などは状態に数えない
    if (seen.has(v)) return 'null';
    seen.add(v);
    const parts = [];
    for (const k of Object.keys(v).sort()) {
      if (k.startsWith('_')) continue; // 内部キャッシュ
      const s = walk(v[k]);
      if (s !== undefined) parts.push(`${JSON.stringify(k)}:${s}`);
    }
    seen.delete(v);
    return `{${parts.join(',')}}`;
  };
  return walk(value) ?? 'null';
}

/** FNV-1a 32bit（UTF-16 コード単位）→ 16進8桁 */
export function fnv1a32Hex(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function summarizeDeck(deckMap) {
  return Object.keys(deckMap || {})
    .sort()
    .map((id) => {
      // 寸法は数えない: 動画・画像は書き出しの直前に遅れて実体化されることがあり、
      // 同じ状態でも書き出しの前後で canvas の有無が変わるため（動画とテキストの印がずれる）。
      const d = deckMap[id] || {};
      return [id, String(d.name || ''), d.isVideo ? 1 : 0, d.isText ? 1 : 0];
    });
}

/** 状態ハッシュ（16進8桁）。同じ編集状態なら常に同じ値。 */
export function computeProjectStateHash({
  clips = [],
  deckMap = {},
  audioData = null,
  bpm = 128,
  beatOffset = 0,
  stageSize = null,
  bgConfig = null,
  effectSets = null,
} = {}) {
  const payload = stableStringify({
    v: AI_STATE_MARK_VERSION,
    clips: Array.isArray(clips) ? clips : [],
    bpm: Number(bpm) || 0,
    beatOffset: Number(beatOffset) || 0,
    stage: stageSize ? [Number(stageSize.width) || 0, Number(stageSize.height) || 0] : null,
    bg: bgConfig ? { c1: bgConfig.c1 || '', c2: bgConfig.c2 || '' } : null,
    effectSets: effectSets && typeof effectSets === 'object' ? effectSets : null,
    audio: audioData ? { name: String(audioData.name || ''), dur: Math.round((Number(audioData.duration) || 0) * 1000) } : null,
    deck: summarizeDeck(deckMap),
  });
  return fnv1a32Hex(payload);
}

function cleanLine(v, max) {
  const s = String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** 最後に開いたファイル名の正規化（パスを落とし、長すぎる名前を切る） */
export function sanitizeLoadedFileName(name) {
  const base = String(name ?? '').split(/[\\/]/).pop();
  return cleanLine(base, 120);
}

/**
 * 状態の印を作る。app.js から1回作り、動画書き出しと引き継ぎテキストへ
 * 同じオブジェクトを渡すこと（片方で作り直すと照合の意味がなくなる）。
 */
export function buildAiStateMark({
  clips = [],
  deckMap = {},
  audioData = null,
  bpm = 128,
  beatOffset = 0,
  stageSize = null,
  bgConfig = null,
  effectSets = null,
  fileNameBase = '',
  loadedFileName = '',
  aiEditHistory = [],
} = {}) {
  const hist = Array.isArray(aiEditHistory) ? aiEditHistory.filter((h) => h && typeof h === 'object') : [];
  const last = hist.length > 0 ? hist[hist.length - 1] : null;
  return {
    v: AI_STATE_MARK_VERSION,
    hash: computeProjectStateHash({ clips, deckMap, audioData, bpm, beatOffset, stageSize, bgConfig, effectSets }),
    clipCount: Array.isArray(clips) ? clips.length : 0,
    editCount: hist.length,
    projectName: cleanLine(fileNameBase, 64),
    fileName: sanitizeLoadedFileName(loadedFileName),
    lastPatch: last
      ? {
          at: cleanLine(last.timestamp, 32),
          summary: cleanLine(last.summary, 120),
          source: cleanLine(last.source, 80),
        }
      : null,
  };
}

/** 正しい形の印か（書き出し側の入力検査用） */
export function isAiStateMark(mark) {
  return Boolean(mark && typeof mark === 'object' && /^[0-9a-f]{8}$/.test(String(mark.hash || '')));
}

/** 動画の帯に焼き込む3行（表示はこの関数の文字列だけを使う） */
export function formatAiStateMarkHudLines(mark) {
  if (!isAiStateMark(mark)) {
    return ['STATE #-------- (状態の印なし)', 'FILE -', 'LAST -'];
  }
  const fileLine = mark.fileName
    ? `FILE ${mark.fileName}`
    : mark.projectName
      ? `NAME ${mark.projectName}`
      : 'FILE (開いたファイルの記録なし)';
  const lastLine = mark.lastPatch
    ? `LAST ${mark.lastPatch.at || '日時不明'} ${mark.lastPatch.summary || '(要約なし)'}`
    : 'LAST (AIパッチ未適用)';
  return [`STATE #${mark.hash}  CLIPS ${mark.clipCount}  EDITS ${mark.editCount}`, fileLine, lastLine];
}

/** 引き継ぎテキスト先頭の印ブロック（Markdown） */
export function formatAiStateMarkTextBlock(mark, { appVersion = '' } = {}) {
  if (!isAiStateMark(mark)) return '';
  const lines = formatAiStateMarkHudLines(mark);
  const last = mark.lastPatch
    ? `${mark.lastPatch.at || '日時不明'}「${mark.lastPatch.summary || '要約なし'}」${mark.lastPatch.source ? `（読込元: ${mark.lastPatch.source}）` : ''}`
    : 'なし（AIパッチはまだ適用されていません）';
  return `### このテキストを書き出した状態の印（確認用動画と照合してください${appVersion ? ` / v${appVersion}` : ''}）
\`\`\`
${lines.join('\n')}
\`\`\`
- 状態ハッシュ: \`#${mark.hash}\` / クリップ数: ${mark.clipCount} / AI編集履歴: ${mark.editCount}件
- 開いたファイル: ${mark.fileName ? `\`${mark.fileName}\`` : '記録なし'}${mark.projectName ? ` / 保存名のベース: \`${mark.projectName}\`` : ''}
- 最後に適用したAIパッチ: ${last}
- **照合の仕方**: 添付のAI確認用動画では、上の帯のいちばん下（STATE で始まる3行）に同じ印が焼き込まれています。動画の \`STATE #…\` とこのテキストの \`#${mark.hash}\` が違う場合、動画とこのテキストは別の状態から書き出されています。修正を始める前にユーザーへ確認してください。
- あなた（AI）が前に渡したZIPやパッチが読み込まれているかは、クリップ数・最後に適用したAIパッチの要約（あなたが書いたトップレベル \`aiComment\`）・開いたファイル名で確かめてください。状態ハッシュはアプリが作る値なので、ZIPの中身からは計算できません。
- 動画の画面構成: 上の帯（時刻・小節・表示中のクリップ・状態の印）と下の帯（音量・波形・版）はステージの外に付いていて、絵を隠しません。ステージは上の帯のすぐ下から始まり、ステージ部分の縦横比と見た目は本番の書き出しと同じです。

`;
}
