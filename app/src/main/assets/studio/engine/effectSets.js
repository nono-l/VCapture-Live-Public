// v8.1.7: 名前付きエフェクトセット（クリップ共通）。
// v8.1.9: エフェクト制作UI向けにレジストリを構造化し、CRUD純関数を追加。
//
// 利用者向けの入口は clip.effectSet: "名前" の1属性だけ。セットは
// 順序付きエフェクト列で、組み込みプリセットとプロジェクト定義
// （project.json トップレベル effectSets）がマージされ、同名は
// プロジェクト定義が勝つ。テキスト・画像・動画クリップで同じ名前空間を
// 共有し、各エフェクト型は適用できるクリップ種別を宣言する。
//
// 順序の意味:
// - 画像・動画では列の順に現在の絵へ1つずつ適用する。例えば
//   [grayscale, outline] は灰色化した絵へ縁取りし、
//   [outline, grayscale] は縁取りの色まで灰色化する。
// - テキストでは letterSpacing / weightBoost が組版と字形を決め、
//   halftone は塗りの中だけに入る。影・二重縁取り・縁取り・塗りは
//   奥からその順で合成される。同じ型が複数あれば後のものが勝つ。
// - 変形（jellyWobble / wave）はクリップローカル時刻の決定的関数。
//   画像・動画では wave も列の位置で適用され、前後の縁取り・影が
//   波打った輪郭へ付くか、縁取りごと波打つかが順序で決まる。
//   テキストでは wave は描かれた文字全体を帯状にずらす。
// - 未知のセット名は警告してセットなしで描く。未知の type と、
//   クリップ種別に合わない type は警告してその1つだけ飛ばす。

export const EFFECT_SET_NAME_MAX = 80;
export const EFFECT_SET_MAX_EFFECTS = 24;

const numParam = (key, label, min, max, defaultValue, step = 1, extra = {}) => ({
  key, label, kind: 'number', min, max, step, default: defaultValue, ...extra,
});
const colorParam = (key, label, defaultValue, extra = {}) => ({
  key, label, kind: 'color', default: defaultValue, ...extra,
});

