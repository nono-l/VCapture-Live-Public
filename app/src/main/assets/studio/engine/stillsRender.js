/**
 * stillsRender.js — 静止画（サムネイル／壁紙）の Canvas 2D 描画。
 *
 * v6.20.36: stillsModel.js のデータ（中心座標・回転・fit・コマ枠の
 * cover 収納）をそのまま画素に落とす。プレビューも書き出しもこの
 * 関数を通るため、見た目と書き出し結果がずれない。倍率は呼び出し側が
 * ctx.setTransform で与える（プレビュー=表示倍率、書き出し=1）。
 *
 * drawable の解決は呼び出し側の責務: resolveDrawable(assetId) が
 * { source, width, height } を返す（source は drawImage 可能な
 * canvas / ImageBitmap / HTMLImageElement 等）。解決できない素材は
 * プレースホルダ（暗い矩形＋素材名）を描くので、参照切れでも
 * 画面が壊れない。
 *
 * v7.0.19: テキスト描画は stillsModel.planTextLayout の計画（折り返し・
 * 自動縮小）に従う。フラグの無い既存レイヤーは従来描画と一致する。
 */

import { fitRect, frameChildRect, planTextLayout } from './stillsModel.js?ver=8.4.2';
import { resolveFontFamily } from './audio.js?ver=8.4.2';

