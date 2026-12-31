/**
 * v8.3.0: 書き出しベンチマークの共通部品（benchmarkModal.js から切り出し）。
 * スタジオ内のベンチマークと、短縮リンクのベンチマーク（benchLinkPage.js）が同じ解釈を使う。
 */

export function deviceSummary() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const ua = String(nav.userAgent || '');
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : 'その他';
  const browser = /CriOS|Chrome\//.test(ua) && !/Edg\//.test(ua) ? 'Chrome' : /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'その他';
  return { os, browser, cores: nav.hardwareConcurrency || '?', memory: nav.deviceMemory || null, ua };
}

/** 計測レシピ（"format":"vermilion-benchmark"）を読む。dur は曲の長さ（秒）。形式が違えば例外 */
export function parseBenchmarkRecipe(text, dur) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const i0 = t.indexOf('{');
  const i1 = t.lastIndexOf('}');
  if (i0 < 0 || i1 < i0) throw new Error('JSON（{ … }）が見つかりません');
  // 説明の例をそのまま写したときの // コメントを取り除く（文字列の中の // は残す）
  const body = t
    .slice(i0, i1 + 1)
    .split('\n')
    .map((line) => {
      let q = 0;
      for (let k = 0; k < line.length - 1; k++) {
        if (line[k] === '"' && line[k - 1] !== '\\') q ^= 1;
        else if (!q && line[k] === '/' && line[k + 1] === '/') return line.slice(0, k);
      }
      return line;
    })
    .join('\n');
  const r = JSON.parse(body);
  if (r.format !== 'vermilion-benchmark') throw new Error('format が "vermilion-benchmark" ではありません');
  if (!Array.isArray(r.runs) || !r.runs.length) throw new Error('runs（計測する回の一覧）がありません');
  if (r.runs.length > 8) throw new Error('runs は8回までにしてください');
  const rs = Math.max(0, Math.min(Math.max(0, dur - 0.5), Number(r.start) || 0));
  const len = Math.max(0.5, Math.min(120, Number(r.length) || (Number(r.end) > 0 ? Number(r.end) - rs : 5)));
  const re = Math.min(dur, rs + len);
  const fps = r.fps ? Math.max(1, Math.min(60, Math.round(Number(r.fps)))) : null;
  const pick = (v, allowed) => (allowed.includes(v) ? v : undefined);
  const specs = r.runs.map((x, k) => {
    const bench = { parallel: pick(x.parallel, ['auto', 'off']) || 'auto' };
    const sh = pick(x.shadow, ['full', 'lite', 'off']);
    if (sh && sh !== 'full') bench.shadow = sh;
    const bl = pick(x.blur, ['native', 'canvas2d', 'webgl']);
    if (bl && bl !== 'native') bench.blur = bl;
    if (x.shadowCpu === true || x.shadowCpu === false) bench.shadowCpu = x.shadowCpu;
    const key = String(x.key || `r${k + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `r${k + 1}`;
    return { key: k === 0 ? 'std' : key === 'std' ? `r${k + 1}` : key, name: String(x.name || key).slice(0, 40), bench };
  });
  return { specs, start: rs, end: re, fps, purpose: String(r.purpose || '').slice(0, 300), raw: r };
}