// v8.1.9: パラメータ定義の単一ソース。検証（normalizeEffectList）・
// エフェクト制作UIの入力欄・ガイドのレジストリ表はすべてここから作る。
// paramsText は従来の表示互換用に定義から生成する（手書きしない）。
const EFFECT_TYPE_DEFS = {
  letterSpacing: {
    label: '字間', group: 'text', kinds: ['text'], description: '字間（配置）',
    fields: [numParam('value', '字間', -20, 60, 0, 1, { unit: 'px' })],
  },
  weightBoost: {
    label: '太らせ', group: 'text', kinds: ['text'], description: '距離場で字を太らせる',
    fields: [numParam('amount', '太らせ量', 0, 100, 0)],
  },
  dilate: {
    label: 'アルファ膨張', group: 'raster', kinds: ['image', 'video'],
    description: 'アルファを膨らませる（color 省略時は縁の色を伸ばす）',
    fields: [
      numParam('amount', '膨張量', 0, 48, 8, 1, { unit: 'px' }),
      colorParam('color', '膨張色（任意）', '', { optional: true }),
    ],
  },
  halftone: {
    label: '網点', group: 'common', kinds: ['text', 'image', 'video'],
    description: '塗り／絵の内側だけにドット格子の暗み',
    fields: [numParam('scale', '網点の間隔', 3, 40, 8, 1, { unit: 'px' })],
  },
  outline: {
    label: '縁取り', group: 'common', kinds: ['text', 'image', 'video'], description: 'マスク外側の縁取り',
    fields: [numParam('width', '太さ', 0, 48, 8, 1, { unit: 'px' }), colorParam('color', '色', '#09090b')],
  },
  outline2: {
    label: '二重縁取り', group: 'common', kinds: ['text', 'image', 'video'], description: '縁取りのさらに外側の二重縁取り',
    fields: [numParam('width', '太さ', 0, 48, 6, 1, { unit: 'px' }), colorParam('color', '色', '#ffffff')],
  },
  shadow: {
    label: 'ハードシャドウ', group: 'common', kinds: ['text', 'image', 'video'], description: 'ぼかさないハードシャドウ',
    fields: [
      numParam('dx', 'ずらし X', -256, 256, 8, 1, { unit: 'px' }),
      numParam('dy', 'ずらし Y', -256, 256, 8, 1, { unit: 'px' }),
      colorParam('color', '色', 'rgba(0,0,0,0.55)'),
    ],
  },
  grayscale: { label: 'グレースケール', group: 'raster', kinds: ['image', 'video'], description: 'グレースケール', fields: [numParam('amount', '強さ', 0, 100, 100)] },
  sepia: { label: 'セピア', group: 'raster', kinds: ['image', 'video'], description: 'セピア', fields: [numParam('amount', '強さ', 0, 100, 100)] },
  invert: { label: '色反転', group: 'raster', kinds: ['image', 'video'], description: '色反転', fields: [numParam('amount', '強さ', 0, 100, 100)] },
  temperature: { label: '色温度', group: 'raster', kinds: ['image', 'video'], description: '色温度', fields: [numParam('amount', '色温度', -100, 100, 40)] },
  vignette: { label: '周辺減光', group: 'raster', kinds: ['image', 'video'], description: '周辺減光', fields: [numParam('amount', '強さ', 0, 100, 60)] },
  pixelate: { label: 'ピクセレート', group: 'raster', kinds: ['image', 'video'], description: 'ピクセレート', fields: [numParam('amount', '粗さ', 0, 40, 8, 1, { unit: 'px' })] },
  glow: { label: 'グロー', group: 'raster', kinds: ['image', 'video'], description: 'グロー', fields: [numParam('amount', '強さ', 0, 100, 60)] },
  posterize: {
    label: '階調削減', group: 'raster', kinds: ['image', 'video'], description: '階調削減',
    fields: [numParam('levels', '階調数', 2, 16, 6, 1, { integer: true, aliases: ['amount'] })],
  },
  grain: { label: 'グレイン', group: 'raster', kinds: ['image', 'video'], description: '決定的グレイン', fields: [numParam('amount', '強さ', 0, 100, 35)] },
  blur: { label: 'ぼかし', group: 'raster', kinds: ['image', 'video'], description: 'ぼかし', fields: [numParam('amount', 'ぼかし量', 0, 40, 6, 1, { unit: 'px' })] },
  silhouette: {
    label: 'シルエット化', group: 'raster', kinds: ['image', 'video'], description: 'シルエット化',
    fields: [
      colorParam('color', '色', '#000000'),
      numParam('strength', '強さ', 0, 100, 100, 1, { aliases: ['amount'] }),
    ],
  },
  jellyWobble: {
    label: 'ゼリー伸縮', group: 'deform', kinds: ['text', 'image', 'video'],
    description: 'ゼリー状の伸縮（scaleX/scaleY 逆位相）',
    fields: [
      numParam('amplitude', '振幅', 0, 40, 12),
      numParam('frequency', '速さ', 0, 8, 1.6, 0.1),
      { key: 'beatSync', label: '拍に同期', kind: 'boolean', default: false, optional: true },
    ],
  },
  wave: {
    label: '波打ち', group: 'deform', kinds: ['text', 'image', 'video'], description: '横帯ごとの正弦波ずれ',
    fields: [
      numParam('amplitude', '振幅', 0, 80, 6, 1, { unit: 'px' }),
      numParam('wavelength', '波長', 16, 800, 90, 1, { unit: 'px' }),
      numParam('speed', '速さ', -4, 4, 1, 0.1),
    ],
  },
};

export const EFFECT_GROUPS = [
  { id: 'text', label: '文字専用' },
  { id: 'common', label: '共通' },
  { id: 'raster', label: '画像・動画' },
  { id: 'deform', label: '変形' },
];

function effectParamsText(fields) {
  return fields.map((f) => {
    if (f.kind === 'number') return `${f.key}: ${f.min}..${f.max}`;
    if (f.kind === 'boolean') return `${f.key}?: boolean`;
    return `${f.key}${f.optional ? '?' : ''}: color`;
  }).join(', ');
}

export const EFFECT_TYPE_REGISTRY = Object.fromEntries(
  Object.entries(EFFECT_TYPE_DEFS).map(([type, def]) => [
    type,
    { ...def, params: effectParamsText(def.fields) },
  ])
);

/** ガイド用のレジストリ表。UI・検証と同じ定義から生成する。 */
export function effectTypeGuideText() {
  const kindText = (kinds) =>
    kinds.length === 3 ? '全種別' : kinds.map((k) => ({ text: 'テキスト', image: '画像', video: '動画' }[k])).join('・');
  return Object.entries(EFFECT_TYPE_REGISTRY)
    .map(([type, def]) => `\`${type}\`（${kindText(def.kinds)}、${def.params}、${def.description}）`)
    .join(' / ');
}

export const EFFECT_TYPES = Object.keys(EFFECT_TYPE_REGISTRY);

