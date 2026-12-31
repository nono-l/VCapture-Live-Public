/**
 * v8.3.0: 短縮リンク（?vsb=…）で開くベンチマークの画面。
 *
 * スタジオ本体（app.js）は読み込まない。だから、この端末で編集中の作品・自動保存・設定には触らない。
 * 流れ: 条件の表示と機種名の入力 → 「始める」 → プレビュー測定 → 書き出し測定 → 結果（画像・文・シェア）
 * 測定結果はどこにも送らない。端末に残すのは、途中で画面が落ちたときに気づくための sessionStorage のメモだけ。
 */
import { APP_VERSION } from './releaseNotes.js?ver=8.4.2';
import { benchText, formatSec } from './benchLinkText.js?ver=8.4.2';
import { conditionRows, detailText, detectDevice, drawResultImage, loadImage, shareText, smoothGrade } from './benchLinkResult.js?ver=8.4.2';
import { canSharePreparedFile } from './shareFile.js?ver=8.4.2';

const root = document.getElementById('vsb-root');
const cfg = { ...JSON.parse(document.getElementById('vsb-config').textContent), appVersion: APP_VERSION };
const T = benchText(cfg.lang);
const assets = root.dataset.assets;
const RUN_KEY = `vst_bench_run_${cfg.code}`;
const canEncode = ['VideoEncoder', 'VideoFrame', 'AudioEncoder', 'AudioData'].every((k) => typeof window[k] !== 'undefined');
const heroReady = loadImage(`${assets}bench/hero.png?ver=${APP_VERSION}`);
const deviceReady = detectDevice();

const form = { name: '', memo: '' };
let nth = 0;
let loaded = null; // { project, deckMap }
let controller = null;

// ---------------------------------------------------------------------------
// 小さな部品
// ---------------------------------------------------------------------------

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return n;
}

function show(...kids) {
  root.replaceChildren(...kids.filter(Boolean));
  window.scrollTo(0, 0);
}

const brand = (...right) => el('header', { class: 'brand' }, el('b', {}, 'VERMILION STUDIO'), el('span', {}, T.eyebrow), ...right);

// 途中で画面が落ちたことに、開き直したときに気づくためのメモ
const runMemo = {
  write(data) {
    try {
      sessionStorage.setItem(RUN_KEY, JSON.stringify(data));
    } catch (_) {}
  },
  read() {
    try {
      return JSON.parse(sessionStorage.getItem(RUN_KEY) || 'null');
    } catch (_) {
      return null;
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(RUN_KEY);
    } catch (_) {}
  },
};
// 自分で閉じた・戻った・アプリを切り替えたときは「落ちた」と数えない
window.addEventListener('pagehide', () => runMemo.clear());
document.addEventListener('visibilitychange', () => {
  const m = runMemo.read();
  if (m) runMemo.write({ ...m, hidden: document.visibilityState !== 'visible' });
});

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = el('textarea', { value: text, readOnly: true, style: 'position:fixed;top:0;left:0;opacity:0;font-size:16px' });
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (__) {}
    ta.remove();
    return ok;
  }
}

// ---------------------------------------------------------------------------
// 1. はじめの画面
// ---------------------------------------------------------------------------

function nameFields(onChange) {
  const field = (key, label, ph, max) =>
    el(
      'label',
      { class: 'field' },
      el('span', {}, label),
      el('input', {
        type: 'text',
        value: form[key],
        placeholder: ph,
        maxLength: max,
        autocomplete: 'off',
        enterKeyHint: 'done',
        name: key,
        oninput: (e) => {
          form[key] = e.target.value.replace(/\s+/g, ' ').slice(0, max);
          onChange?.();
        },
        onkeydown: (e) => {
          if (e.key === 'Enter' && !e.isComposing) e.target.blur();
        },
      })
    );
  return el('div', { class: 'fields' }, field('name', T.name, T.namePh, 40), field('memo', T.memo, T.memoPh, 40));
}

