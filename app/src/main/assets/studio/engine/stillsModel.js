/**
 * stillsModel.js — 静止画（サムネイル／壁紙）作成ビューのデータモデルと幾何計算。
 *
 * v6.20.36: スタジオ内に静止画を組み立てる専用ビューを追加した。静止画は
 * タイムラインには載らない静的レイヤーの集まりで、プロジェクトJSONの
 * トップレベル `stills` 配列に保存される（projectArchive.js が
 * buildProjectPayload / importProjectZip / applyProjectOrPatchJson で
 * 受け渡し、autoSaveDb.js がスナップショットに含める）。
 *
 * このモジュールは DOM に一切触らない純粋関数のみで構成し、単体テスト
 * （tests/stills.test.mjs）から直接検証できるようにしてある。描画は
 * stillsRender.js、UI は stillImageModal.js が担当する。
 *
 * v7.0.19: テキストレイヤーに自動折り返し（wrap）と自動縮小（autoFit）
 * を追加した。どちらも新しい任意フラグで、無いデータ（既存プロジェクト）
 * では従来描画と一致する（planTextLayout がそのまま返す）。あわせて
 * 差分パッチの stills マージ（mergeStillsForPatch）を追加した。
 *
 * 座標系: レイヤーの x / y は「キャンバス座標（実ピクセル）での中心位置」、
 * width / height はボックスの大きさ、rotation は度（時計回りが正、
 * キャンバスの回転方向と一致）。layers 配列は index 0 が最背面。
 */

// ---------------------------------------------------------------------------
// サイズのプリセットと制限
// ---------------------------------------------------------------------------

// 根拠: スマホ Safari / モバイルGPU のキャンバス・テクスチャ上限は
// 一辺 4096px が事実上の安全圏（それ以上は書き出しキャンバスの確保に
// 失敗しうる）。下限 16px は幾何計算が退化しないための床。
export const STILL_MIN_SIZE = 16;
export const STILL_MAX_SIZE = 4096;

export const STILL_SIZE_PRESETS = [
  { id: 'youtube', label: 'YouTubeサムネイル', width: 1280, height: 720 },
  { id: 'x-post', label: 'X投稿', width: 1600, height: 900 },
  { id: 'vertical', label: '縦', width: 1080, height: 1920 },
  { id: 'square', label: '正方形', width: 1080, height: 1080 },
  { id: 'pc-wall', label: 'PC壁紙', width: 1920, height: 1080 },
  { id: 'phone-wall', label: 'スマホ壁紙', width: 1080, height: 2400 },
];

export const STILL_LAYER_TYPES = ['image', 'frame', 'text', 'shape'];
export const STILL_IMAGE_FITS = ['contain', 'cover', 'stretch'];
export const STILL_FONT_KEYS = ['sans', 'serif', 'rounded', 'mono'];

// ---------------------------------------------------------------------------
// 小物
// ---------------------------------------------------------------------------