export const BUILTIN_EFFECT_SETS = {
  'パチンコフォント化': [
    { type: 'letterSpacing', value: -4 },
    { type: 'weightBoost', amount: 60 },
    { type: 'halftone', scale: 7 },
    { type: 'outline', width: 32, color: '#000000' },
    { type: 'outline2', width: 8, color: '#ffffff' },
    { type: 'shadow', dx: 10, dy: 12, color: '#000000' },
  ],
  '太フチ字幕': [
    { type: 'weightBoost', amount: 40 },
    { type: 'outline', width: 20, color: '#000000' },
    { type: 'outline2', width: 6, color: '#ffffff' },
    { type: 'shadow', dx: 6, dy: 6, color: 'rgba(0,0,0,0.55)' },
  ],
  '網点レトロ': [
    { type: 'letterSpacing', value: 2 },
    { type: 'weightBoost', amount: 25 },
    { type: 'halftone', scale: 7 },
    { type: 'outline', width: 12, color: '#09090b' },
  ],
  'ステッカー化': [
    { type: 'outline', width: 16, color: '#ffffff' },
    { type: 'outline2', width: 5, color: '#111827' },
    { type: 'shadow', dx: 10, dy: 12, color: 'rgba(0,0,0,0.45)' },
  ],
  'ゼリー化': [
    { type: 'jellyWobble', amplitude: 14, frequency: 1.6 },
    { type: 'wave', amplitude: 5, wavelength: 90, speed: 1.2 },
    { type: 'outline', width: 10, color: '#ffffff' },
    { type: 'outline2', width: 4, color: '#111827' },
    { type: 'shadow', dx: 8, dy: 10, color: 'rgba(0,0,0,0.45)' },
  ],
};

const round4 = (v) => Math.round(Number(v) * 10000) / 10000;
const clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return round4(Math.max(min, Math.min(max, n)));
};

export function isEffectColor(value) {
  const raw = String(value || '').trim();
  return (
    /^#[0-9a-fA-F]{3}$/.test(raw) ||
    /^#[0-9a-fA-F]{6}$/.test(raw) ||
    /^#[0-9a-fA-F]{8}$/.test(raw) ||
    /^rgba?\(\s*[0-9.,%\s]+\)$/.test(raw) ||
    raw === 'transparent'
  );
}

const colorOr = (value, fallback) => (isEffectColor(value) ? String(value).trim() : fallback);

export function normalizeEffectSetName(value) {
  return typeof value === 'string' ? value.trim().slice(0, EFFECT_SET_NAME_MAX) : '';
}

/** エフェクト列1つを正規化する。未知 type は警告して飛ばす。 */
export function normalizeEffectList(list, warnings = null, setName = '') {
  if (!Array.isArray(list)) {
    if (warnings && list !== undefined && list !== null) {
      warnings.push(`エフェクトセット「${setName}」はエフェクトの配列である必要があります`);
    }
    return [];
  }
  const out = [];
  for (const raw of list.slice(0, EFFECT_SET_MAX_EFFECTS)) {
    const type = raw && typeof raw === 'object' ? String(raw.type || '') : '';
    const def = EFFECT_TYPE_REGISTRY[type];
    if (!def) {
      if (warnings) {
        warnings.push(
          `エフェクトセット「${setName}」の未知のエフェクト type「${type || '(なし)'}」を飛ばしました`
        );
      }
      continue;
    }
    const fx = { type };
    for (const field of def.fields) {
      let value = raw[field.key];
      if (value === undefined && Array.isArray(field.aliases)) {
        for (const alias of field.aliases) {
          if (raw[alias] !== undefined) { value = raw[alias]; break; }
        }
      }
      if (field.kind === 'number') {
        const n = clampNum(value, field.min, field.max, field.default);
        fx[field.key] = field.integer ? Math.round(n) : n;
      } else if (field.kind === 'color') {
        if (field.optional) {
          if (isEffectColor(value)) fx[field.key] = String(value).trim();
        } else {
          fx[field.key] = colorOr(value, field.default);
        }
      } else if (field.kind === 'boolean') {
        if (value) fx[field.key] = true;
        else if (!field.optional) fx[field.key] = false;
      } else if (field.kind === 'select') {
        fx[field.key] = field.options?.some((o) => o.value === value) ? value : field.default;
      }
    }
    out.push(fx);
  }
  return out;
}

/**
 * プロジェクト定義セット（{ 名前: [effects...] }）を正規化する。
 * 空・不正なら {}（保存時に項目ごと落ち、バイト互換を保つ）。
 */
