// VERMILION STUDIO — バーミリオンハブ「公式サンプル」クライアント (v8.1.4)
//
// ハブ v1.4.8 の GET ?api=samples と対になる読み取り専用モジュール。
// 契約 (ハブ側と厳密に一致させること):
//   GET {ハブベース}?api=samples → 200 JSON
//   {"version":1,"samples":[{"title":"表示名","file":"xxx.zip",
//     "size":123456,"updated":"ISO8601","url":"projects/xxx.zip"}]}
//   url はハブベース相対。サンプル印の付いたプロジェクトだけが返る。
//
// ハブベースの既定は location.origin のルート (ハブ配下の versions/<版>/
// でも WordPress の /vs/ でも、同一オリジンなら同じ窓口に届く)。
// このモジュールは取得と整形だけを担い、プロジェクトの保存形式には
// 一切関与しない。開いたサンプルの編集は端末側の自動保存行きで、
// ハブへ書き戻す経路は存在しない。

export const HUB_SAMPLES_API_VERSION = 1;

/** 既定のハブベース: オリジンのルート (末尾スラッシュ付き)。 */
export function defaultHubBase(origin) {
  const o = String(origin || '').replace(/\/+$/, '');
  return o ? `${o}/` : '/';
}

/** ハブベース正規化: 末尾スラッシュを1つに揃える。 */
export function normalizeHubBase(base) {
  const b = String(base || '').trim();
  if (!b) return '/';
  return b.replace(/\/+$/, '') + '/';
}

/** サンプル一覧の取得 URL。 */
export function hubSamplesApiUrl(base) {
  return `${normalizeHubBase(base)}?api=samples`;
}

/**
 * 応答 JSON を検証して表示用の一覧に整形する純関数。
 * 形式が契約と違う場合は理由つきで throw する (呼び出し側が理由を
 * 表示して終わる。無言で固まらないための要)。
 * 返り値: [{ title, file, size, updated, url }] (url は応答のまま=
 * ハブベース相対。絶対化は resolveSampleUrl で行う)。
 */
export function parseSamplesResponse(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('サンプル一覧の形式が不正です（オブジェクトではありません）');
  }
  if (Number(json.version) !== HUB_SAMPLES_API_VERSION) {
    throw new Error(`サンプル一覧のバージョンが未対応です（version=${String(json.version ?? 'なし')}）`);
  }
  if (!Array.isArray(json.samples)) {
    throw new Error('サンプル一覧の形式が不正です（samples が配列ではありません）');
  }
  const out = [];
  for (const raw of json.samples) {
    if (!raw || typeof raw !== 'object') continue;
    const file = String(raw.file || '');
    const url = String(raw.url || '');
    if (!file || !url) continue;
    const title = String(raw.title || '').trim() || file.replace(/\.zip$/i, '');
    const size = Number(raw.size);
    out.push({
      title,
      file,
      size: Number.isFinite(size) && size > 0 ? Math.floor(size) : 0,
      updated: String(raw.updated || ''),
      url,
    });
  }
  return out;
}

/** サンプルの url (ハブベース相対) を絶対 URL に解決する。 */
export function resolveSampleUrl(base, sample) {
  const url = String(sample?.url || '');
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return normalizeHubBase(base) + url.replace(/^\/+/, '');
}

/**
 * ハブからサンプル一覧を取得する。fetch の実装は差し替え可能
 * (テスト用)。HTTP エラー・通信エラー・形式不正はいずれも理由を
 * 持つ Error で reject する。
 */
export async function fetchHubSamples(base, fetchImpl) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new Error('この環境では通信（fetch）が使えません');
  const apiUrl = hubSamplesApiUrl(base);
  let res;
  try {
    res = await doFetch(apiUrl, { credentials: 'same-origin' });
  } catch (err) {
    throw new Error(`ハブへ接続できませんでした（${err?.message || '通信エラー'}）`);
  }
  if (!res || !res.ok) {
    throw new Error(`ハブがエラーを返しました（HTTP ${res ? res.status : '応答なし'}）`);
  }
  let json;
  try {
    json = await res.json();
  } catch (_) {
    throw new Error('サンプル一覧の形式が不正です（JSONとして読めませんでした）');
  }
  return parseSamplesResponse(json);
}

/** 一覧表示用のサイズ表記。 */
export function formatSampleSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/** 一覧表示用の更新日時表記 (ISO8601 → ローカル表記。解釈できなければ原文)。 */
export function formatSampleUpdated(iso) {
  const s = String(iso || '');
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const pad = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
