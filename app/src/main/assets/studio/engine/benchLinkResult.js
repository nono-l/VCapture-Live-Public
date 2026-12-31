/**
 * v8.3.0: 短縮リンクのベンチマークの結果（端末の情報・シェア用の文・くわしい文・1枚の画像）。
 * 結果は { format: 'vermilion-benchmark-result', v: 1, … } の1つのオブジェクトにまとめ、文と画像はそこからだけ作る。
 */
import { deviceSummary } from './benchmarkRecipe.js?ver=8.4.2';
import { drawQrCodeToCanvas, generateQrMatrix } from './qrcode.js?ver=8.4.2';
import { formatSec } from './benchLinkText.js?ver=8.4.2';

// ---------------------------------------------------------------------------
// 端末
// ---------------------------------------------------------------------------

function browserLabel(ua) {
  const rules = [
    [/ Line\/([\d]+)/i, 'LINE'],
    [/Instagram ([\d]+)/, 'Instagram'],
    [/(?:FBAN|FBAV)/, 'Facebook'],
    [/Twitter for/, 'X'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/EdgiOS\/(\d+)|EdgA?\/(\d+)/, 'Edge'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/FxiOS\/(\d+)|Firefox\/(\d+)/, 'Firefox'],
    [/OPR\/(\d+)/, 'Opera'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/([\d]+(?:\.\d+)?).*Safari/, 'Safari'],
  ];
  for (const [re, name] of rules) {
    const m = ua.match(re);
    if (m) return `${name}${m[1] || m[2] ? ` ${m[1] || m[2]}` : ''}`;
  }
  return '';
}

function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name.slice(0, 80);
  } catch (_) {
    return '';
  }
}

/** ブラウザが教えてくれる範囲だけを集める。iPhone の機種名は分からないので推測しない */
export async function detectDevice() {
  const d = deviceSummary();
  const ua = d.ua;
  let kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : d.os;
  let model = '';
  try {
    const hi = await navigator.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']);
    model = String(hi?.model || '').trim();
    const ver = parseInt(hi?.platformVersion, 10);
    if (kind === 'Android' && ver > 0) kind = `Android ${ver}`;
  } catch (_) {}
  if (!model && kind === 'Android') {
    const m = ua.match(/Android (\d+)[^;)]*; ([^;)]+?)(?: Build\/|[;)])/);
    if (m && m[2].trim() !== 'K') {
      model = m[2].trim();
      kind = `Android ${m[1]}`;
    }
  }
  const dpr = window.devicePixelRatio || 1;
  return {
    os: kind,
    browser: browserLabel(ua) || d.browser,
    model: model.slice(0, 40),
    cores: Number(d.cores) || null,
    memoryGb: d.memory || null,
    gpu: gpuName(),
    screen: `${Math.round(window.screen.width * dpr)}×${Math.round(window.screen.height * dpr)}`,
    ua,
  };
}

// ---------------------------------------------------------------------------
// 文
// ---------------------------------------------------------------------------

/** 0..3（とてもなめらか → カクつく）。境目はスタジオの自動調整が目標にしている30fpsを基準にした目安 */
export function smoothGrade(fps) {
  return fps >= 50 ? 0 : fps >= 27 ? 1 : fps >= 15 ? 2 : 3;
}

const why = (T, code) => T.why[code] || String(code || '');
const exportTime = (T, ex) => T.clipIn(formatSec(T, ex.frames / ex.targetFps), formatSec(T, ex.renderSec));

/** X の数え方（日本語などは2、URLは23）での長さ */
export function weightedLength(text) {
  let n = 0;
  const rest = text.replace(/https?:\/\/\S+/g, () => {
    n += 23;
    return '';
  });
  for (const ch of rest) {
    const c = ch.codePointAt(0);
    n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
  }
  return n;
}

