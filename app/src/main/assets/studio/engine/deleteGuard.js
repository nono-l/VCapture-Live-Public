/**
 * v6.18.40: 削除モード（誤タップでの削除を防ぐ）
 *
 * - 削除系のボタン（クリップ削除・KF削除・パーツ削除・テイク削除など）は、削除モードが ON のときだけ動く。
 * - OFF のまま押すと、画面下に「削除モードをONにしてから押してください」と「削除モードON」ボタンを出す（何も消えない）。
 * - ON にすると画面上部に「削除モードON」の帯が出て、最後の削除操作から30秒たつと自動で OFF に戻る。
 * - 削除系ボタンには data-del-guard 属性を付ける。OFF の間は少し薄く表示される（body.vst-del-on で通常表示）。
 *
 * 使い方: onClick=${guardDelete(() => { ...実際の削除... })}
 */
import React, { useEffect, useState } from '/runtime/react.js';
import htm from '/runtime/htm.js';

const html = htm.bind(React.createElement);

export const DELETE_MODE_AUTO_OFF_MS = 30_000;

let deleteModeOn = false;
let offTimer = 0;
let offAt = 0;
let lockedHintAt = 0;
const subs = new Set();

function emit() {
  subs.forEach((fn) => {
    try {
      fn();
    } catch (_) {}
  });
}

function syncBodyClass() {
  try {
    if (typeof document !== 'undefined' && document.body?.classList) {
      document.body.classList.toggle('vst-del-on', deleteModeOn);
    }
  } catch (_) {}
}

function armAutoOff() {
  if (offTimer) clearTimeout(offTimer);
  offTimer = 0;
  offAt = 0;
  if (!deleteModeOn) return;
  offAt = Date.now() + DELETE_MODE_AUTO_OFF_MS;
  offTimer = setTimeout(() => {
    deleteModeOn = false;
    offAt = 0;
    syncBodyClass();
    emit();
  }, DELETE_MODE_AUTO_OFF_MS);
}

export function isDeleteMode() {
  return deleteModeOn;
}

export function setDeleteMode(on) {
  deleteModeOn = Boolean(on);
  lockedHintAt = 0;
  armAutoOff();
  syncBodyClass();
  emit();
}

/** 削除処理を包む。削除モード OFF なら実行せず、案内を出す。 */
export function guardDelete(fn) {
  return (...args) => {
    if (deleteModeOn) {
      armAutoOff(); // 続けて消すときは延長
      emit();
      return fn?.(...args);
    }
    const ev = args[0];
    try {
      ev?.stopPropagation?.();
    } catch (_) {}
    lockedHintAt = Date.now();
    emit();
    return undefined;
  };
}

function useDeleteGuardState() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    subs.add(fn);
    return () => subs.delete(fn);
  }, []);
  return { on: deleteModeOn, offAt, lockedHintAt };
}

export function useDeleteMode() {
  return useDeleteGuardState().on;
}

/** 小さな切替スイッチ（下部の操作バーなどに置く） */
export function DeleteModeSwitch({ className = '' }) {
  const { on } = useDeleteGuardState();
  return html`
    <button
      type="button"
      onClick=${() => setDeleteMode(!on)}
      className=${`px-1.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 shrink-0 ${
        on ? 'bg-rose-600 border-rose-400 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-400'
      } ${className}`}
      title=${on ? '削除モードON（タップでOFF）' : '削除モードOFF（タップでON・削除ボタンが使えるようになります）'}
    >
      <span>${on ? '🗑' : '🔒'}</span>
      <span>${on ? '削除ON' : '削除OFF'}</span>
    </button>
  `;
}

/** 画面全体に1つ置く：ON中の帯と、OFF中に削除ボタンを押したときの案内 */
export function DeleteGuardOverlay() {
  const { on, offAt: until, lockedHintAt: hintAt } = useDeleteGuardState();
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!on && !hintAt) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on, hintAt]);

  const showHint = !on && hintAt && Date.now() - hintAt < 4000;
  const remain = on && until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0;

  return html`
    <style>${'body:not(.vst-del-on) [data-del-guard]{opacity:.45}'}</style>
    ${on && html`
      <div className="fixed top-[max(0.5rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[2147483000] px-3 py-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold shadow-lg flex items-center gap-2">
        <span>${`🗑 削除モードON（あと${remain}秒で自動OFF）`}</span>
        <button
          type="button"
          onClick=${() => setDeleteMode(false)}
          className="px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[10px]"
        >
          OFFにする
        </button>
      </div>
    `}
    ${showHint && html`
      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[2147483000] w-[min(92vw,420px)] px-3 py-2 rounded-xl bg-zinc-900 border border-rose-500/70 text-zinc-100 text-[11px] shadow-2xl flex items-center gap-2">
        <span className="flex-1">🔒 誤タップ防止のため削除はロック中です。削除モードをONにしてから押してください。</span>
        <button
          type="button"
          onClick=${() => setDeleteMode(true)}
          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold shrink-0"
        >
          削除モードON
        </button>
      </div>
    `}
  `;
}
