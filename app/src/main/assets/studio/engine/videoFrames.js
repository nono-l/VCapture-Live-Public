// ---------------------------------------------------------------------------
// 動画素材のコマの読み取りと、読み込み状態の管理（v8.2.1〜）
//
// v8.2.0 までの読み取りは「画面に置かない <video> の loadeddata を待つ →
// 止めたまま1コマずつシークして写す」だけだった。iPhone の Safari は、
// 再生していない動画の中身を先に読まないことがあり（節電モードでなくても
// 起きる）、loadeddata が来ないまま時間切れになる。しかも一度失敗した素材は
// 二度と読み直されず、画面には何も出ないので「動画が透明」に見えていた。
//
// ここでは読み取りを2段にする。
//  (1) mediabunny（WebCodecs）でファイルを直接読む。<video> を使わないので
//      再生の許可も画面への表示も要らない。H.264 / HEVC などはここで済む。
//  (2) (1) が使えない端末・形式だけ、ミュート再生で起こした <video> から写す。
//      再生を断られたら「タップ待ち」にし、次のタップの中で起こして続ける。
//
// 待ちはすべて上限つき。どの段階で止まったかを asset._videoLoad に残し、
// 画面と記録の両方で理由が分かるようにする。このファイルは audio.js から
// 読み込まれる側で、audio.js / app.js には依存しない。
// ---------------------------------------------------------------------------

const DECODER_IMPORT_TIMEOUT_MS = 8000;
const DECODER_OPEN_TIMEOUT_MS = 8000;
const DECODER_FRAME_TIMEOUT_MS = 8000;
const ELEMENT_GESTURE_WAIT_MS = 2500;
const ELEMENT_SEEK_TIMEOUT_MS = 700;
const ELEMENT_PRESENT_WAIT_MS = 120;
const ELEMENT_PLAY_STALL_MS = 4000;
// これより大きいファイルは、メモリ上へ写さず元の Blob をそのまま使う
const IN_MEMORY_COPY_MAX_BYTES = 64 * 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class VideoLoadError extends Error {
  constructor(code, message, detail = '') {
    super(message);
    this.name = 'VideoLoadError';
    this.code = code; // 'codec' | 'gesture' | 'timeout' | 'bytes' | 'decode'
    this.detail = detail;
  }
}

