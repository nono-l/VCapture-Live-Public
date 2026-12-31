/**
 * shareFile.js — 書き出し結果の渡し方（v8.1.20、v8.1.21で無反応対策）。
 *
 * スマホでは「ダウンロード」してもどこへ行ったか分からない人が多いため、
 * Web Share API（files付き）で渡せる環境ではシェアを主にする。
 *
 * v8.1.21 の要点（実機で225.8MBの比較動画のシェアが無反応だった件）:
 * - File は書き出し完了時に1回だけ事前生成し（makeShareFile）、
 *   押下時はその同じ File を同期的に navigator.share へ渡す
 *   （sharePreparedFile）。押下のたびに巨大な Blob から File を
 *   作り直したり、canShare 判定でさらに作り直したりしない。
 *   非同期処理を挟まないのでユーザー操作の文脈（transient activation）
 *   も切れない。
 * - 結果は黙らせない。AbortError も「キャンセル」として戻り値に
 *   エラー名とメッセージを付け、呼び出し側が必ず画面に表示する。
 *   iOS ではシートが出る前に大きさ・メモリ都合で AbortError に
 *   なることがあり、本当のキャンセルと区別できないため。
 */

export function makeShareFile(blob, name) {
  try {
    return new File([blob], name, { type: blob.type || 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** 事前生成済みの File でシェア可能か判定する（File を作り直さない）。 */
export function canSharePreparedFile(file) {
  if (!file) return false;
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function canShareFile(blob, name) {
  return canSharePreparedFile(makeShareFile(blob, name));
}

function shareResultFromError(err) {
  const errorName = (err && err.name) || 'Error';
  const message = (err && err.message) || String(err);
  if (errorName === 'AbortError') {
    return { status: 'cancelled', errorName, message };
  }
  return { status: 'failed', errorName, message };
}

/**
 * 事前生成済みの File でシェアシートを開く。
 * navigator.share の呼び出し自体は同期的に行う（呼び出し側は
 * クリックハンドラの中で await を挟まずにこれを呼ぶこと）。
 * 戻り値: Promise<{ status: 'shared' | 'cancelled' | 'failed',
 *                    errorName?: string, message?: string }>
 */
export function sharePreparedFile(file, title = '') {
  if (!file || !canSharePreparedFile(file)) {
    return Promise.resolve({
      status: 'failed',
      errorName: 'NotSupportedError',
      message: 'この環境ではファイルのシェアに対応していません',
    });
  }
  let promise;
  try {
    promise = navigator.share(title ? { title, files: [file] } : { files: [file] });
  } catch (err) {
    return Promise.resolve(shareResultFromError(err));
  }
  return Promise.resolve(promise).then(
    () => ({ status: 'shared' }),
    (err) => shareResultFromError(err),
  );
}

/**
 * Blob からその場で File を作ってシェアする従来形。
 * 大きいファイルでは makeShareFile で事前生成して sharePreparedFile を使うこと。
 */
export function shareFile(blob, name, title = '') {
  return sharePreparedFile(makeShareFile(blob, name), title);
}

export function downloadBlobUrl(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}