/** シェアに添える文。X の280（日本語で140字）に収まるよう、長すぎる機種名は詰める */
export function shareText(T, r) {
  const build = (name) =>
    [
      T.shareTitle(name),
      r.preview.error ? T.shareFailed(T.preview) : T.sharePreview(r.preview.fps, T.grade[smoothGrade(r.preview.fps)]),
      r.export.error ? T.shareFailed(T.export) : T.shareExport(r.export.score, exportTime(T, r.export)),
      T.shareCond(r.cond, r.appVersion),
      r.url,
      r.tag ? `#${r.tag}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  let name = r.device.name || '';
  let text = build(name);
  while (weightedLength(text) > 280 && name.length > 1) {
    name = `${[...name.replace(/…$/, '')].slice(0, -1).join('')}…`;
    if (name === '…') name = '';
    text = build(name);
  }
  return text;
}

export function conditionRows(T, cfg) {
  const rc = cfg.recipe;
  const range = `${rc.start > 0 ? `${T.from(T.sec(rc.start))} ` : ''}${T.sec(rc.length)}`;
  return [
    [T.condContent, cfg.content === 'zip' ? cfg.zipName : `${T.std} ${String(cfg.standardId || '').replace(/^.*-v/, 'v')}`],
    [T.condRange, range],
    [T.condExport, `${rc.fps}fps・${cfg.resolution}`],
    [T.condCode, cfg.cond],
    [T.condVer, `V-ST ${cfg.appVersion}`],
  ];
}

/** 記憶を引き継がないAIに渡しても条件が分かる、くわしい文（日本語固定。スタジオ内のベンチマークと同じ流儀） */
export function detailText(r) {
  const d = r.device;
  const p = r.preview;
  const e = r.export;
  const f1 = (v) => (Number(v) || 0).toFixed(1);
  const lines = [
    '# VERMILION STUDIO スマホのベンチマーク結果',
    `アプリ: VERMILION STUDIO v${r.appVersion}（WordPressプラグイン／ブラウザの音ハメ動画エディタ）`,
    `測定日時: ${r.measuredAt}${r.nth > 1 ? `（この画面で${r.nth}回目）` : ''}`,
    `リンク: ${r.url}`,
    `条件コード: ${r.cond}（同じ条件コード・同じ版の結果どうしで比べる）`,
    '',
    '## 端末',
    `機種名: ${d.name || '（入力なし）'}${d.model ? ` ／ ブラウザが答えた機種 ${d.model}` : ''}`,
    ...(d.memo ? [`メモ: ${d.memo}`] : []),
    `OS/ブラウザ: ${d.os} / ${d.browser}`,
    `CPUコア: ${d.cores || '?'}${d.memoryGb ? ` / メモリ約${d.memoryGb}GB${d.memoryGb === 8 ? '以上' : ''}` : ''} / GPU ${d.gpu || '?'} / 画面 ${d.screen}`,
    `UA: ${d.ua}`,
    '',
    '## 条件',
    `内容: ${r.content === 'zip' ? `プロジェクトZIP ${r.zipName}` : `標準テスト ${r.standardId}`}（SHA-256 ${r.sha256.slice(0, 16)}…）`,
    `範囲: ${r.recipe.start}秒から${r.recipe.length}秒間 ／ 書き出し ${r.recipe.fps}fps・${r.resolution}・固定6Mbps`,
    `レシピ: ${JSON.stringify(r.recipe)}`,
    '',
    '## プレビュー（再生のなめらかさ）',
    p.error
      ? `測れず: ${p.error}`
      : `平均 ${p.fps}fps ／ 遅い所 ${p.lowFps}fps（時間の5%がこれより遅い） ／ 画面の更新 ${p.hz}Hz ／ コマ落ち ${p.droppedPct}% ／ 描画の命令 ${p.drawMs}ms/コマ ／ ${p.frames}コマ・${p.sec}秒 ／ ${p.width}×${p.height} ／ 影 ${p.shadowLite ? '途中から自動で軽量' : '本番どおり'}`,
    '注: 作品の原寸で、音なしで描いた値。編集画面のほかの部品（タイムラインなど）の重さは含まない',
    '',
    '## 書き出し',
  ];
  if (e.error) {
    lines.push(`測れず: ${e.error}${e.detail ? `（${e.detail}）` : ''}`);
  } else {
    lines.push(
      `SCORE ${e.score} / ${e.fps.toFixed(2)} f/s / ${e.frames}f を ${e.renderSec.toFixed(2)}秒（全体 ${f1(e.totalSec)}秒）`,
      `出力: ${e.width}×${e.height} / ${e.targetFps}fps / 映像 ${f1((e.videoBitrate || 0) / 1e6)}Mbps`,
      `方式: ${e.engine} / 描画 ${e.mode} / エンコード ${e.encodeStrategy}${e.triedStrategies?.length ? `（失敗した方式: ${e.triedStrategies.join(', ')}）` : ''} / 影のぼかし ${e.shadowBlur}`,
      ...(e.parallelNote ? [e.parallelNote] : []),
      ...(e.pausedSec > 0.05 || e.recoveries ? [`一時停止 ${f1(e.pausedSec)}秒・エンコーダ再起動 ${e.recoveries}回`] : []),
      ...(r.missingVideos?.length ? [`読めずに写らなかった動画: ${r.missingVideos.join('、')}`] : []),
      'スコア＝1秒あたりに書き出せたフレーム数 × 画素数係数（1280×720＝1）× 100'
    );
    const L = e.breakdown?.loop;
    const R = e.breakdown?.render;
    if (L && R) {
      lines.push(
        `1フレームの内訳(ms): 描画 ${f1(L.render)} / 焼き込み ${f1(L.decorate)} / VideoFrame作成 ${f1(L.frame)} / encode呼び出し ${f1(L.encode)} / 圧縮待ち ${f1(L.wait)} / 画面更新 ${f1(L.ui)}（描画のうち影 ${f1(R.castShadow)}）`
      );
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 画像（1080×1350）
// ---------------------------------------------------------------------------

const FONT = '-apple-system, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Noto Sans KR", "PingFang SC", system-ui, sans-serif';
const C = { ink: '#fff3df', sub: '#c9bfd6', red: '#ff7a5e', gold: '#ffc24a', teal: '#5fe0d8', line: 'rgba(255,243,223,0.16)', panel: 'rgba(13,10,26,0.62)' };

/** 1マスを整数ピクセルにそろえて描く（マスの間に細い線が出て読み取りにくくなるのを防ぐ）。実際の一辺を返す */
export function drawCrispQr(ctx, text, x, y, maxSize, opts = {}) {
  const quiet = opts.quietZone ?? 4;
  const n = generateQrMatrix(text)?.length || 33;
  const size = Math.max(1, Math.floor(maxSize / (n + quiet * 2))) * (n + quiet * 2);
  const off = Math.round((maxSize - size) / 2);
  drawQrCodeToCanvas(ctx, text, x + off, y + off, size, { ...opts, quietZone: quiet });
  return size;
}

export function loadImage(url) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = url;
  });
}

/** 幅に収まるまで字を小さくし、それでも余れば末尾を…にして描く */
function fitText(ctx, text, x, y, maxW, size, weight, minSize = 24) {
  let s = size;
  let str = String(text);
  const font = () => (ctx.font = `${weight} ${s}px ${FONT}`);
  font();
  while (s > minSize && ctx.measureText(str).width > maxW) {
    s -= 2;
    font();
  }
  while (ctx.measureText(str).width > maxW && str.length > 1) str = `${[...str.replace(/…$/, '')].slice(0, -1).join('')}…`;
  ctx.fillText(str, x, y);
  return ctx.measureText(str).width;
}

/** 文を幅で折り返して最大 n 行描く。描いた行数を返す */
function wrapText(ctx, text, x, y, maxW, lineH, n) {
  let line = '';
  let row = 0;
  for (const ch of String(text)) {
    if (line && ctx.measureText(line + ch).width > maxW) {
      ctx.fillText(line, x, y + row * lineH);
      row += 1;
      line = ch.trim();
      if (row >= n) return row;
    } else line += ch;
  }
  if (line) {
    ctx.fillText(line, x, y + row * lineH);
    row += 1;
  }
  return row;
}

export function drawResultImage(T, r, hero) {
  const W = 1080;
  const H = 1350;
  const M = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#15132e');
  bg.addColorStop(0.45, '#3a2350');
  bg.addColorStop(0.8, '#7d3157');
  bg.addColorStop(1, '#a8433f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // 見出しと機種名（右上にロボット）
  if (hero) ctx.drawImage(hero, W - 316, 40, 276, 276 * (hero.height / hero.width));
  ctx.fillStyle = C.red;
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('VERMILION STUDIO BENCHMARK', M, 96);
  ctx.fillStyle = C.ink;
  fitText(ctx, r.device.name || r.device.model || r.device.os, M, 176, W - 316 - M - 30, 68, 800, 34);
  ctx.fillStyle = C.sub;
  const sub = [r.device.os, r.device.browser].filter(Boolean).join(' ／ ');
  fitText(ctx, sub, M, 226, W - 316 - M - 30, 30, 500, 22);
  if (r.device.memo) fitText(ctx, r.device.memo, M, 270, W - 316 - M - 30, 28, 500, 22);

  // 2つの数字
  const panel = (y, h) => {
    ctx.fillStyle = C.panel;
    ctx.beginPath();
    ctx.roundRect(M, y, W - M * 2, h, 28);
    ctx.fill();
  };
  const figure = (y, color, label, res, big, unit, gradeText, notes) => {
    panel(y, 264);
    ctx.fillStyle = color;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(label, M + 36, y + 58);
    if (res.error) {
      ctx.fillStyle = C.ink;
      ctx.font = `800 52px ${FONT}`;
      ctx.fillText(T.failed, M + 36, y + 142);
      ctx.fillStyle = C.sub;
      ctx.font = `500 28px ${FONT}`;
      wrapText(ctx, why(T, res.error), M + 36, y + 192, W - M * 2 - 72, 38, 2);
      return;
    }
    ctx.fillStyle = C.ink;
    ctx.font = `800 118px ${FONT}`;
    ctx.fillText(big, M + 32, y + 172);
    const bw = ctx.measureText(big).width;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillStyle = C.sub;
    ctx.fillText(unit, M + 32 + bw + 16, y + 170);
    const uw = ctx.measureText(unit).width;
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    const left = M + 32 + bw + 16 + uw + 28;
    fitText(ctx, gradeText, W - M - 36, y + 166, W - M - 36 - left, 44, 700, 22);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.sub;
    fitText(ctx, notes, M + 36, y + 226, W - M * 2 - 72, 27, 500, 20);
  };
  const p = r.preview;
  figure(
    316,
    C.teal,
    T.preview,
    p,
    String(p.fps),
    `fps ${T.avg}`,
    p.error ? '' : T.grade[smoothGrade(p.fps)],
    p.error ? '' : [T.low(p.lowFps), T.hz(p.hz), T.drop(p.droppedPct), p.shadowLite ? T.shadowLite : T.shadowFull].join(' ／ ')
  );
  const e = r.export;
  figure(
    600,
    C.gold,
    T.export,
    e,
    String(e.score),
    T.score,
    e.error ? '' : exportTime(T, e),
    e.error ? '' : [`${e.fps.toFixed(1)}f/s`, `${e.width}×${e.height}`, T.parallel(e.workers), String(e.encodeStrategy || '').split('/').pop() === 'sw' ? 'H.264 (sw)' : 'H.264'].join(' ／ ')
  );

  // 条件（左）と QR（右）
  const top = 880;
  const qr = 232;
  panel(top, 406);
  const rows = [
    ...conditionRows(T, r),
    [T.device, [r.device.cores ? `CPU ${r.device.cores}` : '', r.device.memoryGb ? `${r.device.memoryGb}GB${r.device.memoryGb === 8 ? '+' : ''}` : '', r.device.screen].filter(Boolean).join('・')],
    [T.date, r.measuredAt],
  ];
  const rowH = 44;
  const keyW = 210;
  const valX = M + 36 + keyW;
  const valW = W - M - 36 - qr - 32 - valX;
  rows.forEach(([k, v], i) => {
    const y = top + 60 + i * rowH;
    ctx.fillStyle = C.sub;
    fitText(ctx, k, M + 36, y, keyW - 16, 26, 500, 18);
    ctx.fillStyle = C.ink;
    fitText(ctx, v, valX, y, valW, 28, 650, 18);
  });
  const qx = W - M - 36 - qr;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(qx, top + 36, qr, qr, 16);
  ctx.fill();
  drawCrispQr(ctx, r.url, qx, top + 36, qr, { fgColor: '#15132e', bgColor: '#ffffff', quietZone: 3, borderRadius: 0 });
  ctx.fillStyle = C.ink;
  ctx.textAlign = 'center';
  fitText(ctx, T.tryIt, qx + qr / 2, top + 36 + qr + 38, qr + 20, 26, 700, 18);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.gold;
  fitText(ctx, r.url.replace(/^https?:\/\//, ''), M + 36, top + 60 + rows.length * rowH + 10, W - M * 2 - 72, 27, 600, 18);
  if (r.tag) {
    ctx.fillStyle = C.ink;
    fitText(ctx, `#${r.tag}`, M, H - 24, W - M * 2, 28, 700, 20);
  }
  return canvas;
}