function withTimeout(promise, ms, label) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new VideoLoadError('timeout', `${label}が${Math.round(ms / 1000)}秒以内に終わりませんでした`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

// --- 読み込み状態 -----------------------------------------------------------

const listeners = new Set();

/** 状態が変わるたびに fn(asset, load) を呼ぶ。戻り値で解除する。 */
export function subscribeVideoLoad(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitVideoLoad(asset) {
  for (const fn of [...listeners]) {
    try {
      fn(asset, asset?._videoLoad || null);
    } catch (err) {
      console.warn('[VERMILION] video load subscriber failed:', err);
    }
  }
}

/**
 * 素材の読み込み状態。素材オブジェクトは名前変更などで {...asset} と複製される
 * ので、状態と結果は素材に直接ではなくこの入れ物に持たせ、複製どうしで共有する
 * （複製後に抽出が終わっても、複製側が結果を受け取れる）。
 */
export function videoLoadOf(asset) {
  if (!asset) return null;
  if (!asset._videoLoad) {
    asset._videoLoad = {
      status: 'idle', // idle / queued / reading / ready / failed
      progress: 0,
      stage: '',
      via: '',
      code: '',
      message: '',
      detail: '',
      attempts: 0,
      failedAt: 0,
      promise: null,
      entry: null,
      result: null,
    };
  }
  return asset._videoLoad;
}

const CODEC_LABELS = {
  mp4v: 'MPEG-4 Part 2',
  avc1: 'H.264',
  avc3: 'H.264',
  avc: 'H.264',
  hvc1: 'HEVC',
  hev1: 'HEVC',
  hevc: 'HEVC',
  av01: 'AV1',
  av1: 'AV1',
  vp09: 'VP9',
  vp9: 'VP9',
  apch: 'ProRes',
  apcn: 'ProRes',
  ap4h: 'ProRes',
};
const codecLabel = (c) => (c ? CODEC_LABELS[String(c).toLowerCase()] || String(c) : '');

/** MP4 / MOV の stsd から映像の形式名（avc1 / mp4v など）を拾う。分からなければ ''。 */
export function sniffMp4VideoCodec(bytes) {
  for (let i = 4; i + 20 < bytes.length; i++) {
    if (bytes[i] !== 0x73 || bytes[i + 1] !== 0x74 || bytes[i + 2] !== 0x73 || bytes[i + 3] !== 0x64) continue;
    const fourcc = String.fromCharCode(bytes[i + 16], bytes[i + 17], bytes[i + 18], bytes[i + 19]);
    if (CODEC_LABELS[fourcc]) return fourcc;
  }
  return '';
}

// --- <video> 要素の用意 -----------------------------------------------------
//
// iOS では、タップの中で一度 play() した <video> は、その後 src を替えても
// 続けて再生できる。タップ待ちになったら次のタップで3本だけ起こして取っておき、
// 以後の読み取りで使い回す（同時抽出の最大数と同じ。少ないと、あぶれた1本が
// 許可の無い <video> で読もうとして、またタップ待ちになる）。

const blessedPool = [];
const BLESSED_MAX = 3;

function createHiddenVideo() {
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.setAttribute('aria-hidden', 'true');
  video.preload = 'auto';
  video.disableRemotePlayback = true;
  // 画面の外や display:none に置くとコマを出さない端末があるため、画面内に極小で置く
  video.style.cssText =
    'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;';
  (document.body || document.documentElement).appendChild(video);
  return video;
}

function acquireVideo() {
  const free = blessedPool.find((p) => !p.busy);
  if (free) {
    free.busy = true;
    return free;
  }
  return { video: createHiddenVideo(), busy: true, temporary: true };
}

function releaseVideo(holder) {
  const { video } = holder;
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch (_) {}
  holder.busy = false;
  if (holder.temporary) video.remove();
}

/** タップの処理の中から同期的に呼ぶこと。 */
export function blessVideoElements(blobs = []) {
  while (blessedPool.length < BLESSED_MAX) {
    blessedPool.push({ video: createHiddenVideo(), busy: false, temporary: false });
  }
  blessedPool.forEach((holder, i) => {
    if (holder.busy) {
      // 読み取りに使用中でまだ起きていない要素は、このタップで起こすだけにする
      if (holder.video.readyState < 2) holder.video.play()?.catch?.(() => {});
      return;
    }
    const blob = blobs[i] || blobs[0];
    const url = blob ? URL.createObjectURL(blob) : '';
    try {
      if (url) holder.video.src = url;
      const p = holder.video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
    if (url) setTimeout(() => URL.revokeObjectURL(url), 20000);
  });
}

const gestureWaiters = new Map(); // _videoLoad -> asset
let gestureRetry = null;
let gestureArmed = false;
let lastGestureRetryAt = -Infinity;

/** タップ待ちの素材を、次のタップで読み直す処理（audio.js が登録する）。 */
export function setGestureRetryHandler(fn) {
  gestureRetry = fn;
}

function onUserGesture(event) {
  if (event && event.isTrusted === false) return; // 本物のタップでないと再生の許可は出ない
  if (gestureWaiters.size === 0) {
    // 1回のタップは touchend → click の順に届く。どちらで許可が出るかは端末
    // しだいなので、直前の touchend で始めた分には click でも起こし直す
    if (performance.now() - lastGestureRetryAt < 1000) blessVideoElements();
    return;
  }
  lastGestureRetryAt = performance.now();
  const assets = [...gestureWaiters.values()];
  gestureWaiters.clear();
  blessVideoElements(assets.map((a) => a.mediaBlob).filter((b) => b instanceof Blob));
  for (const asset of assets) gestureRetry?.(asset);
}

export function waitForGesture(asset) {
  const load = videoLoadOf(asset);
  gestureWaiters.set(load, asset);
  if (gestureArmed || typeof document === 'undefined') return;
  gestureArmed = true;
  document.addEventListener('click', onUserGesture, { capture: true, passive: true });
  document.addEventListener('touchend', onUserGesture, { capture: true, passive: true });
}

export function forgetGestureWait(asset) {
  if (asset?._videoLoad) gestureWaiters.delete(asset._videoLoad);
}

// --- (1) WebCodecs ----------------------------------------------------------

let mediabunnyPromise = null;
function loadMediabunny() {
  if (!mediabunnyPromise) {
    mediabunnyPromise = import('/runtime/mediabunny.js').catch((err) => {
      mediabunnyPromise = null; // 通信の失敗は次の読み込みでやり直せる
      throw err;
    });
  }
  return withTimeout(mediabunnyPromise, DECODER_IMPORT_TIMEOUT_MS, '読み取り部品の読み込み');
}

async function readWithDecoder(blob, { makePlan, capture, onStage, info }) {
  if (typeof VideoDecoder === 'undefined') throw new VideoLoadError('codec', 'WebCodecs が使えません');
  onStage('読み取り部品の準備');
  const { Input, ALL_FORMATS, BlobSource, VideoSampleSink } = await loadMediabunny();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
  let samples = null;
  try {
    onStage('ファイルを開く');
    const track = await withTimeout(input.getPrimaryVideoTrack(), DECODER_OPEN_TIMEOUT_MS, 'ファイルを開く処理');
    if (!track) throw new VideoLoadError('codec', '映像が見つかりません');
    if (track.codec) info.codec = track.codec;
    if (!(await withTimeout(track.canDecode(), DECODER_OPEN_TIMEOUT_MS, '形式の確認'))) {
      throw new VideoLoadError('codec', `この端末の WebCodecs では読めない形式です（${codecLabel(info.codec) || '不明'}）`);
    }
    const first = Math.max(0, Number(await withTimeout(track.getFirstTimestamp(), DECODER_OPEN_TIMEOUT_MS, '開始位置の確認')) || 0);
    const end = Number(await withTimeout(track.computeDuration(), DECODER_OPEN_TIMEOUT_MS, '長さの確認')) || 0;
    const plan = makePlan(end, track.displayWidth, track.displayHeight);
    onStage('コマの読み取り');
    const sink = new VideoSampleSink(track);
    samples = sink.samplesAtTimestamps(plan.times.map((t) => Math.max(first, t)));
    let drawn = 0;
    for (let i = 0; i < plan.times.length; i++) {
      const step = await withTimeout(samples.next(), DECODER_FRAME_TIMEOUT_MS, 'コマの読み取り');
      if (step.done) break;
      const sample = step.value;
      if (sample) {
        try {
          await capture(i, (ctx, w, h) => sample.draw(ctx, 0, 0, w, h));
          drawn++;
        } finally {
          sample.close();
        }
      }
    }
    if (drawn === 0) throw new VideoLoadError('decode', 'コマを1枚も読み取れませんでした');
    return plan;
  } finally {
    try {
      const closing = samples?.return?.();
      if (closing && typeof closing.catch === 'function') closing.catch(() => {});
    } catch (_) {}
    try {
      input.dispose();
    } catch (_) {}
  }
}

// --- (2) 起こした <video> ---------------------------------------------------

function describeVideo(video) {
  const err = video.error;
  return `readyState=${video.readyState} networkState=${video.networkState}${err ? ` error=${err.code}${err.message ? `(${err.message})` : ''}` : ''}`;
}

async function readWithElement(blob, { makePlan, capture, onStage, loadTimeoutMs, info }) {
  const holder = acquireVideo();
  const { video } = holder;
  const url = URL.createObjectURL(blob);
  let refused = false;
  let failed = false;
  const onError = () => {
    failed = true;
  };
  const tryPlay = () => {
    try {
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err?.name === 'NotAllowedError') refused = true;
        });
      }
    } catch (_) {}
  };
  const elementError = () =>
    new VideoLoadError(
      video.error?.code === 4 || video.error?.code === 3 ? 'codec' : 'decode',
      '動画ファイルの読み込みに失敗しました',
      describeVideo(video)
    );
  // 届いたコマの時刻。requestVideoFrameCallback が無い環境では null のまま
  const hasRvfc = typeof video.requestVideoFrameCallback === 'function';
  let presented = null;
  let watching = true;
  const watch = () => {
    if (!hasRvfc) return;
    video.requestVideoFrameCallback((_, meta) => {
      presented = Number(meta?.mediaTime);
      if (watching) watch();
    });
  };

  try {
    onStage('動画を起こす');
    video.addEventListener('error', onError);
    video.src = url;
    video.load();
    watch();
    tryPlay();
    const startedAt = performance.now();
    while (!(video.readyState >= 2)) {
      if (failed || video.error) throw elementError();
      const waited = performance.now() - startedAt;
      if (refused && waited > Math.min(ELEMENT_GESTURE_WAIT_MS, loadTimeoutMs)) {
        throw new VideoLoadError('gesture', 'タップ待ちです', describeVideo(video));
      }
      if (waited > loadTimeoutMs) {
        throw new VideoLoadError('timeout', '動画ファイルの読み込みがタイムアウトしました', describeVideo(video));
      }
      await sleep(30);
    }
    const plan = makePlan(video.duration, video.videoWidth, video.videoHeight);
    const draw = (ctx, w, h) => ctx.drawImage(video, 0, 0, w, h);
    video.pause();

    // まず1コマずつシークして写す。続けて3回「届いた」と確かめられなければ、
    // 止めたままではコマが出ない端末とみて、通し再生から写す方法へ切り替える。
    onStage('コマの読み取り');
    let misses = 0;
    let index = 0;
    for (; index < plan.times.length && misses < 3; index++) {
      const target = plan.times[index];
      let seeked = false;
      const onSeeked = () => {
        seeked = true;
      };
      presented = null;
      video.addEventListener('seeked', onSeeked);
      try {
        video.currentTime = target;
        const t0 = performance.now();
        while (!seeked && performance.now() - t0 < ELEMENT_SEEK_TIMEOUT_MS) {
          if (video.error) throw elementError();
          await sleep(8);
        }
        const t1 = performance.now();
        while (hasRvfc && seeked && presented === null && performance.now() - t1 < ELEMENT_PRESENT_WAIT_MS) await sleep(8);
      } finally {
        video.removeEventListener('seeked', onSeeked);
      }
      // 先頭のコマは起動時の再生で表示済みのことがあり、届いた印が出なくてもよい
      const arrived = video.readyState >= 2 && seeked && (!hasRvfc || presented !== null || index === 0);
      misses = arrived ? 0 : misses + 1;
      if (video.readyState >= 2) await capture(index, draw);
    }
    if (misses < 3) {
      info.via = 'video（シーク）';
      return plan;
    }

    onStage('通し再生でコマを読み取り');
    info.via = 'video（通し再生）';
    refused = false;
    presented = null;
    try {
      video.currentTime = 0;
    } catch (_) {}
    tryPlay();
    let next = 0;
    let lastT = -1;
    const playStartedAt = performance.now();
    let lastMoveAt = playStartedAt;
    while (next < plan.times.length) {
      if (video.error) throw elementError();
      if (refused) throw new VideoLoadError('gesture', 'タップ待ちです', describeVideo(video));
      // 再生は進んでいるのに「届いた印」が来ない環境では、再生位置を目安にする
      const usePresented = hasRvfc && (presented !== null || performance.now() - playStartedAt < 1000);
      const t = usePresented ? (presented === null ? -1 : presented) : video.currentTime;
      if (t > lastT + 0.001 && video.readyState >= 2) {
        lastT = t;
        lastMoveAt = performance.now();
        // 時刻 t までに来ているはずのコマを、いま見えている絵で埋める（2枚目からは同じ絵を使い回す）
        let reuse = false;
        while (next < plan.times.length && (plan.times[next] <= t + 0.02 || video.ended)) {
          await capture(next, draw, { reuse });
          reuse = true;
          next++;
        }
      } else if (video.ended) {
        break;
      } else if (performance.now() - lastMoveAt > ELEMENT_PLAY_STALL_MS) {
        break;
      }
      await sleep(4);
    }
    if (next < Math.ceil(plan.times.length / 2)) {
      throw new VideoLoadError('timeout', '動画のコマが出てきませんでした', describeVideo(video));
    }
    return plan;
  } finally {
    watching = false;
    video.removeEventListener('error', onError);
    releaseVideo(holder);
    URL.revokeObjectURL(url);
  }
}