const conditionList = () =>
  el(
    'dl',
    { class: 'conds' },
    conditionRows(T, cfg).map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))
  );

async function showStart(message = '') {
  const device = await deviceReady;
  if (!form.name && device.model) form.name = device.model;
  show(
    brand(),
    el('img', { class: 'hero', src: `${assets}bench/hero.png?ver=${APP_VERSION}`, alt: '', width: 220, height: 220 }),
    el('h1', {}, cfg.name || T.lead),
    cfg.name ? el('p', { class: 'lead' }, T.lead) : null,
    message ? el('p', { class: 'note bad', role: 'alert' }, message) : null,
    nameFields(),
    el('p', { class: 'hint' }, T.optional),
    canEncode ? null : el('p', { class: 'note' }, T.noEncoder),
    el('button', { class: 'btn main', type: 'button', id: 'vsb-start', onclick: startRun }, T.start),
    el('p', { class: 'hint' }, T.tips),
    el('section', { class: 'box' }, el('h2', {}, T.cond), conditionList()),
    el('p', { class: 'hint' }, T.leadSub)
  );
}

// ---------------------------------------------------------------------------
// 2. 測定
// ---------------------------------------------------------------------------

function progressView() {
  const canvas = el('canvas', { class: 'stage', width: 720, height: 1280 });
  const title = el('h1', { 'aria-live': 'polite' }, T.prep);
  const bar = el('i');
  const sub = el('p', { class: 'sub' }, '\u00a0');
  const view = {
    canvas,
    set(text, ratio, detail) {
      if (title.textContent !== text) title.textContent = text;
      bar.style.width = `${Math.round(Math.max(0, Math.min(1, ratio || 0)) * 100)}%`;
      sub.textContent = detail || '\u00a0';
    },
  };
  show(
    brand(),
    el('div', { class: 'run' }, canvas),
    title,
    el('div', { class: 'bar' }, bar),
    sub,
    el('p', { class: 'hint' }, T.keep),
    el('button', { class: 'btn quiet', type: 'button', onclick: () => controller?.abort() }, T.cancel)
  );
  return view;
}

async function fetchWithProgress(url, onProgress, signal) {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body?.getReader) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(total ? Math.min(1, got / total) : 0, got);
  }
  return new Blob(parts).arrayBuffer();
}