function drawPlaceholder(ctx, w, h, label) {
  ctx.save();
  ctx.fillStyle = 'rgba(63, 63, 70, 0.9)';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(161, 161, 170, 0.8)';
  ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.02);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, h / 2);
  ctx.moveTo(w / 2, -h / 2);
  ctx.lineTo(-w / 2, h / 2);
  ctx.stroke();
  if (label) {
    ctx.fillStyle = '#e4e4e7';
    ctx.font = `600 ${Math.max(10, Math.min(28, h * 0.12))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = String(label);
    const maxChars = Math.max(4, Math.floor(w / Math.max(10, Math.min(28, h * 0.12)) / 0.6));
    ctx.fillText(text.length > maxChars ? `${text.slice(0, maxChars)}…` : text, 0, 0);
  }
  ctx.restore();
}

function drawDrawableFit(ctx, drawable, layer) {
  const w = layer.width;
  const h = layer.height;
  if (!drawable?.source) {
    drawPlaceholder(ctx, w, h, drawable?.label || '');
    return;
  }
  const r = fitRect(drawable.width, drawable.height, w, h, layer.fit || 'contain');
  ctx.drawImage(drawable.source, -w / 2 + r.dx, -h / 2 + r.dy, r.dw, r.dh);
}

function drawFrame(ctx, drawable, layer) {
  const w = layer.width;
  const h = layer.height;
  const bw = Math.max(0, Number(layer.borderWidth) || 0);
  ctx.save();
  // 内部の塗り（コマの地）。枠線は内側に収めるため、塗りは全面でよい。
  if (layer.fillColor) {
    ctx.fillStyle = layer.fillColor;
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  // 内側画像は枠の内側（枠線の内辺まで）へ cover で切り抜く。
  if (layer.childAssetId) {
    const innerW = Math.max(1, w - bw * 2);
    const innerH = Math.max(1, h - bw * 2);
    ctx.beginPath();
    ctx.rect(-innerW / 2, -innerH / 2, innerW, innerH);
    ctx.clip();
    if (drawable?.source) {
      const r = frameChildRect(
        drawable.width,
        drawable.height,
        innerW,
        innerH,
        layer.childScale,
        layer.childPanX,
        layer.childPanY
      );
      ctx.drawImage(drawable.source, -innerW / 2 + r.dx, -innerH / 2 + r.dy, r.dw, r.dh);
    } else {
      drawPlaceholder(ctx, innerW, innerH, drawable?.label || '');
    }
    ctx.restore();
    ctx.save();
  }
  if (bw > 0) {
    ctx.strokeStyle = layer.borderColor || '#111111';
    ctx.lineWidth = bw;
    // strokeRect は線が中心に乗るので、bw/2 だけ内側へ寄せて
    // 枠線全体がボックス内に収まるようにする。
    ctx.strokeRect(-w / 2 + bw / 2, -h / 2 + bw / 2, w - bw, h - bw);
  }
  ctx.restore();
}

function drawText(ctx, layer) {
  const w = layer.width;
  const h = layer.height;
  const family = resolveFontFamily(layer.font || 'sans');
  const weight = Math.round(Number(layer.fontWeight) || 800);
  // v7.0.19: 折り返し・自動縮小の計画は stillsModel.planTextLayout が
  // 単一ソース。wrap / autoFit が無い既存レイヤーでは従来と同一の
  // 計画（fontSize そのまま・\n 分割のみ）が返る。計測は実フォントで
  // 行うため、プレビューと書き出しで結果がずれない。
  const measure = (s, fs) => {
    ctx.font = `${weight} ${fs}px ${family}`;
    return ctx.measureText(s).width;
  };
  const plan = planTextLayout(layer, measure);
  const fontSize = plan.fontSize;
  ctx.font = `${weight} ${fontSize}px ${family}`;
  ctx.textAlign = layer.align || 'center';
  ctx.textBaseline = 'middle';
  const lines = plan.lines;
  const lineH = fontSize * (Number(layer.lineHeight) || 1.25);
  const totalH = lineH * lines.length;
  let y = -totalH / 2 + lineH / 2;
  const anchorX =
    layer.align === 'left' ? -w / 2 : layer.align === 'right' ? w / 2 : 0;
  const strokeW = Math.max(0, Number(layer.strokeWidth) || 0);
  for (const line of lines) {
    if (strokeW > 0) {
      ctx.strokeStyle = layer.strokeColor || '#000000';
      ctx.lineWidth = strokeW;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, anchorX, y);
    }
    ctx.fillStyle = layer.color || '#ffffff';
    ctx.fillText(line, anchorX, y);
    y += lineH;
  }
}

function drawShape(ctx, layer) {
  const w = layer.width;
  const h = layer.height;
  ctx.beginPath();
  if (layer.shape === 'ellipse') {
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    ctx.rect(-w / 2, -h / 2, w, h);
  }
  if (layer.fillColor) {
    ctx.fillStyle = layer.fillColor;
    ctx.fill();
  }
  const bw = Math.max(0, Number(layer.borderWidth) || 0);
  if (bw > 0) {
    ctx.strokeStyle = layer.borderColor || '#ffffff';
    ctx.lineWidth = bw;
    ctx.stroke();
  }
}

function drawBackground(ctx, still, resolveDrawable) {
  const { width: w, height: h } = still;
  const bg = still.background || { type: 'color', color: '#18181b' };
  if (bg.type === 'gradient') {
    const rad = ((Number(bg.angle) || 0) - 90) * (Math.PI / 180);
    const cx = w / 2;
    const cy = h / 2;
    const len = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
    const grad = ctx.createLinearGradient(
      cx - (Math.cos(rad) * len) / 2,
      cy - (Math.sin(rad) * len) / 2,
      cx + (Math.cos(rad) * len) / 2,
      cy + (Math.sin(rad) * len) / 2
    );
    grad.addColorStop(0, bg.color || '#18181b');
    grad.addColorStop(1, bg.color2 || '#3f3f46');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (bg.type === 'image' && bg.assetId) {
    const drawable = resolveDrawable ? resolveDrawable(bg.assetId) : null;
    ctx.fillStyle = bg.color || '#18181b';
    ctx.fillRect(0, 0, w, h);
    if (drawable?.source) {
      const r = fitRect(drawable.width, drawable.height, w, h, 'cover');
      ctx.drawImage(drawable.source, r.dx, r.dy, r.dw, r.dh);
    }
    return;
  }
  ctx.fillStyle = bg.color || '#18181b';
  ctx.fillRect(0, 0, w, h);
}

/**
 * 静止画を描く。ctx は呼び出し側が用意し、必要なら setTransform で
 * 倍率を掛けておくこと（この関数は現在の変換を引き継ぐ）。
 * resolveDrawable(assetId) => { source, width, height, label } | null
 */
export function drawStill(ctx, still, resolveDrawable) {
  if (!ctx || !still) return;
  ctx.save();
  drawBackground(ctx, still, resolveDrawable);
  for (const layer of still.layers || []) {
    if (!layer || layer.visible === false) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, Number(layer.opacity ?? 1)));
    ctx.translate(layer.x, layer.y);
    if (layer.rotation) ctx.rotate((Number(layer.rotation) * Math.PI) / 180);
    if (layer.type === 'image') {
      drawDrawableFit(ctx, resolveDrawable ? resolveDrawable(layer.assetId) : null, layer);
    } else if (layer.type === 'frame') {
      drawFrame(ctx, resolveDrawable ? resolveDrawable(layer.childAssetId) : null, layer);
    } else if (layer.type === 'text') {
      drawText(ctx, layer);
    } else if (layer.type === 'shape') {
      drawShape(ctx, layer);
    }
    ctx.restore();
  }
  ctx.restore();
}