// --- 入口 -------------------------------------------------------------------

/**
 * 動画からコマを読み取る。
 *  makePlan(rawDuration, width, height) → { times: [秒, …] , … }（写す時刻の計画）
 *  capture(index, draw(ctx, w, h))      → 1コマを受け取る（await される）
 *  reset()                              → 方法を切り替えるとき、途中のコマを捨てる
 * 戻り値は { plan, via, bytes }。読めなければ VideoLoadError を投げる。
 */
export async function readVideoFrames(blob, { makePlan, capture, reset, onStage = () => {}, loadTimeoutMs = 15000 }) {
  const info = { codec: '', via: '' };
  const notes = [];
  let bytes = null;
  let source = blob;
  onStage('ファイルの中身を読む');
  if (blob.size <= IN_MEMORY_COPY_MAX_BYTES) {
    // ブラウザ内の保存領域に置かれた Blob を直接 <video> に渡すと読めない端末が
    // あるため、いったんメモリ上へ写す。形式の印が無い Blob もここで補う。
    try {
      bytes = await withTimeout(blob.arrayBuffer(), loadTimeoutMs, 'ファイルの中身を読む処理');
    } catch (err) {
      throw new VideoLoadError('bytes', '動画ファイルの中身を読み出せませんでした', `${err?.name || ''} ${err?.message || err}`.trim());
    }
    const type = /^video\//.test(blob.type) ? blob.type : 'video/mp4';
    source = new Blob([bytes], { type });
    info.codec = sniffMp4VideoCodec(new Uint8Array(bytes));
  }
  if (!(blob.size > 0)) throw new VideoLoadError('bytes', '動画ファイルの中身が空です');

  const describe = () =>
    [
      `形式=${codecLabel(info.codec) || '不明'}`,
      `${(blob.size / (1024 * 1024)).toFixed(1)}MB`,
      `WebCodecs=${typeof VideoDecoder === 'undefined' ? 'なし' : 'あり'}`,
      ...notes,
    ].join(' / ');

  try {
    const plan = await readWithDecoder(source, { makePlan, capture, onStage, info });
    return { plan, via: 'WebCodecs', bytes, detail: describe() };
  } catch (err) {
    notes.push(`直接読み取り: ${err?.message || err}`);
    reset();
  }
  try {
    const plan = await readWithElement(source, { makePlan, capture, onStage, loadTimeoutMs, info });
    return { plan, via: info.via, bytes, detail: describe() };
  } catch (err) {
    // H.264 はどの端末でも読めるはずの形式なので、「形式が読めない」とは断定せず、
    // 次の再生などで読み直せる失敗として扱う（ブラウザは別の理由でも error=4 を返す）
    const knownPlayable = codecLabel(info.codec) === 'H.264';
    const code = err?.code === 'codec' && knownPlayable ? 'decode' : err?.code || 'decode';
    notes.push(`動画再生: ${err?.message || err}${err?.detail ? `（${err.detail}）` : ''}`);
    const label = codecLabel(info.codec);
    const message =
      code === 'codec'
        ? `この端末では読めない動画の形式です${label ? `（${label}）` : ''}。H.264 の MP4 に変換すると使えます`
        : code === 'gesture'
        ? '画面をタップすると読み込みます'
        : code === 'timeout'
        ? '動画の読み込みが時間内に終わりませんでした'
        : '動画を読み込めませんでした';
    throw new VideoLoadError(code, message, describe());
  }
}
