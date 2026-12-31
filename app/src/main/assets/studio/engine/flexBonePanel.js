// VERMILION STUDIO — 「しなるボーン」の設定欄（v8.4.0）
// インスペクタ「位置・KF」に出す。計算と描画は flexBone.js、ステージへの描画は renderer.js。
import React, { useEffect, useRef, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { applyEasing, resolveClipAssetId } from './renderer.js?ver=8.4.2';
import { guardDelete } from './deleteGuard.js?ver=8.4.2';
import {
  FLEX_ALT_BLEND,
  FLEX_DEFAULT_BONES,
  FLEX_LAG_DEFAULTS,
  FLEX_MAX_ALT,
  FLEX_MAX_BONES,
  autoFlexRest,
  autoPlaceFlexPoints,
  buildFlexView,
  changeFlexBoneCount,
  evaluateFlexKeys,
  flexAltGeo,
  flexViewBounds,
  flexViewSpine,
  flexJointPositions,
  geoToFlexPoint,
  getFlexRig,
  normalizeFlexBone,
  poseFlexRig,
  renderFlexView,
  solveFlexDrag,
  stampFlexKey,
} from './flexBone.js?ver=8.4.2';

const html = htm.bind(React.createElement);
const VIEW_H = 250; // 見本の高さ（表示px）
const GRAB = 26; // 指でつかめる半径（表示px）

const chip = (on) =>
  `flex-1 py-1.5 px-1 rounded border text-[10px] font-bold ${
    on ? 'bg-lime-700 border-lime-400 text-white' : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:bg-zinc-800'
  }`;
const plain = 'px-2 py-1.5 rounded border text-[10px] font-semibold bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800';

const isImage = (a) => Boolean(a && a.canvas && !a.isVideo && !a.isAudio && !a.isText && a.mediaType !== 'midi' && a.mediaType !== 'video');

// 絵の範囲（回転軸が原点、素材の px）
function imageGeo(clip, canvas) {
  const w = canvas.width;
  const h = canvas.height;
  return { x: -w / 2 - ((Number(clip.anchorX) || 0) / 100) * w, y: -h / 2 - ((Number(clip.anchorY) || 0) / 100) * h, w, h };
}

// 別の絵の範囲。元の絵と同じ倍率で置く（renderer.js の evaluateClipFlex と同じ決まり）
function altPart(alt, asset, deckMap) {
  const other = deckMap[alt.assetId];
  if (!isImage(other)) return null;
  const k = asset.canvas.width / (asset.logicalWidth || asset.canvas.width);
  const geo = flexAltGeo(alt, other.logicalWidth || other.canvas.width, other.logicalHeight || other.canvas.height, k);
  return { rig: getFlexRig(other.canvas, geo, alt.points), asset: other };
}

export function FlexBonePanel({ clip, deckMap = {}, currentTime = 0, updateClip, setCurrentTime }) {
  const [mode, setMode] = useState('bend'); // 'bend' 曲げる | 'place' 骨を置く
  const [detail, setDetail] = useState(false);
  const [failed, setFailed] = useState(false);
  const [altFailed, setAltFailed] = useState(false);
  const [grabs, setGrabs] = useState(0);
  const viewRef = useRef(null);
  const live = useRef({});
  const drag = useRef(null);
  const undoPending = useRef(false);

  const cfg = normalizeFlexBone(clip.flexBone);
  const on = Boolean(cfg?.enabled);
  const asset = deckMap[resolveClipAssetId(clip, currentTime, 0)] || deckMap[clip.assetId];
  const canvas = isImage(asset) ? asset.canvas : null;
  const relT = Math.max(0, Math.min((clip.endTime || 0) - (clip.startTime || 0), Number((currentTime - (clip.startTime || 0)).toFixed(3))));
  const shape = cfg ? evaluateFlexKeys(cfg, relT, applyEasing) : null;
  const n = cfg ? cfg.points.length - 1 : 0;
  const keyIdx = cfg?.keys ? cfg.keys.findIndex((k) => Math.abs(k.time - relT) <= 0.03) : -1;
  const key = keyIdx >= 0 ? cfg.keys[keyIdx] : null;

  const save = (next, saveUndo = false) => updateClip({ flexBone: normalizeFlexBone(next) || undefined }, { saveUndo });
  // つまみや指で動かしている間は、最初の1回だけ「元に戻す」に残す
  const saveLive = (next) => {
    save(next, undoPending.current);
    undoPending.current = false;
  };
  const armUndo = () => {
    undoPending.current = true;
  };
  const withShape = (bends, stretch) => (cfg.keys ? stampFlexKey(cfg, relT, { bends, stretch }) : { ...cfg, bends, stretch });

  const viewAt = (g, bends = shape.bends) => buildFlexView(cfg, bends, shape.stretch, { rig: getFlexRig(canvas, g, cfg.points), asset }, (alt) => altPart(alt, asset, deckMap));
  live.current = { cfg, clip, canvas, shape, mode, relT, withShape, saveLive, viewAt };

  const viewOf = (el) => {
    if (drag.current?.view) return drag.current.view; // つかんでいる間は見本の大きさを変えない
    const L = live.current;
    const c = L.canvas;
    const w = el.clientWidth || 300;
    const g = imageGeo(L.clip, c);
    let k = Math.min((w * 0.62) / c.width, (VIEW_H * 0.66) / c.height, 3);
    // 曲げた絵が見本からはみ出すときは、入る大きさまで縮めて寄せる
    const box = L.mode === 'place' ? null : flexViewBounds(L.viewAt(g));
    const pad = 14;
    if (box) k = Math.min(k, (w - pad * 2) / (box[2] - box[0]), (VIEW_H - pad * 2) / (box[3] - box[1]));
    // 絵の中心を見本の中心に置く
    let ox = w / 2 - (g.x + g.w / 2) * k;
    let oy = VIEW_H / 2 - (g.y + g.h / 2) * k;
    if (box) {
      ox += Math.max(0, pad - (ox + box[0] * k)) - Math.max(0, ox + box[2] * k - (w - pad));
      oy += Math.max(0, pad - (oy + box[1] * k)) - Math.max(0, oy + box[3] * k - (VIEW_H - pad));
    }
    return { k, g, ox, oy, w };
  };
  const rigOf = (g) => getFlexRig(live.current.canvas, g, live.current.cfg.points);
  const jointsOf = (g) => {
    const L = live.current;
    const rig = rigOf(g);
    if (L.mode === 'place') return flexJointPositions(rig, poseFlexRig(rig, L.shape.bends.map(() => 0), 1));
    return flexViewSpine(L.viewAt(g), rig).joints;
  };

  const sig = on && canvas ? `${JSON.stringify(cfg.points)}|${shape.bends.map((b) => b.toFixed(2)).join()}|${shape.stretch.toFixed(3)}|${mode}` : '';
  const version = canvas?.__vsContentVersion || 0;
  const altSig = on && cfg.alt ? JSON.stringify(cfg.alt) + cfg.alt.map((a) => `${Boolean(deckMap[a.assetId]?.canvas)}`).join() : '';
  useEffect(() => {
    const el = viewRef.current;
    if (!el || !on || !canvas) return;
    const v = viewOf(el);
    const dpr = 2;
    const W = Math.round(v.w * dpr);
    const H = Math.round(VIEW_H * dpr);
    if (el.width !== W) el.width = W;
    if (el.height !== H) el.height = H;
    const c = el.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#6b7f74';
    c.fillRect(0, 0, W, H);
    c.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.ox * dpr, v.oy * dpr);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    const rig = rigOf(v.g);
    const zero = mode === 'place';
    const bends = zero ? shape.bends.map(() => 0) : shape.bends;
    const stretch = zero ? 1 : shape.stretch;
    let spine = null;
    if (zero) c.drawImage(canvas, v.g.x, v.g.y, v.g.w, v.g.h);
    else {
      const view = viewAt(v.g);
      spine = flexViewSpine(view, rig);
      const img = (p) => p && { drawable: p.asset.canvas, geo: p.rig.geo };
      const r = renderFlexView({ view, images: { a: img(view.a), b: img(view.b) }, pxPerUnit: v.k * dpr });
      if (r) c.drawImage(r.canvas, r.x, r.y, r.w, r.h);
    }
    // 芯の線と関節
    if (!spine) {
      const pose = poseFlexRig(rig, bends, stretch);
      spine = { line: Array.from(pose.PX, (x, i) => ({ x, y: pose.PY[i] })), joints: flexJointPositions(rig, pose) };
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x) => v.ox + x * v.k;
    const Y = (y) => v.oy + y * v.k;
    for (const [color, width] of [['rgba(0,0,0,0.55)', 5], ['#a3e635', 2.5]]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineJoin = 'round';
      c.beginPath();
      spine.line.forEach((p, i) => (i ? c.lineTo(X(p.x), Y(p.y)) : c.moveTo(X(p.x), Y(p.y))));
      c.stroke();
    }
    spine.joints.forEach((p, i, all) => {
      const root = i === 0;
      const tip = i === all.length - 1;
      c.beginPath();
      if (root) c.rect(X(p.x) - 7, Y(p.y) - 7, 14, 14);
      else c.arc(X(p.x), Y(p.y), tip ? 10 : 7.5, 0, Math.PI * 2);
      c.fillStyle = root ? '#facc15' : tip ? '#ef4444' : '#ffffff';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(0,0,0,0.8)';
      c.stroke();
    });
  }, [sig, altSig, canvas, version, on, grabs]);

  // 関節に触れたときだけ指のスクロールを止める（ほかの場所なら画面を送れる）
  const jointAt = (el, cx, cy) => {
    const v = viewOf(el);
    const r = el.getBoundingClientRect();
    const x = ((cx - r.left) / r.width) * v.w;
    const y = ((cy - r.top) / r.height) * VIEW_H;
    let best = -1;
    let bd = GRAB;
    jointsOf(v.g).forEach((p, i) => {
      if (i === 0 && live.current.mode !== 'place') return; // 根元は動かない
      const d = Math.hypot(v.ox + p.x * v.k - x, v.oy + p.y * v.k - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return { index: best, x: (x - v.ox) / v.k, y: (y - v.oy) / v.k, v };
  };
  useEffect(() => {
    const el = viewRef.current;
    if (!el || !on || !canvas) return undefined;
    const onTouch = (e) => {
      const t = e.touches[0];
      if (t && jointAt(el, t.clientX, t.clientY).index >= 0) e.preventDefault();
    };
    el.addEventListener('touchstart', onTouch, { passive: false });
    return () => el.removeEventListener('touchstart', onTouch);
  }, [on, canvas]);

  const onDown = (e) => {
    const hit = jointAt(e.currentTarget, e.clientX, e.clientY);
    if (hit.index < 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {
      /* 取れない環境でもそのまま動かせる */
    }
    const p = jointsOf(hit.v.g)[hit.index];
    drag.current = { view: hit.v, index: hit.index, dx: p.x - hit.x, dy: p.y - hit.y, bends: live.current.shape.bends.slice(), points: live.current.cfg.points };
    undoPending.current = true;
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const el = e.currentTarget;
    const v = viewOf(el);
    const r = el.getBoundingClientRect();
    const x = (((e.clientX - r.left) / r.width) * v.w - v.ox) / v.k + d.dx;
    const y = (((e.clientY - r.top) / r.height) * VIEW_H - v.oy) / v.k + d.dy;
    const L = live.current;
    if (L.mode === 'place') {
      const q = geoToFlexPoint(x, y, v.g);
      const points = d.points.map((p, i) => (i === d.index ? { x: Math.max(-60, Math.min(60, q.x)), y: Math.max(-60, Math.min(60, q.y)) } : p));
      const next = normalizeFlexBone({ ...L.cfg, points });
      if (next && next.points.length === d.points.length) L.saveLive(next);
      return;
    }
    const bends = solveFlexDrag(rigOf(v.g), d.bends, L.shape.stretch, d.index, x, y, L.cfg.alt ? (b) => flexViewSpine(L.viewAt(v.g, b), rigOf(v.g)).joints : null);
    d.bends = bends;
    L.saveLive(L.withShape(bends, L.shape.stretch));
  };
  const onUp = () => {
    if (drag.current) setGrabs((n) => n + 1); // 離したら見本の大きさを合わせ直す
    drag.current = null;
    undoPending.current = false;
  };

  if (!canvas || clip.isRig || clip.textStyle || clip.shapeStyle) return null;

  const place = (bones) => autoPlaceFlexPoints(canvas, Number(clip.anchorX) || 0, Number(clip.anchorY) || 0, bones);
  const toggle = (checked) => {
    if (!checked) return save({ ...cfg, enabled: false }, true);
    if (cfg) return save({ ...cfg, enabled: true }, true);
    const points = place(FLEX_DEFAULT_BONES);
    setFailed(!points);
    if (points) save({ enabled: true, points, lag: { ...FLEX_LAG_DEFAULTS, enabled: true } }, true);
    return undefined;
  };

  // v8.4.1: 曲がったときに出す別の絵。骨は絵の形から自動で置き、元の絵との角度の差も自動で合わせる
  const alts = cfg?.alt || [];
  const setAlt = (i, patch) => ({ ...cfg, alt: alts.map((a, k) => (k === i ? { ...a, ...patch } : a)) });
  const altBase = (points) => ({ points, anchorX: points[0].x, anchorY: points[0].y, rest: undefined });
  const addAlt = (assetId) => {
    const other = deckMap[assetId];
    const points = isImage(other) ? autoPlaceFlexPoints(other.canvas, 0, 48, n) : null;
    setAltFailed(!points);
    if (!points) return;
    const alt = { assetId, below: -90, blend: 30, ...altBase(points) };
    const rest = autoFlexRest(getFlexRig(canvas, imageGeo(clip, canvas), cfg.points), altPart(alt, asset, deckMap).rig);
    const turn = rest.reduce((a, b) => a + b, 0);
    const at = Math.round(turn * 0.65) || -90;
    const { below, ...restAlt } = alt;
    save({ ...cfg, alt: [...alts, at < 0 ? { ...restAlt, below: at } : { ...restAlt, above: at }] }, true);
  };

  const total = on ? shape.bends.reduce((a, b) => a + b, 0) : 0;
  const lag = cfg?.lag || FLEX_LAG_DEFAULTS;
  const setLag = (patch) => {
    const { start, ...rest } = lag;
    return { ...cfg, lag: { ...rest, ...patch } };
  };
  const shownKeys = (cfg?.keys || []).filter((k) => k.time >= -0.0005 && k.time <= clip.endTime - clip.startTime + 0.0005);
  const setKeyEasing = (easing) => save({ ...cfg, keys: cfg.keys.map((k, i) => (i === keyIdx ? { ...k, easing } : k)) }, true);
  const slider = (label, value, min, max, step, text, onValue) => html`
    <div className="flex items-center gap-2 text-[10px]">
      <span className="text-zinc-400 shrink-0 w-16">${label}</span>
      <input
        type="range"
        min=${min}
        max=${max}
        step=${step}
        value=${value}
        onPointerDown=${armUndo}
        onKeyDown=${armUndo}
        onChange=${(e) => saveLive(onValue(Number(e.target.value)))}
        className="flex-1 min-w-0 accent-lime-400"
      />
      <span className="font-mono text-lime-300 w-12 text-right">${text}</span>
    </div>
  `;

  return html`
    <div className="p-2 rounded bg-zinc-900/80 border border-lime-700/60 space-y-2" data-flex-bone-panel="1">
      <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-lime-200 cursor-pointer">
        <span>🌿 しなるボーン</span>
        <input type="checkbox" checked=${on} onChange=${(e) => toggle(e.target.checked)} className="accent-lime-400 w-4 h-4" />
      </label>
      ${!on && html`<div className="text-[10px] text-zinc-500 leading-snug">尻尾・耳・髪の束などの絵を、根元から先へなめらかに曲げます</div>`}
      ${failed && html`<div className="text-[10px] text-rose-300 leading-snug">この絵には骨を置けませんでした</div>`}
      ${on && html`
        <div className="flex items-center gap-1">
          <button type="button" onClick=${() => setMode('bend')} className=${chip(mode === 'bend')} data-flex-mode="bend">曲げる</button>
          <button type="button" onClick=${() => setMode('place')} className=${chip(mode === 'place')} data-flex-mode="place">骨を置く</button>
        </div>
        <canvas
          ref=${viewRef}
          onPointerDown=${onDown}
          onPointerMove=${onMove}
          onPointerUp=${onUp}
          onPointerCancel=${onUp}
          className="block w-full rounded border border-lime-800 cursor-grab select-none"
          style=${{ height: `${VIEW_H}px`, WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
          data-flex-view="1"
        ></canvas>
        ${mode === 'place' && html`
          <div className="text-[10px] text-zinc-400 leading-snug">点を動かして、絵の真ん中を通します。黄色が根元、赤が先です</div>
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="text-zinc-400 flex-1">骨の数</span>
            <button type="button" disabled=${n <= 2} onClick=${() => save(changeFlexBoneCount(cfg, n - 1, canvas.width, canvas.height), true)} className=${`${plain} w-9 disabled:opacity-40`} title="骨を減らす">−</button>
            <span className="font-mono text-lime-300 w-6 text-center" data-flex-count="1">${n}</span>
            <button type="button" disabled=${n >= FLEX_MAX_BONES} onClick=${() => save(changeFlexBoneCount(cfg, n + 1, canvas.width, canvas.height), true)} className=${`${plain} w-9 disabled:opacity-40`} title="骨を増やす">＋</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick=${() => {
                const points = place(n);
                if (points) save({ ...cfg, points }, true);
              }}
              className=${plain}
            >自動で置き直す</button>
            <button
              type="button"
              onClick=${() => {
                const flip = (b) => b.slice().reverse().map((v) => -v);
                save({ ...cfg, points: cfg.points.slice().reverse(), bends: cfg.bends && flip(cfg.bends), keys: cfg.keys?.map((k) => ({ ...k, bends: flip(k.bends) })) }, true);
              }}
              className=${plain}
            >根元と先を入れ替える</button>
          </div>
        `}
        ${mode === 'bend' && html`
          <div className="text-[10px] text-zinc-400 leading-snug">
            ${cfg.keys ? '点をつかんで動かすと、いまの時刻にキーが入ります' : '点をつかんで動かすと曲がります。動かすには、時刻を変えながらキーを打ちます'}
          </div>
          ${slider('全体の曲がり', Math.max(-240, Math.min(240, Math.round(total))), -240, 240, 1, `${Math.round(total)}°`, (v) =>
            withShape(shape.bends.map((b) => b + (v - total) / n), shape.stretch))}
          ${slider('長さ', Math.round(shape.stretch * 100), 70, 130, 1, `${Math.round(shape.stretch * 100)}%`, (v) => withShape(shape.bends, v / 100))}
          <button type="button" onClick=${() => setDetail(!detail)} className="text-[10px] text-zinc-400 hover:text-white">
            ${detail ? '▾ 骨ごとの曲がり' : '▸ 骨ごとの曲がり'}
          </button>
          ${detail && shape.bends.map((b, i) => html`
            <div key=${i}>
              ${slider(i === 0 ? '根元側' : i === n - 1 ? '先側' : `${i + 1}`, Math.max(-90, Math.min(90, Math.round(b))), -90, 90, 1, `${Math.round(b)}°`, (v) =>
                withShape(shape.bends.map((x, k) => (k === i ? v : x)), shape.stretch))}
            </div>
          `)}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick=${() => save(stampFlexKey(cfg, relT, shape), true)}
              className="px-2 py-1.5 rounded text-[10px] font-bold bg-lime-700 hover:bg-lime-600 text-white"
              data-flex-key="1"
            >◆ この形をキーに打つ</button>
            <button type="button" onClick=${() => save(withShape(shape.bends.map(() => 0), 1), true)} className=${plain}>元の形に戻す</button>
          </div>
          ${shownKeys.length > 0 && html`
            <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto" data-flex-keys="1">
              ${shownKeys.map((k) => html`
                <span key=${k.time} className=${`inline-flex items-center rounded border text-[10px] font-mono ${k === key ? 'bg-lime-800 border-lime-400 text-white' : 'bg-lime-950/60 border-lime-800 text-lime-200'}`}>
                  <button type="button" onClick=${() => setCurrentTime?.((clip.startTime || 0) + k.time)} className="px-1.5 py-1" title="このキーの時刻へ移動">${`+${k.time.toFixed(2)}s`}</button>
                  <button
                    type="button"
                    onClick=${guardDelete(() => {
                      const keys = cfg.keys.filter((x) => x !== k);
                      // 最後の1つを消したら、その形のまま止める
                      save(keys.length ? { ...cfg, keys } : { ...cfg, keys: undefined, bends: k.bends, stretch: k.stretch }, true);
                    })}
                    data-del-guard="1"
                    className="px-1.5 py-1 text-rose-300 hover:text-white font-bold"
                    title="このキーを消す"
                  >×</button>
                </span>
              `)}
            </div>
          `}
          ${key && html`
            <div className="flex items-center gap-1 text-[10px]">
              <span className="text-zinc-400 shrink-0 w-16">動き方</span>
              <button type="button" onClick=${() => setKeyEasing('easeInOut')} className=${chip(!key.easing)}>なめらか</button>
              <button type="button" onClick=${() => setKeyEasing('easeOut')} className=${chip(key.easing === 'easeOut')}>素早く</button>
              <button type="button" onClick=${() => setKeyEasing('linear')} className=${chip(key.easing === 'linear')}>一定の速さ</button>
            </div>
          `}
        `}
        <div className="pt-1.5 border-t border-zinc-800 space-y-1.5">
          <label className="flex items-center justify-between gap-2 text-[10px] font-bold text-lime-200 cursor-pointer">
            <span>先が遅れてついてくる</span>
            <input type="checkbox" checked=${Boolean(cfg.lag?.enabled)} onChange=${(e) => save(setLag({ enabled: e.target.checked }), true)} className="accent-lime-400" data-flex-lag="1" />
          </label>
          ${cfg.lag?.enabled && html`
            <div className="space-y-1.5">
              ${slider('強さ', Math.round(lag.amount * 100), 0, 300, 5, `${Math.round(lag.amount * 100)}%`, (v) => setLag({ amount: v / 100 }))}
              ${slider('遅れ', lag.sec, 0.05, 0.8, 0.01, `${lag.sec.toFixed(2)}s`, (v) => setLag({ sec: v }))}
              ${slider('はずみ', Math.round(lag.bounce * 100), 0, 100, 5, `${Math.round(lag.bounce * 100)}%`, (v) => setLag({ bounce: v / 100 }))}
              <div className="text-[9px] text-zinc-500 leading-snug">このパーツや親が動くと、先が少し遅れて揺れます。この見本には出ません。上の画面で確かめてください</div>
            </div>
          `}
        </div>
        <div className="pt-1.5 border-t border-zinc-800 space-y-1.5" data-flex-alt="1">
          <div className="text-[10px] font-bold text-lime-200">曲がったら別の絵にする</div>
          ${alts.map((a, i) => html`
            <div key=${i} className="space-y-1.5 rounded border border-zinc-800 p-1.5">
              <div className="flex items-center gap-1.5 text-[10px]">
                <span className="flex-1 min-w-0 truncate text-zinc-200">${deckMap[a.assetId]?.name || a.assetId}</span>
                <button
                  type="button"
                  onClick=${() => save(setAlt(i, altBase(a.points.slice().reverse())), true)}
                  className=${plain}
                >根元と先を入れ替える</button>
                <button
                  type="button"
                  onClick=${guardDelete(() => save({ ...cfg, alt: alts.filter((_, k) => k !== i) }, true))}
                  data-del-guard="1"
                  className=${`${plain} text-rose-300`}
                >外す</button>
              </div>
              ${slider('切り替え', a.below ?? a.above, -240, 240, 1, `${a.below ?? a.above}°`, (v) => setAlt(i, a.below !== undefined ? { below: v } : { above: v }))}
              ${slider('途中の幅', a.blend ?? FLEX_ALT_BLEND, 0, 120, 1, `${a.blend ?? FLEX_ALT_BLEND}°`, (v) => setAlt(i, { blend: v }))}
            </div>
          `)}
          ${alts.length < FLEX_MAX_ALT && html`
            <select
              value=""
              onChange=${(e) => e.target.value && addAlt(e.target.value)}
              className="w-full px-1.5 py-1.5 rounded border text-[10px] bg-zinc-900 border-zinc-700 text-zinc-200"
            >
              <option value="">絵を選ぶ（立った耳など）</option>
              ${Object.values(deckMap).filter((d) => isImage(d) && d.id !== clip.assetId && !alts.some((a) => a.assetId === d.id)).map((d) => html`
                <option key=${d.id} value=${d.id}>${d.name || d.id}</option>
              `)}
            </select>
          `}
          ${altFailed && html`<div className="text-[10px] text-rose-300 leading-snug">この絵には骨を置けませんでした</div>`}
          ${alts.length > 0 && html`<div className="text-[9px] text-zinc-500 leading-snug">全体の曲がりが「切り替え」の角度を超えると、この絵になります。動きは続いたままです</div>`}
        </div>
        <button type="button" onClick=${guardDelete(() => updateClip({ flexBone: undefined }, { saveUndo: true }))} data-del-guard="1" className=${`${plain} text-rose-300`}>骨とキーをすべて消す</button>
      `}
    </div>
  `;
}
