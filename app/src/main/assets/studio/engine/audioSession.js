// v8.1.13: iPhone Safari で着信音などが鳴った後に音が出なくなる対策。
//
// 原因は2つ重なっていた。
// 1. 着信・画面ロック・アプリ切替で AudioContext は 'suspended' ではなく
//    iOS 独自の 'interrupted' 状態になる。再生開始が
//    state === 'suspended' のときだけ resume していたため、
//    'interrupted' のまま素通りして無音で再生していた。
// 2. Web Audio だけのタブは iOS に「環境音（ambient）」として扱われ、
//    着信側の音に割り込まれると、そのまま鳴らない側に倒れることがある。
//    navigator.audioSession.type = 'playback' は「このタブは音を鳴らす
//    タブだ」という宣言だけを iOS へ伝える（プロジェクトや再生状態には
//    一切触らない）。宣言が既に 'playback' でも割り込み後は効いていない
//    ことがあるため、その場合は 'auto' → 'playback' と置き直して
//    宣言だけをリセットする。
//
// 注意: 'playback' は出力専用の宣言で、保持中はマイク取得が拒否される。
// 録音経路では 'play-and-record' を宣言し直すこと。

function resolveNavigator(nav) {
  if (nav) return nav;
  return typeof navigator !== 'undefined' ? navigator : null;
}

export function getAudioSessionType(nav) {
  const target = resolveNavigator(nav);
  try {
    return target?.audioSession?.type ?? null;
  } catch (_) {
    return null;
  }
}

/**
 * 「音を鳴らすタブだ」という宣言（audioSession.type）だけを設定する。
 * 対応していないブラウザでは何もせず supported:false を返す。
 */
export function setAudioSessionType(type, nav) {
  const target = resolveNavigator(nav);
  const session = (() => {
    try {
      return target?.audioSession || null;
    } catch (_) {
      return null;
    }
  })();
  if (!session) {
    return { supported: false, before: null, after: null, changed: false, reset: false };
  }
  const before = (() => {
    try {
      return session.type ?? null;
    } catch (_) {
      return null;
    }
  })();
  let changed = false;
  try {
    if (before !== type) {
      session.type = type;
      changed = true;
    }
  } catch (_) {
    // 宣言に失敗しても再生自体は止めない（従来どおりの経路で鳴らす）。
  }
  return {
    supported: true,
    before,
    after: getAudioSessionType(target),
    changed,
    reset: false,
  };
}

/** 再生用に「音を鳴らすタブだ」と宣言する。 */
export function declarePlaybackAudioSession(nav) {
  return setAudioSessionType('playback', nav);
}

/** 録音用に宣言し直す（'playback' のままだとマイクが拒否される）。 */
export function declareRecordAudioSession(nav) {
  return setAudioSessionType('play-and-record', nav);
}

/**
 * 宣言だけをリセットする。既に 'playback' でも 'auto' を挟んで
 * 置き直し、iOS 側の登録を作り直させる。音源・再生位置・
 * プロジェクトには触らない。
 */
export function resetPlaybackAudioSession(nav) {
  const target = resolveNavigator(nav);
  const session = (() => {
    try {
      return target?.audioSession || null;
    } catch (_) {
      return null;
    }
  })();
  if (!session) {
    return { supported: false, before: null, after: null, changed: false, reset: false };
  }
  const before = getAudioSessionType(target);
  try {
    session.type = 'auto';
    session.type = 'playback';
  } catch (_) {
    // 失敗しても再生は止めない。
  }
  const after = getAudioSessionType(target);
  return { supported: true, before, after, changed: after !== before, reset: true };
}

/**
 * 再生開始の直前に呼ぶ。宣言を置き（割り込み後ならリセットし）、
 * 'running' でない AudioContext は状態名によらず resume する。
 * 呼び出し自体はタップの同期処理の中で行うこと（iOS の音声
 * アンロックはジェスチャと同一ティックで始める必要がある）。
 *
 * options:
 * - nav: テスト用の navigator 差し替え
 * - sessionType: 'playback'（既定）/ 'play-and-record'
 * - interrupted: 割り込みを観測済みなら true。宣言をリセットし、
 *   状態が 'running' に戻っていても suspend → resume で出力経路を
 *   作り直す（割り込み後に running 表示のまま無音になる形への備え）。
 *   呼ぶのは音源ノードを予約する前だけにすること。
 */
export async function ensureAudioContextRunning(ctx, options = {}) {
  const { nav, sessionType = 'playback', interrupted = false } = options;
  if (!ctx) {
    return {
      before: null,
      after: null,
      resumed: false,
      cycled: false,
      session: { supported: false, before: null, after: null, changed: false, reset: false },
    };
  }
  const before = ctx.state ?? null;
  // 宣言は同期で置く（ジェスチャのティック内）。
  let session =
    interrupted && sessionType === 'playback'
      ? resetPlaybackAudioSession(nav)
      : setAudioSessionType(sessionType, nav);

  let resumed = false;
  let cycled = false;
  const tryResume = async () => {
    if (ctx.state === 'running' || ctx.state === 'closed') return;
    resumed = true;
    try {
      await ctx.resume();
    } catch (_) {
      // resume が拒否されても再生開始自体は従来どおり進める。
    }
  };

  if (interrupted && before === 'running' && typeof ctx.suspend === 'function') {
    // 割り込み後に running へ戻ったのに無音、という形への備え。
    // まだ何も予約していない再生開始直前だけの作り直し。
    try {
      cycled = true;
      await ctx.suspend();
    } catch (_) {
      cycled = false;
    }
    if (sessionType === 'playback') session = resetPlaybackAudioSession(nav);
  }
  await tryResume();

  if (ctx.state !== 'running' && ctx.state !== 'closed' && !session.reset) {
    // resume しても戻らない場合は、宣言だけをリセットして一度だけ再試行。
    if (sessionType === 'playback') session = resetPlaybackAudioSession(nav);
    await tryResume();
  }

  return { before, after: ctx.state ?? null, resumed, cycled, session };
}