async function sha256Hex(buf) {
  if (!crypto?.subtle) return null; // http のサイトでは使えない（サーバー側の確認だけになる）
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 測る内容を読み込む。2回目からは読み込んだ物を使い回す */
async function loadContent(view, signal) {
  if (loaded) return loaded;
  const buf = await fetchWithProgress(cfg.fileUrl, (p, got) => view.set(T.download, p * 0.7, `${(got / 1048576).toFixed(1)}MB`), signal);
  const sum = await sha256Hex(buf);
  if (sum && sum !== cfg.sha256) throw Object.assign(new Error(T.hashBad), { shown: true });
  const [{ importProjectZip }, { setStageSize }, { ensureVideoFrames }] = await Promise.all([
    import('./projectArchive.js?ver=8.4.2'),
    import('./renderer.js?ver=8.4.2'),
    import('./audio.js?ver=8.4.2'),
  ]);
  const project = await importProjectZip(new File([buf], cfg.zipName || 'test.zip', { type: 'application/zip' }), {
    onProgress: ({ progress }) => view.set(T.prep, 0.7 + 0.2 * (progress || 0)),
  });
  if (signal.aborted) throw new DOMException('中止', 'AbortError');
  if (!project.audioData || !(project.audioData.duration > 0)) throw new Error('音源がありません');
  setStageSize(project.stageSize);
  const deckMap = Object.fromEntries(project.deck.map((a) => [a.id, a]));
  // 測る範囲に出る動画のコマは、先に取り出しておく（スタジオの再生前の準備と同じ）
  const { start, length } = cfg.recipe;
  const used = new Set();
  for (const c of project.clips) {
    if (!(c.startTime < start + length && c.endTime > start)) continue;
    for (const id of [c.assetId, ...(c.assetSwaps || []).map((s) => s?.assetId)]) if (deckMap[id]?.isVideo) used.add(id);
  }
  let i = 0;
  for (const id of used) {
    view.set(T.prep, 0.9 + (0.1 * i++) / used.size, `${i}/${used.size}`);
    await ensureVideoFrames(deckMap[id], { priority: true, retry: 'user' });
    if (signal.aborted) throw new DOMException('中止', 'AbortError');
  }
  loaded = { project, deckMap };
  return loaded;
}

async function runPreview(view, content, signal) {
  const { measurePreview } = await import('./benchLinkPreview.js?ver=8.4.2');
  const { start, length } = cfg.recipe;
  for (let tries = 0; ; tries++) {
    if (document.visibilityState !== 'visible') {
      await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
      continue;
    }
    try {
      return await measurePreview({ canvas: view.canvas, ...content, start, length, signal, onProgress: (p) => view.set(T.stPreview, p) });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      if (err?.hidden && tries < 2) continue; // 画面が隠れたら、戻ってきてから測り直す
      return { error: err?.hidden ? 'hidden' : String(err?.message || err) };
    }
  }
}

// exporter.js が「この端末で動いた圧縮の渡し方」を覚えておく場所（exporter.js の WC_STRATEGY_KEY と同じ）
const STRATEGY_KEY = 'vermilion_studio_wc_strategy2';

/**
 * 書き出しを測る。初めての端末では、動く圧縮の渡し方を探す待ち時間（数秒）が1回目の時間に混ざり、
 * 2回目より遅く出る。探し直しが起きたときは、見つかった渡し方でもう1回測り、そちらを結果にする。
 * 覚えた値は最後に元へ戻す（この画面を開いても、スタジオの保存データを変えない）。
 */
async function runExport(view, content, signal, missing) {
  let before = null;
  try {
    before = localStorage.getItem(STRATEGY_KEY);
  } catch (_) {}
  try {
    const first = await exportOnce(view, content, signal, missing);
    if (first.error || !first.triedStrategies?.length) return first;
    const second = await exportOnce(view, content, signal, []);
    return second.error ? first : second;
  } finally {
    try {
      if (before === null) localStorage.removeItem(STRATEGY_KEY);
      else localStorage.setItem(STRATEGY_KEY, before);
    } catch (_) {}
  }
}

async function exportOnce(view, { project, deckMap }, signal, missing) {
  if (!canEncode) return { error: 'encoder' };
  const { exportCanvasVideo } = await import('./exporter.js?ver=8.4.2');
  const { start, length, fps, runs } = cfg.recipe;
  try {
    const res = await exportCanvasVideo({
      benchmark: { parallel: runs?.[0]?.parallel || 'auto', fps, label: `${cfg.code} ／ ${cfg.cond}` },
      audioData: project.audioData,
      clips: project.clips,
      deckMap,
      mutedLanes: project.mutedLanes,
      soloLanes: project.soloLanes,
      bgConfig: project.bgConfig,
      fps,
      sizeLimitEnabled: false,
      exportResolution: cfg.resolution,
      startTime: start,
      endTime: start + length,
      bpm: project.bpm,
      beatOffset: project.beatOffset,
      effectSets: project.effectSets,
      signal,
      onVideosMissing: (names) => missing.push(...names),
      onProgress: (p, _detail, info) => {
        const has = info && info.total;
        const eta = has && typeof info.etaSec === 'number' && info.done > 3 ? ` ／ ${T.eta(formatSec(T, Math.ceil(info.etaSec)))}` : '';
        view.set(T.stExport, p, has ? `${T.frames(info.done, info.total)}${eta}` : '');
      },
    });
    URL.revokeObjectURL(res.url); // 動画は測るためだけに作る。残さない
    if (!res.bench) return { error: 'encoder' };
    return res.bench;
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) throw err;
    const message = String(err?.message || err).slice(0, 200);
    // 圧縮の部品が無い・その形式に対応していない（Firefox など）ときは、分かる言葉にする。元の文はくわしい結果に残す
    return /(Audio|Video)Encoder.*(unavailable|unsupported|未対応)|(unavailable|unsupported).*(Audio|Video)Encoder/i.test(message) ? { error: 'encoder', detail: message } : { error: message };
  }
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function buildResult({ preview, exported, missing = [], measuredAt = stamp(), count = nth, name = form.name, memo = form.memo }) {
  const device = await deviceReady;
  return {
    format: 'vermilion-benchmark-result',
    v: 1,
    code: cfg.code,
    url: cfg.url,
    tag: cfg.tag,
    cond: cfg.cond,
    content: cfg.content,
    standardId: cfg.standardId,
    zipName: cfg.zipName,
    sha256: cfg.sha256,
    recipe: cfg.recipe,
    resolution: cfg.resolution,
    appVersion: cfg.appVersion,
    measuredAt,
    nth: count,
    device: { ...device, name: name.trim(), memo: memo.trim() },
    preview,
    export: exported,
    missingVideos: missing,
  };
}

async function startRun() {
  if (controller) return;
  controller = new AbortController();
  const { signal } = controller;
  const view = progressView();
  let wake = null;
  try {
    wake = await navigator.wakeLock?.request('screen').catch(() => null);
    let content;
    try {
      content = await loadContent(view, signal);
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) throw err;
      console.error('[VST bench]', err);
      await showStart(err?.shown ? err.message : `${T.loadFail}（${String(err?.message || err).slice(0, 120)}）`);
      return;
    }
    view.set(T.stPreview, 0);
    const missing = [];
    const preview = await runPreview(view, content, signal);
    view.set(T.stExport, 0);
    // ここから先で画面が落ちたら、開き直したときにプレビューの結果だけでも出せるようにする
    runMemo.write({ stage: 'export', preview, name: form.name, memo: form.memo, measuredAt: stamp(), hidden: false });
    const exported = await runExport(view, content, signal, missing);
    runMemo.clear();
    view.set(T.stFinish, 1);
    nth += 1;
    await showResult(await buildResult({ preview, exported, missing }));
  } catch (err) {
    runMemo.clear();
    if (!(err?.name === 'AbortError' || signal.aborted)) console.error('[VST bench]', err);
    await showStart(err?.name === 'AbortError' || signal.aborted ? T.cancelled : String(err?.message || err));
  } finally {
    controller = null;
    wake?.release?.().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 3. 結果
// ---------------------------------------------------------------------------

async function showResult(result, note = '') {
  const hero = await heroReady;
  const p = result.preview;
  const e = result.export;
  const card = (cls, label, big, unit, line, error) =>
    el(
      'div',
      { class: `fig ${cls}` },
      el('span', {}, label),
      error ? el('strong', { class: 'fail' }, T.failed) : el('strong', {}, big, el('small', {}, unit)),
      el('em', {}, error ? T.why[error] || error : line)
    );
  const img = el('img', { class: 'shot', alt: T.result, width: 1080, height: 1350 });
  const textBox = el('textarea', { class: 'text', readOnly: true, rows: 8, 'aria-label': T.copyText });
  const status = el('p', { class: 'hint', role: 'status' });
  const detail = el('textarea', { class: 'text', readOnly: true, rows: 12, 'aria-label': T.detail });
  const fileName = `vst-bench_${result.code}.png`;
  let file = null;
  let blobUrl = '';
  const shareBtn = el('button', { class: 'btn main', type: 'button', id: 'vsb-share' }, T.share);
  const xBtn = el('a', { class: 'btn', id: 'vsb-x', target: '_blank', rel: 'noopener' }, T.postX);
  const saveBtn = el('a', { class: 'btn', id: 'vsb-save', download: fileName }, T.save);
  const copyBtn = el('button', { class: 'btn', type: 'button', id: 'vsb-copy' }, T.copyText);

  const say = (msg) => {
    status.textContent = msg;
  };
  let renderSeq = 0;
  const refresh = async () => {
    const seq = ++renderSeq;
    result.device.name = form.name.trim();
    result.device.memo = form.memo.trim();
    const text = shareText(T, result);
    textBox.value = text;
    detail.value = detailText(result);
    // x.com の投稿画面は画像を受け取れないので、文とリンクだけ（リンクにはカードの絵が付く）
    xBtn.href = `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
    const blob = await new Promise((r) => drawResultImage(T, result, hero).toBlob(r, 'image/png'));
    if (seq !== renderSeq || !blob) return;
    file = new File([blob], fileName, { type: 'image/png' });
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(blob);
    img.src = blobUrl;
    saveBtn.href = blobUrl;
    shareBtn.hidden = !canSharePreparedFile(file);
    shareNote.hidden = shareBtn.hidden;
  };
  const shareNote = el('p', { class: 'hint' }, T.shareNote);
  shareBtn.addEventListener('click', () => {
    // タップの文脈が切れないよう、コピーの完了は待たずにシェアを開く
    const text = textBox.value;
    copyToClipboard(text);
    const both = { files: [file], text };
    let data = both;
    try {
      if (!navigator.canShare(both)) data = { files: [file] };
    } catch (_) {
      data = { files: [file] };
    }
    let sharing;
    try {
      sharing = navigator.share(data);
    } catch (err) {
      sharing = Promise.reject(err);
    }
    Promise.resolve(sharing).catch((err) => {
      if (err?.name !== 'AbortError') say(T.shareFail);
    });
  });
  copyBtn.addEventListener('click', async () => {
    const ok = await copyToClipboard(textBox.value);
    copyBtn.textContent = ok ? T.copied : T.copyText;
    say(ok ? '' : T.copyFail);
    setTimeout(() => (copyBtn.textContent = T.copyText), 2000);
  });
  const copyDetail = el('button', { class: 'btn', type: 'button' }, T.copyDetail);
  copyDetail.addEventListener('click', async () => {
    const ok = await copyToClipboard(detail.value);
    copyDetail.textContent = ok ? T.copied : T.copyDetail;
    setTimeout(() => (copyDetail.textContent = T.copyDetail), 2000);
  });

  let timer = 0;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 250);
  };
  await refresh();
  show(
    brand(result.nth > 1 ? el('span', { class: 'nth' }, T.nth(result.nth)) : null),
    el('h1', {}, T.result),
    note ? el('p', { class: 'note bad' }, note) : null,
    el(
      'div',
      { class: 'figs' },
      card('teal', T.preview, String(p.fps), `fps ${T.avg}`, p.error ? '' : T.grade[smoothGrade(p.fps)], p.error),
      card('gold', T.export, String(e.score), T.score, e.error ? '' : T.clipIn(formatSec(T, e.frames / e.targetFps), formatSec(T, e.renderSec)), e.error)
    ),
    !p.error && p.hz < 45 ? el('p', { class: 'note' }, T.slowHz) : null,
    nameFields(later),
    img,
    shareBtn,
    shareNote,
    xBtn,
    el('div', { class: 'pair' }, saveBtn, copyBtn),
    status,
    el('p', { class: 'hint' }, T.saveNote),
    textBox,
    el('details', {}, el('summary', {}, T.detail), detail, copyDetail),
    el('p', { class: 'hint' }, T.compare),
    el('button', { class: 'btn quiet', type: 'button', id: 'vsb-again', onclick: startRun }, T.again)
  );
}

// ---------------------------------------------------------------------------

async function boot() {
  const crashed = runMemo.read();
  runMemo.clear();
  if (crashed?.stage === 'export' && crashed.preview && !crashed.hidden) {
    form.name = crashed.name || '';
    form.memo = crashed.memo || '';
    nth = 1;
    await showResult(await buildResult({ preview: crashed.preview, exported: { error: 'crash' }, measuredAt: crashed.measuredAt }), T.crashNote);
  } else {
    await showStart();
  }
  window.__vsbReady = true;
}
boot();
