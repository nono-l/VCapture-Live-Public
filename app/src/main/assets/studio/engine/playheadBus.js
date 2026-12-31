/**
 * v6.16.0: 再生位置のライブ配信（Playhead Bus）
 * 再生中は毎フレームReactのstateを更新せず、ここに最新時刻を流す。
 * プレビューcanvas・タイムラインの再生線・時刻表示・小窓プレビューは購読して直接更新し、
 * アプリ全体のstate（currentTime）は約15回/秒だけ更新する。停止時は正確な時刻に合わせ直す。
 */
export const PLAYBACK_UI_INTERVAL_MS = 66;
// v6.18.9: 再生中のアプリ全体の更新間隔（軽量）。再生線・時刻表示・プレビューは上のバス経由で毎フレーム動くため、
// 画面全体（タイムライン・インスペクター）の組み直しは0.5秒ごとで十分。音ズレ調整画面を開いている間だけ従来の66msに戻す。
export const PLAYBACK_UI_INTERVAL_LIGHT_MS = 500;

/**
 * v7.0.25: 再生開始の世代ガード（play-run guard）。
 *
 * 実機 v7.0.24 の不具合「止めても動く」の対策。メインステージの再生開始
 * （togglePlay / playFromTime / playRange）は非同期で、AudioContext の
 * resume・SE 先読み・区間／全体デコードと長い await を含む。その間
 * isPlaying はまだ false なので、ボタンは再生表示のままで利用者は
 * もう一度押せる。開始が2本重なると rAF の tick チェーンも2本走り、
 * rafRef は単一参照なので停止処理の cancelAnimationFrame は片方しか
 * 殺せず、生き残ったチェーンが再生ヘッドを出し続けた（音源ノードは
 * 止まっているので音は止まり、時刻と映像だけ進む）。また「開始の
 * await 中に停止」が来ても、開始側が完了時に setIsPlaying(true) と
 * tick 起動をやり直して復活する余地があった。
 *
 * 使い方：開始の入口で run = guard.begin() を取り、await の後と
 * setIsPlaying / tick 起動の直前に guard.isCurrent(run) を確認する。
 * tick クロージャは自分の run を保持し、先頭で失効を自己確認する。
 * 停止処理（stopAudioPlayback）は guard.invalidate() を呼び、その
 * 時点で進行中の開始と走行中の tick の全てを失効させる。新しい開始
 * の begin() も旧世代を失効させるので、開始同士の重なりも同じ仕組み
 * で片付く。モーダルプレビューが v7.0.21 で得た playGenRef と同じ
 * 考え方を、メインステージ側にも適用するもの。
 */
export function createPlayRunGuard() {
  let current = 0;
  return {
    /** 新しい再生開始の世代トークンを発行する（旧世代は失効）。 */
    begin() {
      current += 1;
      return current;
    },
    /** 進行中・走行中の全世代を失効させる（停止処理から呼ぶ）。 */
    invalidate() {
      current += 1;
    },
    /** そのトークンがまだ現行世代かどうか。 */
    isCurrent(run) {
      return typeof run === 'number' && run > 0 && run === current;
    },
  };
}

export const playheadBus = {
  t: 0,
  live: false,
  subs: new Set(),
  publish(t, live = true) {
    this.t = t;
    this.live = live;
    this.subs.forEach((fn) => {
      try {
        fn(t, live);
      } catch (err) {
        console.warn('[VERMILION] playhead subscriber failed:', err);
      }
    });
  },
  subscribe(fn) {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  },
};