export function normalizeEffectSets(raw, warnings = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [name, list] of Object.entries(raw)) {
    const key = normalizeEffectSetName(name);
    if (!key || list === null) continue;
    out[key] = normalizeEffectList(list, warnings, key);
  }
  return out;
}

export function listEffectSetNames(projectSets) {
  const project = normalizeEffectSets(projectSets);
  const names = Object.keys(BUILTIN_EFFECT_SETS).map((name) => ({
    name,
    source: Object.prototype.hasOwnProperty.call(project, name) ? 'project' : 'builtin',
  }));
  for (const name of Object.keys(project)) {
    if (!Object.prototype.hasOwnProperty.call(BUILTIN_EFFECT_SETS, name)) {
      names.push({ name, source: 'project' });
    }
  }
  return names;
}

export function effectTypeSupportsKind(type, kind) {
  const entry = EFFECT_TYPE_REGISTRY[type];
  return Boolean(entry && (!kind || entry.kinds.includes(kind)));
}

/**
 * セット名を解決する。プロジェクト定義が同名の組み込みに勝つ。
 * kind を渡すと、その種別に合わない effect を inapplicable へ分けて
 * 警告する（描画側は applicable だけを使う）。
 */
export function resolveEffectSet(name, projectSets, kind = null, warnings = null) {
  const key = normalizeEffectSetName(name);
  const empty = {
    found: false,
    name: key,
    source: null,
    effects: [],
    applicable: [],
    inapplicable: [],
    flat: {},
    warnings: [],
  };
  if (!key) return empty;
  const project = normalizeEffectSets(projectSets);
  const localWarnings = [];
  let effects = null;
  let source = null;
  if (Object.prototype.hasOwnProperty.call(project, key)) {
    effects = project[key];
    source = 'project';
  } else if (Object.prototype.hasOwnProperty.call(BUILTIN_EFFECT_SETS, key)) {
    effects = normalizeEffectList(BUILTIN_EFFECT_SETS[key], localWarnings, key);
    source = 'builtin';
  }
  if (!effects) {
    if (warnings) {
      warnings.push(`エフェクトセット「${key}」が見つかりません。セットなしで描画します`);
    }
    return { ...empty, warnings: localWarnings };
  }

  const applicable = [];
  const inapplicable = [];
  for (const fx of effects) {
    if (effectTypeSupportsKind(fx.type, kind)) {
      applicable.push(fx);
    } else {
      inapplicable.push(fx);
      const msg = `エフェクトセット「${key}」の ${fx.type} は ${kind || 'この'} クリップには適用できないため飛ばしました`;
      localWarnings.push(msg);
      if (warnings) warnings.push(msg);
    }
  }

  // テキスト描画用の内部フラット展開（同じ型は後勝ち）。
  const flat = {};
  for (const fx of applicable) {
    switch (fx.type) {
      case 'letterSpacing':
        flat.letterSpacing = fx.value;
        break;
      case 'weightBoost':
        flat.weightBoost = fx.amount;
        break;
      case 'halftone':
        flat.fillPattern = 'halftone';
        flat.fillPatternScale = fx.scale;
        break;
      case 'outline':
        flat.strokeWidth = fx.width;
        flat.outlineColor = fx.width > 0 ? fx.color : 'transparent';
        break;
      case 'outline2':
        flat.outline2Width = fx.width;
        flat.outline2Color = fx.color;
        break;
      case 'shadow':
        flat.shadowOffsetX = fx.dx;
        flat.shadowOffsetY = fx.dy;
        flat.shadowColor = fx.color;
        break;
      default:
        break;
    }
  }
  return {
    found: true,
    name: key,
    source,
    effects,
    applicable,
    inapplicable,
    flat,
    warnings: localWarnings,
  };
}



// ---------------------------------------------------------------------------
// v8.1.9: エフェクト制作UIのCRUD（純関数）。UIはここを通してだけ
// projectSets / clips を書き換え、テストも同じ経路を固定する。
// ---------------------------------------------------------------------------

export function cloneEffectList(list) {
  return normalizeEffectList(Array.isArray(list) ? list : []).map((fx) => ({ ...fx }));
}

export function createDefaultEffect(type) {
  const def = EFFECT_TYPE_REGISTRY[type];
  if (!def) return null;
  return normalizeEffectList([{ type }])[0] || null;
}

export function uniqueEffectSetName(baseName, projectSets = {}, { includeBuiltins = true } = {}) {
  const project = normalizeEffectSets(projectSets);
  const taken = new Set(Object.keys(project));
  if (includeBuiltins) Object.keys(BUILTIN_EFFECT_SETS).forEach((n) => taken.add(n));
  const base = normalizeEffectSetName(baseName) || '新しいエフェクト';
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = normalizeEffectSetName(`${base} ${i}`);
    if (!taken.has(candidate)) return candidate;
  }
  return normalizeEffectSetName(`${base} ${Date.now()}`);
}