let stillIdCounter = 0;
export function createStillId(prefix = 'still') {
  stillIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${stillIdCounter.toString(36)}${Math.floor(
    Math.random() * 1296
  ).toString(36)}`;
}

function num(value, fallback, min = -Infinity, max = Infinity) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function colorOrNull(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function colorOr(value, fallback) {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export function clampStillSize(value, fallback = 1280) {
  return Math.round(num(value, fallback, STILL_MIN_SIZE, STILL_MAX_SIZE));
}

// ---------------------------------------------------------------------------
// 正規化（保存・読込の境界で必ず通す。未知フィールドは落とし、壊れた値は
// 既定値へ倒す。参照だけの浅いコピーではなく常に新しいオブジェクトを返す）
// ---------------------------------------------------------------------------

export function normalizeStillBackground(raw) {
  const bg = raw && typeof raw === 'object' ? raw : {};
  const type = ['color', 'gradient', 'image'].includes(bg.type) ? bg.type : 'color';
  return {
    type,
    color: colorOr(bg.color, '#18181b'),
    color2: colorOr(bg.color2, '#3f3f46'),
    angle: num(bg.angle, 90, 0, 360),
    assetId: typeof bg.assetId === 'string' && bg.assetId ? bg.assetId : null,
  };
}

export function normalizeStillLayer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = STILL_LAYER_TYPES.includes(raw.type) ? raw.type : null;
  if (!type) return null;
  const layer = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createStillId('layer'),
    type,
    name: str(raw.name, ''),
    visible: raw.visible !== false,
    opacity: num(raw.opacity, 1, 0, 1),
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    width: Math.max(1, num(raw.width, 100)),
    height: Math.max(1, num(raw.height, 100)),
    rotation: num(raw.rotation, 0),
  };
  if (type === 'image') {
    layer.assetId = typeof raw.assetId === 'string' && raw.assetId ? raw.assetId : null;
    layer.fit = STILL_IMAGE_FITS.includes(raw.fit) ? raw.fit : 'contain';
  } else if (type === 'frame') {
    layer.borderWidth = num(raw.borderWidth, 6, 0, 200);
    layer.borderColor = colorOr(raw.borderColor, '#111111');
    layer.fillColor = colorOrNull(raw.fillColor);
    layer.childAssetId =
      typeof raw.childAssetId === 'string' && raw.childAssetId ? raw.childAssetId : null;
    layer.childScale = num(raw.childScale, 1, 0.1, 10);
    layer.childPanX = num(raw.childPanX, 0);
    layer.childPanY = num(raw.childPanY, 0);
  } else if (type === 'text') {
    layer.text = str(raw.text, '');
    layer.font = STILL_FONT_KEYS.includes(raw.font) ? raw.font : 'sans';
    layer.fontSize = num(raw.fontSize, 64, 4, 1000);
    layer.fontWeight = Math.round(num(raw.fontWeight, 800, 100, 900));
    layer.color = colorOr(raw.color, '#ffffff');
    layer.align = ['left', 'center', 'right'].includes(raw.align) ? raw.align : 'center';
    layer.lineHeight = num(raw.lineHeight, 1.25, 0.8, 3);
    layer.strokeWidth = num(raw.strokeWidth, 0, 0, 100);
    layer.strokeColor = colorOr(raw.strokeColor, '#000000');
    // v7.0.19: 任意フラグ。未指定（既存データ）は false＝従来描画。
    layer.wrap = raw.wrap === true;
    layer.autoFit = raw.autoFit === true;
  } else if (type === 'shape') {
    layer.shape = raw.shape === 'ellipse' ? 'ellipse' : 'rect';
    layer.fillColor = colorOrNull(raw.fillColor);
    layer.borderWidth = num(raw.borderWidth, 0, 0, 200);
    layer.borderColor = colorOr(raw.borderColor, '#ffffff');
  }
  return layer;
}

export function normalizeStill(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const layers = Array.isArray(raw.layers)
    ? raw.layers.map(normalizeStillLayer).filter(Boolean)
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createStillId('still'),
    name: str(raw.name, '') || '無題のサムネイル',
    width: clampStillSize(raw.width, 1280),
    height: clampStillSize(raw.height, 720),
    background: normalizeStillBackground(raw.background),
    layers,
  };
}

export function normalizeStills(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const still = normalizeStill(raw);
    if (!still) continue;
    if (seen.has(still.id)) still.id = createStillId('still');
    seen.add(still.id);
    out.push(still);
  }
  return out;
}

export function cloneStills(list) {
  return normalizeStills(JSON.parse(JSON.stringify(Array.isArray(list) ? list : [])));
}

// ---------------------------------------------------------------------------
// 素材参照（v6.20.38）
// ---------------------------------------------------------------------------

/**
 * 静止画が参照するデッキ素材IDの集合。背景画像・画像レイヤー・コマ枠の
 * 中画像の3種。非表示レイヤーや、背景タイプが単色／グラデーションでも
 * assetId が残っている（画像へ戻せば再び使う）参照も「使用中」とみなす:
 * 未使用削除や区間切り出しの剪定で静止画だけが使う素材を落とさないため。
 */
export function collectStillAssetIds(stills) {
  const ids = new Set();
  for (const still of normalizeStills(stills)) {
    if (still.background?.assetId) ids.add(String(still.background.assetId));
    for (const layer of still.layers) {
      if (layer.type === 'image' && layer.assetId) ids.add(String(layer.assetId));
      if (layer.type === 'frame' && layer.childAssetId) ids.add(String(layer.childAssetId));
    }
  }
  return ids;
}

/**
 * 利用可能な素材IDの集合に無い参照だけを安全に外した静止画を返す。
 * 背景画像が無ければ単色へ倒し、画像レイヤーは削除、コマ枠は中身だけ
 * 外す。assetId が null の画像レイヤー（未配置の置き場）は宙吊りでは
 * ないので残す。参照先がそもそもデッキに無い壊れた静止画を持ち込んだ
 * 場合（区間切り出し等）に、壊れた参照をそのまま書き出さないため。
 */
export function pruneStillsToAssets(stills, availableAssetIds) {
  const available = new Set([...(availableAssetIds || [])].map(String));
  return normalizeStills(stills).map((still) => {
    const bg = still.background;
    const background =
      bg?.assetId && !available.has(String(bg.assetId))
        ? { ...bg, type: bg.type === 'image' ? 'color' : bg.type, assetId: null }
        : bg;
    const layers = still.layers
      .filter(
        (l) => l.type !== 'image' || !l.assetId || available.has(String(l.assetId))
      )
      .map((l) =>
        l.type === 'frame' && l.childAssetId && !available.has(String(l.childAssetId))
          ? { ...l, childAssetId: null }
          : l
      );
    return { ...still, background, layers };
  });
}

// ---------------------------------------------------------------------------
// 静止画そのものの生成・サイズ変更
// ---------------------------------------------------------------------------

export function createStill({ name = '', width = 1280, height = 720 } = {}) {
  return {
    id: createStillId('still'),
    name: name || '無題のサムネイル',
    width: clampStillSize(width, 1280),
    height: clampStillSize(height, 720),
    background: { type: 'color', color: '#18181b', color2: '#3f3f46', angle: 90, assetId: null },
    layers: [],
  };
}

/**
 * キャンバスサイズ変更。レイヤーは比率で追従する（座標・大きさを
 * x/y それぞれの比率で拡縮し、フォントサイズは平均比率、枠線は小さい方
 * の比率）。絶対座標のままにすると縦横比の違うプリセットへ切り替えた
 * 瞬間に大半のレイヤーが画面外へ出てしまうため、比率追従を選んだ。
 */
export function resizeStill(still, width, height) {
  const next = normalizeStill(still);
  if (!next) return null;
  const w = clampStillSize(width, next.width);
  const h = clampStillSize(height, next.height);
  const sx = w / next.width;
  const sy = h / next.height;
  const sAvg = (sx + sy) / 2;
  const sMin = Math.min(sx, sy);
  next.width = w;
  next.height = h;
  next.layers = next.layers.map((layer) => {
    const out = {
      ...layer,
      x: layer.x * sx,
      y: layer.y * sy,
      width: Math.max(1, layer.width * sx),
      height: Math.max(1, layer.height * sy),
    };
    if (layer.type === 'text') out.fontSize = Math.max(4, layer.fontSize * sAvg);
    if (layer.type === 'frame' || layer.type === 'shape') {
      out.borderWidth = layer.borderWidth * sMin;
    }
    if (layer.type === 'frame') {
      out.childPanX = layer.childPanX * sx;
      out.childPanY = layer.childPanY * sy;
    }
    return out;
  });
  return next;
}

// ---------------------------------------------------------------------------
// レイヤー生成（キャンバス中央に、収まりの良い初期サイズで置く）
// ---------------------------------------------------------------------------

export function createImageLayer(still, asset, srcW = 0, srcH = 0) {
  const w = still?.width || 1280;
  const h = still?.height || 720;
  let lw = w * 0.5;
  let lh = h * 0.5;
  if (srcW > 0 && srcH > 0) {
    // 素材の縦横比を保ったまま、キャンバスの半分程度に収める
    const s = Math.min(lw / srcW, lh / srcH);
    lw = Math.max(20, Math.round(srcW * s));
    lh = Math.max(20, Math.round(srcH * s));
  }
  return {
    id: createStillId('layer'),
    type: 'image',
    name: asset?.name || '',
    visible: true,
    opacity: 1,
    x: w / 2,
    y: h / 2,
    width: lw,
    height: lh,
    rotation: 0,
    assetId: asset?.id || null,
    fit: 'contain',
  };
}

export function createFrameLayer(still) {
  const w = still?.width || 1280;
  const h = still?.height || 720;
  return {
    id: createStillId('layer'),
    type: 'frame',
    name: '',
    visible: true,
    opacity: 1,
    x: w / 2,
    y: h / 2,
    width: Math.round(w * 0.45),
    height: Math.round(h * 0.6),
    rotation: 0,
    borderWidth: Math.max(2, Math.round(Math.min(w, h) * 0.012)),
    borderColor: '#111111',
    fillColor: '#ffffff',
    childAssetId: null,
    childScale: 1,
    childPanX: 0,
    childPanY: 0,
  };
}

export function createTextLayer(still) {
  const w = still?.width || 1280;
  const h = still?.height || 720;
  return {
    id: createStillId('layer'),
    type: 'text',
    name: '',
    visible: true,
    opacity: 1,
    x: w / 2,
    y: h / 2,
    width: Math.round(w * 0.7),
    height: Math.round(h * 0.18),
    rotation: 0,
    text: 'テキスト',
    font: 'sans',
    fontSize: Math.max(16, Math.round(h * 0.09)),
    fontWeight: 800,
    color: '#ffffff',
    align: 'center',
    lineHeight: 1.25,
    strokeWidth: 0,
    strokeColor: '#000000',
    // v7.0.19: 新規作成する文字は折り返し・自動縮小を最初からONにする
    // （既存データの読み込みでは未指定＝OFFのままで、見た目は変わらない）。
    wrap: true,
    autoFit: true,
  };
}

export function createShapeLayer(still, shape = 'rect') {
  const w = still?.width || 1280;
  const h = still?.height || 720;
  return {
    id: createStillId('layer'),
    type: 'shape',
    name: '',
    visible: true,
    opacity: 1,
    x: w / 2,
    y: h / 2,
    width: Math.round(w * 0.3),
    height: Math.round(h * 0.3),
    rotation: 0,
    shape: shape === 'ellipse' ? 'ellipse' : 'rect',
    fillColor: '#f43f5e',
    borderWidth: 0,
    borderColor: '#ffffff',
  };
}

// ---------------------------------------------------------------------------
// レイヤー CRUD（すべて新しい配列／オブジェクトを返すイミュータブル操作）
// ---------------------------------------------------------------------------

function mapStill(stills, stillId, fn) {
  return (stills || []).map((s) => (s.id === stillId ? fn(s) : s));
}

export function addStillLayer(stills, stillId, layer) {
  return mapStill(stills, stillId, (s) => ({ ...s, layers: [...s.layers, layer] }));
}

export function updateStillLayer(stills, stillId, layerId, patch) {
  return mapStill(stills, stillId, (s) => ({
    ...s,
    layers: s.layers.map((l) => (l.id === layerId ? normalizeStillLayer({ ...l, ...patch, id: l.id, type: l.type }) : l)),
  }));
}

export function removeStillLayer(stills, stillId, layerId) {
  return mapStill(stills, stillId, (s) => ({
    ...s,
    layers: s.layers.filter((l) => l.id !== layerId),
  }));
}

export function duplicateStillLayer(stills, stillId, layerId) {
  let newId = null;
  const next = mapStill(stills, stillId, (s) => {
    const idx = s.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return s;
    const copy = JSON.parse(JSON.stringify(s.layers[idx]));
    copy.id = createStillId('layer');
    newId = copy.id;
    copy.x += 24;
    copy.y += 24;
    const layers = [...s.layers];
    layers.splice(idx + 1, 0, copy);
    return { ...s, layers };
  });
  return { stills: next, newLayerId: newId };
}

/** dir=+1 で前面へ（配列の後ろへ）、-1 で背面へ。実際に動いたかを返す。 */
export function moveStillLayerOrder(stills, stillId, layerId, dir) {
  let moved = false;
  const next = mapStill(stills, stillId, (s) => {
    const idx = s.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return s;
    const target = idx + (dir > 0 ? 1 : -1);
    if (target < 0 || target >= s.layers.length) return s;
    moved = true;
    const layers = [...s.layers];
    const [item] = layers.splice(idx, 1);
    layers.splice(target, 0, item);
    return { ...s, layers };
  });
  return { stills: next, moved };
}

export function updateStill(stills, stillId, patch) {
  return mapStill(stills, stillId, (s) => normalizeStill({ ...s, ...patch, id: s.id }));
}

export function duplicateStill(stills, stillId) {
  const src = (stills || []).find((s) => s.id === stillId);
  if (!src) return { stills: stills || [], newStillId: null };
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = createStillId('still');
  copy.name = `${src.name} のコピー`;
  copy.layers = copy.layers.map((l) => ({ ...l, id: createStillId('layer') }));
  const idx = stills.findIndex((s) => s.id === stillId);
  const next = [...stills];
  next.splice(idx + 1, 0, copy);
  return { stills: next, newStillId: copy.id };
}

export function removeStill(stills, stillId) {
  return (stills || []).filter((s) => s.id !== stillId);
}

// ---------------------------------------------------------------------------
// 差分パッチの stills マージ（v7.0.19）
// ---------------------------------------------------------------------------

/**
 * パッチの `stillsMode: "merge"` 用。既存の静止画をそのまま保持し、
 * 取り込み側からは ID が重ならないものだけを末尾へ追加する。同IDは
 * 既存優先でスキップする（スタジオで手作りした静止画を、サンプル
 * パッチ等の再適用で上書き・重複させないための保護）。全置換が要る
 * 場合は stillsMode を付けない（従来動作）こと。
 */
export function mergeStillsForPatch(existingStills, incomingStills) {
  const base = normalizeStills(existingStills);
  const seen = new Set(base.map((s) => s.id));
  const added = [];
  let skippedCount = 0;
  for (const still of normalizeStills(incomingStills)) {
    if (seen.has(still.id)) {
      skippedCount += 1;
      continue;
    }
    seen.add(still.id);
    added.push(still);
  }
  return { stills: [...base, ...added], addedCount: added.length, skippedCount };
}

// ---------------------------------------------------------------------------
// テキストレイヤーのレイアウト計画（v7.0.19: 自動折り返し・自動縮小）
// ---------------------------------------------------------------------------

/**
 * 自動縮小の下限フォントサイズ。ここまでで収まらなければ、その大きさ
 * のままはみ出して描く（際限なく小さくするより、下限で止める方が
 * サムネイルの実務では安全なため）。layer.fontSize の正規化下限（4）
 * より上に置いている。
 */
export const TEXT_AUTOFIT_MIN_FONT_SIZE = 8;

// 行頭に来てはいけない文字（句読点・閉じ括弧類）。折り返し位置がこの
// 文字の直前になったら、その文字は前の行へぶら下げる（日本語組版の
// 行頭禁則の最小限の実装）。
const TEXT_NO_LINE_START = '、。，．・：；！？ー…‥）】］〉》」』';

function isWrapBreakAfter(ch) {
  return ch === ' ' || ch === '　' || '、。，．・：；！？'.includes(ch);
}

/**
 * 改行を含まない1行を、maxWidth に収まる行の配列へ折り返す。
 * measure(text, fontSize) はそのフォントサイズでの描画幅を返す関数
 * （描画側は ctx.measureText、テストは決定的なフェイクを渡す）。
 * 区切りは、収まる範囲の後方にある空白・句読点の直後を優先し、
 * 無ければ収まる最長位置で割る（長い英単語もここで割れる）。
 */
export function wrapTextLine(line, maxWidth, fontSize, measure) {
  const s = String(line ?? '');
  if (!s) return [''];
  const limit = Math.max(1, Number(maxWidth) || 1);
  if (measure(s, fontSize) <= limit) return [s];
  const out = [];
  let rest = s;
  while (rest.length > 0 && measure(rest, fontSize) > limit) {
    // 二分探索で「収まる最長プレフィックス」の長さを探す
    let lo = 1;
    let hi = rest.length;
    let fit = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (measure(rest.slice(0, mid), fontSize) <= limit) {
        fit = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    let cut = fit;
    // 収まる範囲の後半にある区切り（空白・句読点の直後）を優先する
    for (let i = fit; i >= Math.max(1, Math.floor(fit * 0.5)); i--) {
      if (isWrapBreakAfter(rest[i - 1])) {
        cut = i;
        break;
      }
    }
    // 行頭禁則：次の行の先頭が禁則文字なら、この行へぶら下げる
    while (cut < rest.length && TEXT_NO_LINE_START.includes(rest[cut])) cut += 1;
    out.push(rest.slice(0, cut).replace(/[\s　]+$/u, ''));
    rest = rest.slice(cut).replace(/^[\s　]+/u, '');
  }
  if (rest.length > 0 || out.length === 0) out.push(rest);
  return out;
}

/** テキスト全体（\n 区切り）をレイヤー幅で折り返した行配列を返す。 */
export function wrapTextLines(text, maxWidth, fontSize, measure) {
  return String(text ?? '')
    .split('\n')
    .flatMap((l) => wrapTextLine(l, maxWidth, fontSize, measure));
}

/**
 * テキストレイヤーの描画計画 { fontSize, lines } を返す。
 * - wrap / autoFit が両方とも OFF（既存データ含む）なら、従来描画と
 *   完全に一致する計画（fontSize はそのまま、lines は \n 分割のみ）。
 * - wrap が ON なら各行をレイヤー幅で折り返す。
 * - autoFit が ON なら、全行が幅に収まり、かつ行全体の高さ
 *   （行数 × fontSize × lineHeight）がレイヤーの高さに収まるまで、
 *   フォントを段階的に（×0.9）縮める。下限は
 *   TEXT_AUTOFIT_MIN_FONT_SIZE で、下限でも収まらなければそのまま返す。
 */
export function planTextLayout(layer, measure) {
  const baseFontSize = Math.max(4, Number(layer?.fontSize) || 64);
  const rawLines = String(layer?.text ?? '').split('\n');
  const wrap = layer?.wrap === true;
  const autoFit = layer?.autoFit === true;
  if (!wrap && !autoFit) return { fontSize: baseFontSize, lines: rawLines };
  const boxW = Math.max(1, Number(layer?.width) || 1);
  const boxH = Math.max(1, Number(layer?.height) || 1);
  const lineHeight = Number(layer?.lineHeight) || 1.25;
  const layout = (fs) =>
    wrap ? rawLines.flatMap((l) => wrapTextLine(l, boxW, fs, measure)) : rawLines;
  let fontSize = baseFontSize;
  let lines = layout(fontSize);
  if (autoFit) {
    const fits = (fs, ls) =>
      ls.every((l) => measure(l, fs) <= boxW) && ls.length * fs * lineHeight <= boxH;
    let guard = 0;
    while (!fits(fontSize, lines) && fontSize > TEXT_AUTOFIT_MIN_FONT_SIZE && guard < 100) {
      guard += 1;
      fontSize = Math.max(TEXT_AUTOFIT_MIN_FONT_SIZE, Math.floor(fontSize * 0.9));
      lines = layout(fontSize);
    }
  }
  return { fontSize, lines };
}

// ---------------------------------------------------------------------------
// 幾何計算
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;

export function rotatePoint(px, py, cx, cy, deg) {
  const rad = (Number(deg) || 0) * DEG;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** レイヤーの4隅（左上・右上・右下・左下の順、回転適用後、キャンバス座標）。 */
export function layerCorners(layer) {
  const hw = layer.width / 2;
  const hh = layer.height / 2;
  const local = [
    { x: layer.x - hw, y: layer.y - hh },
    { x: layer.x + hw, y: layer.y - hh },
    { x: layer.x + hw, y: layer.y + hh },
    { x: layer.x - hw, y: layer.y + hh },
  ];
  if (!layer.rotation) return local;
  return local.map((p) => rotatePoint(p.x, p.y, layer.x, layer.y, layer.rotation));
}

/** 回転ハンドルの位置（上辺中央から外側へ handleDist だけ離した点）。 */
export function layerRotateHandle(layer, handleDist = 28) {
  const top = { x: layer.x, y: layer.y - layer.height / 2 - handleDist };
  if (!layer.rotation) return top;
  return rotatePoint(top.x, top.y, layer.x, layer.y, layer.rotation);
}

/** 点がレイヤーのボックス内にあるか（回転を戻して判定）。 */
export function pointInLayer(layer, px, py) {
  const p = layer.rotation
    ? rotatePoint(px, py, layer.x, layer.y, -layer.rotation)
    : { x: px, y: py };
  return (
    Math.abs(p.x - layer.x) <= layer.width / 2 && Math.abs(p.y - layer.y) <= layer.height / 2
  );
}

/** 前面（配列の後ろ）から順に当たり判定し、最初に当たったレイヤーを返す。 */
export function hitTestLayers(layers, px, py) {
  const list = Array.isArray(layers) ? layers : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const layer = list[i];
    if (!layer || layer.visible === false) continue;
    if (pointInLayer(layer, px, py)) return layer;
  }
  return null;
}

/**
 * fit の描画矩形。ボックス（左上原点 bw×bh）の中に srcW×srcH を置くときの
 * 描画先矩形 {dx, dy, dw, dh}（ボックス左上からの相対座標）を返す。
 * - contain: 全体が入る最大サイズ（余白は中央寄せ）
 * - cover: ボックスを埋める最小サイズ（はみ出しは中央で切れる）
 * - stretch: ボックスそのもの
 */
export function fitRect(srcW, srcH, bw, bh, fit) {
  const sw = Math.max(1, Number(srcW) || 1);
  const sh = Math.max(1, Number(srcH) || 1);
  const w = Math.max(0, Number(bw) || 0);
  const h = Math.max(0, Number(bh) || 0);
  if (fit === 'stretch') return { dx: 0, dy: 0, dw: w, dh: h };
  const scale =
    fit === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  return { dx: (w - dw) / 2, dy: (h - dh) / 2, dw, dh };
}

/**
 * コマ枠の内側画像（cover 前提）の描画矩形。cover の中央配置を基準に、
 * childScale で拡大縮小（中心基準）し、childPan でずらす。
 * 戻り値はボックス左上からの相対座標。クリップは呼び出し側が行う。
 */
export function frameChildRect(srcW, srcH, bw, bh, childScale = 1, panX = 0, panY = 0) {
  const base = fitRect(srcW, srcH, bw, bh, 'cover');
  const scale = Math.max(0.1, Number(childScale) || 1);
  const dw = base.dw * scale;
  const dh = base.dh * scale;
  return {
    dx: (bw - dw) / 2 + (Number(panX) || 0),
    dy: (bh - dh) / 2 + (Number(panY) || 0),
    dw,
    dh,
  };
}

/**
 * コーナーハンドルのドラッグによるリサイズ。corner は 0..3
 * （layerCorners と同じ順: 左上・右上・右下・左下）。対角のコーナーが
 * キャンバス座標上で固定されるよう中心を補正する。keepAspect のときは
 * 元の縦横比を保ち、ドラッグ量の大きい軸に合わせる。
 * 最小サイズは 8px（フォント等の退化防止ではなくボックスの床）。
 */
export const STILL_LAYER_MIN_SIZE = 8;

export function resizeLayerByCorner(layer, corner, px, py, { keepAspect = false } = {}) {
  const rot = Number(layer.rotation) || 0;
  // ポインタをレイヤーのローカル（無回転）座標へ
  const p = rot ? rotatePoint(px, py, layer.x, layer.y, -rot) : { x: px, y: py };
  const corners = layerCorners({ ...layer, rotation: 0 });
  const fixed = corners[(corner + 2) % 4]; // 対角
  let w = Math.abs(p.x - fixed.x);
  let h = Math.abs(p.y - fixed.y);
  if (keepAspect && layer.width > 0 && layer.height > 0) {
    const ratio = layer.width / layer.height;
    if (w / Math.max(1, h) > ratio) h = w / ratio;
    else w = h * ratio;
  }
  w = Math.max(STILL_LAYER_MIN_SIZE, w);
  h = Math.max(STILL_LAYER_MIN_SIZE, h);
  // 新しい中心（ローカル）: 固定コーナーからドラッグ方向へ w/h の半分
  const dirX = corner === 0 || corner === 3 ? -1 : 1;
  const dirY = corner === 0 || corner === 1 ? -1 : 1;
  const localCenter = { x: fixed.x + (dirX * w) / 2, y: fixed.y + (dirY * h) / 2 };
  const center = rot
    ? rotatePoint(localCenter.x, localCenter.y, layer.x, layer.y, rot)
    : localCenter;
  // 回転がある場合、中心の回転基準は旧中心。rotatePoint は旧中心まわりで
  // ローカル中心を戻すが、厳密には「固定コーナーの世界座標が不変」に
  // なるよう平行移動で補正する。
  let cx = center.x;
  let cy = center.y;
  if (rot) {
    const moved = layerCorners({ ...layer, x: cx, y: cy, width: w, height: h })[(corner + 2) % 4];
    const origFixed = layerCorners(layer)[(corner + 2) % 4];
    cx += origFixed.x - moved.x;
    cy += origFixed.y - moved.y;
  }
  return { ...layer, x: cx, y: cy, width: w, height: h };
}

/** ドラッグ移動（中心を dx, dy だけ動かす）。 */
export function moveLayer(layer, dx, dy) {
  return { ...layer, x: layer.x + dx, y: layer.y + dy };
}

/** 回転ハンドルのドラッグ: 中心からポインタへの角度に snapDeg 単位で丸める。 */
export function rotationFromPointer(layer, px, py, snapDeg = 0) {
  const deg = Math.atan2(py - layer.y, px - layer.x) / DEG + 90;
  let norm = ((deg % 360) + 360) % 360;
  if (norm > 180) norm -= 360;
  if (snapDeg > 0) norm = Math.round(norm / snapDeg) * snapDeg;
  return norm;
}

// ---------------------------------------------------------------------------
// 書き出し寸法
// ---------------------------------------------------------------------------

/**
 * 書き出しキャンバスの実寸。プレビュー倍率に一切依存せず、静止画の
 * 設定（width × height）そのものを返す。テストでこの純関数を検証する
 * ことで「設定解像度ぴったり」を担保する。
 */
export function stillExportSize(still) {
  return {
    width: clampStillSize(still?.width, 1280),
    height: clampStillSize(still?.height, 720),
  };
}

/** プレビュー表示倍率: 表示領域に収まり、かつ実寸を超えない（拡大しない）。 */
export function stillPreviewScale(still, maxW, maxH) {
  const w = Math.max(1, Number(still?.width) || 1280);
  const h = Math.max(1, Number(still?.height) || 720);
  const s = Math.min(1, (Number(maxW) || w) / w, (Number(maxH) || h) / h);
  return Math.max(0.02, s);
}