export function countEffectSetReferences(clips, name) {
  const key = normalizeEffectSetName(name);
  if (!key || !Array.isArray(clips)) return 0;
  return clips.filter((clip) => normalizeEffectSetName(clip?.effectSet) === key).length;
}

/**
 * セットを登録する。previousName があり名前が変わった場合は、旧名を
 * 参照するクリップを新名へ追従させる。戻り値の renamedReferences が件数。
 */
export function upsertEffectSet(projectSets, clips, { name, effects, previousName = '' } = {}) {
  const nextName = normalizeEffectSetName(name);
  const prevName = normalizeEffectSetName(previousName);
  const nextSets = normalizeEffectSets(projectSets);
  if (!nextName) return { projectSets: nextSets, clips: Array.isArray(clips) ? clips : [], renamedReferences: 0, name: '' };
  if (prevName && prevName !== nextName) delete nextSets[prevName];
  nextSets[nextName] = cloneEffectList(effects);
  let renamedReferences = 0;
  const nextClips = (Array.isArray(clips) ? clips : []).map((clip) => {
    if (prevName && prevName !== nextName && normalizeEffectSetName(clip?.effectSet) === prevName) {
      renamedReferences++;
      return { ...clip, effectSet: nextName };
    }
    return clip;
  });
  return { projectSets: nextSets, clips: nextClips, renamedReferences, name: nextName };
}

export function duplicateBuiltinEffectSet(projectSets, builtinName) {
  const key = normalizeEffectSetName(builtinName);
  if (!Object.prototype.hasOwnProperty.call(BUILTIN_EFFECT_SETS, key)) {
    return { projectSets: normalizeEffectSets(projectSets), name: '' };
  }
  const name = uniqueEffectSetName(`${key} コピー`, projectSets);
  const nextSets = normalizeEffectSets(projectSets);
  nextSets[name] = cloneEffectList(BUILTIN_EFFECT_SETS[key]);
  return { projectSets: nextSets, name };
}

export function deleteEffectSet(projectSets, clips, name) {
  const key = normalizeEffectSetName(name);
  const nextSets = normalizeEffectSets(projectSets);
  const references = countEffectSetReferences(clips, key);
  if (key) delete nextSets[key];
  // 参照クリップは書き換えない。未知名前として既存の警告＋セットなし描画になる。
  return { projectSets: nextSets, clips: Array.isArray(clips) ? clips : [], references, name: key };
}

export function moveEffectInList(list, index, delta) {
  const next = cloneEffectList(list);
  const from = Math.trunc(Number(index));
  const to = from + Math.trunc(Number(delta) || 0);
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function updateEffectInList(list, index, patch) {
  const next = cloneEffectList(list);
  const i = Math.trunc(Number(index));
  if (i < 0 || i >= next.length) return next;
  next[i] = normalizeEffectList([{ ...next[i], ...(patch || {}), type: next[i].type }])[0] || next[i];
  return next;
}

/**
 * jellyWobble の倍率。クリップローカル時刻 elapsed（秒）だけの決定的関数で、
 * beatSync のときは frequency を「1拍あたりの周期数」として読む。
 */
export function computeJellyWobbleScale(fx, elapsed, bpm = 128) {
  const amplitude = Math.max(0, Math.min(40, Number(fx?.amplitude) || 0)) / 100;
  const frequency = Math.max(0, Math.min(8, Number(fx?.frequency) || 0));
  const t = Math.max(0, Number(elapsed) || 0);
  const cycles = fx?.beatSync
    ? t * (Math.max(1, Number(bpm) || 128) / 60) * frequency
    : t * frequency;
  const s = amplitude * Math.sin(2 * Math.PI * cycles);
  return { scaleX: 1 + s, scaleY: 1 - s * 0.85 };
}

/** wave の横ずれ（px）。y はクリップ中心からの相対座標。 */
export function computeWaveOffset(fx, y, elapsed) {
  const amplitude = Math.max(0, Math.min(80, Number(fx?.amplitude) || 0));
  const wavelength = Math.max(16, Math.min(800, Number(fx?.wavelength) || 90));
  const speed = Math.max(-4, Math.min(4, Number(fx?.speed) || 0));
  const t = Math.max(0, Number(elapsed) || 0);
  return amplitude * Math.sin((2 * Math.PI * y) / wavelength + 2 * Math.PI * speed * t);
}
