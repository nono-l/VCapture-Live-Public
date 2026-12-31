/**
 * loadLogStore.js — crash-surviving project-load log (v6.20.8),
 * session watchdog since v6.20.13.
 *
 * The phase log added in v6.20.6 lives only in the loading overlay, so
 * when a phone tab dies mid-import the log (and therefore the phase the
 * load died in) is lost. For loads that are expected to be long, the
 * user can opt in (checkbox in the loading overlay, auto-checked for
 * big ZIPs) to also persist the log incrementally to localStorage.
 * On the next boot, an unfinished record triggers a recovery popup
 * showing where the previous load stopped.
 *
 * Since v6.20.9 the record also carries the studio version at load
 * start (`version`), and the popup shows it next to the version that
 * is running now — the two can differ when another build (e.g. the
 * stable release served via the hub) is what gets booted next.
 * Records written before v6.20.9 have no `version` field; readers
 * must treat it as unknown rather than assuming the current version.
 *
 * Since v6.20.12 the record also carries a `stage` field tracking how
 * far the load got: 'loading' (import still running), 'imported'
 * (import returned, state not yet applied) and 'applied' (state
 * applied, first render done). A load only counts as finished
 * (`done`) once the project has been open and stable for a few
 * seconds after the first render — before v6.20.12, `finish()` ran
 * at import completion, so a tab that died in the apply / first-
 * render window left a "done" record behind and no recovery popup
 * ever appeared. The popup wording now depends on the stage: a
 * record that reached 'imported'/'applied' without `done` reports
 * that the load reached the completion screen but the project may
 * not have opened. Records written before v6.20.12 have no `stage`
 * field and are treated as 'loading'.
 *
 * Since v6.20.13 the record doubles as a session watchdog
 * ("sentinel"). A load that v6.20.12 proved can now OPEN can still
 * die afterwards (observed: ~50 s after a successful open, while the
 * user was not even touching the screen), and a `done` record leaves
 * no trace of that. The record therefore stays alive for the whole
 * session once recording has been used:
 * - `lastAliveAt` is refreshed by a heartbeat (timestamp overwrite
 *   only — no lines are appended).
 * - `cleanEnd` is set synchronously from `pagehide` (non-persisted),
 *   so a normal tab close / navigation is distinguishable from a
 *   crash or jetsam kill, which never fires `pagehide`.
 * - `milestones` records the session's waypoints (session start,
 *   load boundaries, first render, stable, auto-save start/done).
 * On the next boot, a record whose load finished but which has no
 * `cleanEnd` produces a separate "previous session may have ended
 * abnormally" popup with the last milestone and the last heartbeat.
 * That popup is deliberately hedged: iOS may kill a backgrounded tab
 * without `pagehide`, which looks the same. Records written before
 * v6.20.13 have none of the session fields; a finished old record
 * cannot be judged and stays silent, an unfinished one keeps the
 * classic load popup.
 *
 * Since v6.20.15 the auto-save also reports its INTERNAL waypoints
 * (asset breakdown, container write, per-asset fallback progress,
 * serialization, snapshot write, prune) as milestones through the
 * same recorder, so a tab death inside `saveAutoSaveSnapshot` —
 * between 'autosave-start' and 'autosave-done' — still shows which
 * step it reached. The save itself is unchanged; the events are
 * purely observational and flow through an optional callback.
 *
 * Since v6.20.16 those waypoints also land in the record's `lines`,
 * one line each: app.js writes each event's line through the
 * recorder's line() channel (deduped per save by the caller) in
 * addition to recording the milestone. On device, the v6.20.15
 * popup effectively surfaced only the single last milestone, so a
 * death inside the save could not be bisected from the line log;
 * the lines are the channel the popup renders as a list.
 *
 * Since v6.20.17 the auto-save's PROLOGUE — DB open, the one-time
 * key listing, the main-audio write — reports waypoints too. The
 * v6.20.15/16 device records both ended with last milestone
 * 'stable' and lastAliveAt exactly equal to the stable time, with
 * no save waypoint after 'autosave-start'; an audit of this file
 * and app.js confirmed the watchdog keeps recording after finish()
 * (the heartbeat interval is never cleared, milestone()/line()
 * have no done gate, and the auto-save event forwarding is not
 * gated on the load being active), so those records mean the tab
 * died inside the prologue, before the breakdown — the window
 * these new waypoints bisect.
 *
 * Since v6.20.21 the watchdog also records post-autosave survival
 * checkpoints (measurement only). In the v6.20.20 device record the
 * auto-save COMPLETED for the first time — every waypoint through
 * the prune — yet lastAliveAt still equalled the 'autosave-done'
 * milestone time (2026/12/14 9:40:49) with no cleanEnd: the tab died
 * in the window AFTER the save, before the next 10 s heartbeat. An
 * audit of everything that runs after the completion callback found
 * no heavyweight work there (see the v6.20.21 report), so instead of
 * guessing, the first 'autosave-done' of a session arms one-shot
 * timers at +2/+5/+10/+20/+40/+80 s, each recording an
 * 'autosave-survival' milestone + line through this same recorder.
 * The last checkpoint reached bounds how long the tab lived after
 * the save; a session that lives past +80 s leaves all six.
 *
 * Since v6.20.25 the recorder also exposes its milestones to
 * display-only subscribers (recorder.subscribe), and this module
 * carries the pure state machine (createSentinelStatusTracker) that
 * turns the milestone stream into the header's sentinel status
 * text. Until v6.20.24 the record only ever surfaced when a session
 * had DIED (the next boot's popup); a session that survived —
 * checkpoints and all — left nothing the user could see on screen,
 * so a completed measurement was indistinguishable from no
 * measurement at all. The header badge closes that hole: it is fed
 * purely by the existing milestone events (no new timers), and the
 * +80 s survival checkpoint reads 完走 there.
 *
 * Since v6.20.29 both load paths — ZIP import and auto-save
 * restore — write the SAME phase lines through this recorder
 * ([読込] 開始 (経路=新規|復元), 音源登録 / コンテナstore構築 /
 * 素材ループ / クリップ準備 / 状態反映 / 初回描画 / グリッド初期窓),
 * and a restore now runs the same recorded lifecycle as an import
 * (start → imported / applied / first-render → deferred stable),
 * gated by the same asset-count auto-record threshold. Until then
 * the restore handler never touched the log, so its phases could
 * not be compared against an import's on device. The boot-time
 * summary read that precedes a restore is logged too
 * ([復元] サマリ読み 開始/完了), and 'first-render' is recorded
 * only after two animation frames — the real first paint — instead
 * of synchronously after the state apply. Recording only: no load
 * behavior changes.
 *
 * The watchdog only runs once recording exists: at boot a fresh
 * session record is started only when a previous record is present
 * in storage (i.e. the feature has been used on this device). When
 * the user turns recording off, the record is removed and nothing
 * restarts it behind their back.
 *
 * Design constraints:
 * - localStorage only, fully synchronous, tiny payloads.
 * - Every storage access is wrapped: quota / privacy-mode errors are
 *   swallowed so logging can never break an import.
 * - Progress text is persisted throttled (every 50 items or 2 seconds),
 *   phase lines are persisted immediately.
 * - No dependency on any other studio module (storage is injectable
 *   so the logic can be unit-tested outside the browser).
 */

export const LOAD_LOG_STORAGE_KEY = 'vermilion.loadLog.v1';

// Load stages persisted on the record (v6.20.12). 'loading' is the
// initial stage; the app advances it as the post-import boundaries
// are crossed. Absent on pre-v6.20.12 records (= 'loading').
export const LOAD_LOG_STAGES = ['loading', 'imported', 'applied'];

// Session milestone stage keys (v6.20.13), roughly in the order a
// healthy big-load session reaches them. A milestone's `detail` is
// an optional short string (e.g. 'assets=1098' for autosave-start).
export const LOAD_LOG_MILESTONE_LABELS = {
  'session-start': 'セッション開始',
  'load-start': '読み込み開始',
  imported: 'import 完了',
  applied: '状態反映 完了',
  'first-render': '初回描画 完了',
  stable: '安定',
  'autosave-start': 'オートセーブ開始',
  'autosave-done': 'オートセーブ完了',
  'autosave-failed': 'オートセーブ失敗',
  // v6.20.15: sub-milestones inside one auto-save, emitted by
  // autoSaveDb.js via its onSaveEvent callback. They bisect a tab
  // death that happens between 'autosave-start' and 'autosave-done'
  // (v6.20.14's container save still died in that window on device):
  // breakdown (deferred / fallback / normal counts), the container
  // write itself, per-asset fallback progress, serialization, the
  // snapshot write and the orphan prune.
  'autosave-breakdown': 'オートセーブ内訳',
  'autosave-container-start': 'コンテナ保存 開始',
  'autosave-container-done': 'コンテナ保存 完了',
  'autosave-assets-progress': '素材の個別保存 進捗',
  'autosave-assets-done': '素材保存 完了',
  'autosave-serialize-done': '状態シリアライズ 完了',
  'autosave-meta-written': 'スナップショット書き込み 完了',
  'autosave-pruned': '旧blob剪定 完了',
  // v6.20.19: prune sub-waypoints. Through v6.20.18 the prune (the
  // only step after the snapshot write) reported nothing until it
  // finished, and the v6.20.18 device record ends inside it — the
  // prune now reports its start (target count) and per-batch
  // progress before the existing 'autosave-pruned' completion.
  'autosave-prune-start': '旧blob剪定 開始',
  'autosave-prune-progress': '旧blob剪定 進捗',
  // v6.20.17: prologue waypoints inside one auto-save, before the
  // breakdown: DB open (start/done), the one-time blobs key listing,
  // and the main-audio write (start/done; done also fires with
  // detail 'reused' when an earlier save already wrote the audio).
  'autosave-db-open-start': 'DBオープン 開始',
  'autosave-db-open-done': 'DBオープン 完了',
  'autosave-keys-done': '既存キー取得 完了',
  'autosave-audio-start': 'メイン音源 書き込み 開始',
  'autosave-audio-done': 'メイン音源 書き込み 完了',
  // v6.20.21: post-autosave survival checkpoints (measurement only).
  // Armed once per session by app.js after the first 'autosave-done';
  // the detail carries the offset ('+2s' … '+80s'), so the popup's
  // last-milestone headline reads e.g. 「保存後生存 (+10s)」.
  'autosave-survival': '保存後生存',
};

// Milestones are capped; when the cap is hit the oldest middle
// entries are thinned out, keeping the session start and the most
// recent waypoints (the tail is what crash evidence needs).
export const LOAD_LOG_MAX_MILESTONES = 40;

// Auto-check thresholds for the "record load log" checkbox.
export const LOAD_LOG_ZIP_SIZE_THRESHOLD = 10 * 1024 * 1024; // 10 MB
export const LOAD_LOG_COUNT_THRESHOLD = 200; // entries / assets

const PROGRESS_ITEM_STEP = 50;
const PROGRESS_TIME_STEP_MS = 2000;

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (_) {
    return null;
  }
}

function storageGet(storage, key) {
  try {
    const s = storage || defaultStorage();
    return s ? s.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function storageSet(storage, key, value) {
  try {
    const s = storage || defaultStorage();
    if (s) s.setItem(key, value);
  } catch (_) {
    /* quota exceeded / unavailable — logging must never break import */
  }
}

function storageRemove(storage, key) {
  try {
    const s = storage || defaultStorage();
    if (s) s.removeItem(key);
  } catch (_) {
    /* ignore */
  }
}

/**
 * Decide whether the "record load log" checkbox should start checked.
 * Cheap signals only, all available before the expensive import phases:
 * ZIP size, central-directory entry count, project.json asset count.
 */
export function shouldAutoRecordLoadLog({ zipSize = null, entryCount = null, assetCount = null } = {}) {
  if (zipSize != null && zipSize >= LOAD_LOG_ZIP_SIZE_THRESHOLD) return true;
  if (entryCount != null && entryCount >= LOAD_LOG_COUNT_THRESHOLD) return true;
  if (assetCount != null && assetCount >= LOAD_LOG_COUNT_THRESHOLD) return true;
  return false;
}

/** Read the raw stored record (or null when absent / corrupt). */
export function readLoadLogRecord(storage = null) {
  const raw = storageGet(storage, LOAD_LOG_STORAGE_KEY);
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw);
    if (!rec || typeof rec !== 'object' || !Array.isArray(rec.lines)) return null;
    return rec;
  } catch (_) {
    return null;
  }
}

/**
 * Return the stored record when it describes an interrupted load that
 * the user has not yet acknowledged: import never finished
 * (done !== true) and the recovery popup was not dismissed yet.
 */
export function findInterruptedLoadLog(storage = null) {
  const rec = readLoadLogRecord(storage);
  if (!rec) return null;
  if (rec.done) return null;
  if (rec.acknowledged) return null;
  return rec;
}

/**
 * Classify the record a previous session left behind (v6.20.13).
 * Returns null when there is nothing to report, otherwise
 * { kind, record } with kind one of:
 * - 'load':    the previous load never finished — the classic
 *              recovery popup (checked first, so a record with an
 *              unfinished load reports as a load even if it also
 *              carries session fields).
 * - 'session': the load had finished (or there was no load) but the
 *              session ended without a clean `pagehide` — the
 *              "may have ended abnormally" popup. Only records that
 *              carry session fields (lastAliveAt) can be judged; a
 *              finished pre-v6.20.13 record stays silent.
 * - 'clean':   the previous session ended normally (cleanEnd set).
 *              The caller discards it silently.
 */
export function evaluatePreviousSessionLog(storage = null) {
  const rec = readLoadLogRecord(storage);
  if (!rec) return null;
  if (rec.done !== true) {
    if (rec.acknowledged) return null;
    return { kind: 'load', record: rec };
  }
  if (rec.cleanEnd) return { kind: 'clean', record: rec };
  if (typeof rec.lastAliveAt !== 'string' || !rec.lastAliveAt) return null;
  if (rec.acknowledged) return null;
  return { kind: 'session', record: rec };
}

/** The last milestone a record reached (or null). */
export function lastLoadLogMilestone(rec) {
  if (!rec || !Array.isArray(rec.milestones) || rec.milestones.length === 0) return null;
  return rec.milestones[rec.milestones.length - 1];
}

/**
 * v7.0.2: display lines for viewing a session record in place (the
 * sentinel-badge viewer's body). Same shape as the boot popup's
 * expanded log: one `[節目]` line per milestone (label + detail +
 * time), then the record's raw lines in order. Pure formatting —
 * `formatTime` renders an ISO timestamp for display (app.js passes
 * its formatLogTimestamp). Returns [] for a missing record so the
 * caller can show its "no record" state instead.
 */
export function formatSessionRecordLines(record, formatTime) {
  if (!record || typeof record !== 'object') return [];
  const fmt = typeof formatTime === 'function' ? formatTime : (v) => String(v ?? '');
  const out = [];
  const milestones = Array.isArray(record.milestones) ? record.milestones : [];
  for (const m of milestones) {
    if (!m || typeof m !== 'object') continue;
    const label = LOAD_LOG_MILESTONE_LABELS[m.stage] || m.stage || '';
    out.push(`[節目] ${label}${m.detail ? ` (${m.detail})` : ''}: ${fmt(m.at)}`);
  }
  const lines = Array.isArray(record.lines) ? record.lines : [];
  for (const l of lines) out.push(String(l));
  return out;
}

/**
 * Mark the stored record as seen so the popup does not repeat. When
 * `expectedId` is given, only acknowledge when the stored record is
 * still that same record (matched against loadId / sessionId): by
 * the time the user dismisses the popup, the new session's watchdog
 * may already have overwritten storage, and that fresh record must
 * not be marked.
 */
export function acknowledgeLoadLog(storage = null, expectedId = null) {
  const rec = readLoadLogRecord(storage);
  if (!rec) return;
  if (expectedId != null && expectedId !== '') {
    const id = rec.loadId || rec.sessionId || '';
    if (id !== expectedId) return;
  }
  rec.acknowledged = true;
  storageSet(storage, LOAD_LOG_STORAGE_KEY, JSON.stringify(rec));
}

/**
 * Create a recorder for one session. The recorder owns the single
 * stored record: it is created either by startSession() (boot
 * rollover, no load) or by start() (a recorded load), and after the
 * load finishes it keeps watching the session (heartbeat, milestones,
 * clean end) until cancel() removes it.
 *
 * Record schema (stored under LOAD_LOG_STORAGE_KEY):
 *   { loadId, sessionId, startedAt, sessionStartedAt, projectName,
 *     version, stage, lines: [], lastProgress: '', done: false,
 *     acknowledged: false, loadStarted: false, lastAliveAt: '',
 *     cleanEnd: false, milestones: [{ stage, at, detail? }],
 *     finishedAt?, durationSec? }
 *   (`version` was added in v6.20.9, `stage` in v6.20.12, and the
 *   session fields — sessionId / sessionStartedAt / lastAliveAt /
 *   cleanEnd / milestones / loadStarted — in v6.20.13. All are
 *   absent on older records.)
 */
export function createLoadLogRecorder(storage = null, { now = () => Date.now() } = {}) {
  let record = null;
  let lastPersistedItem = -Infinity;
  let lastPersistedAt = 0;
  // v6.20.25: display-only milestone subscribers (the header
  // sentinel status). Notified synchronously from pushMilestone, so
  // every recording path — milestone(), finish() ('stable'),
  // start() and startSession() — reaches the display with no new
  // timers. Listener errors are swallowed: a broken display must
  // never break recording, let alone the app.
  const milestoneListeners = new Set();
  const notifyMilestone = (entry) => {
    for (const fn of milestoneListeners) {
      try {
        fn({ stage: entry.stage, detail: entry.detail != null ? entry.detail : null });
      } catch (_) {
        /* display must never break recording */
      }
    }
  };
  // lineOnceKey values whose line has already been written since the
  // last reset (start / startSession / finish). Keeps repeated
  // events (auto-save) from flooding `lines` while still leaving
  // one line of evidence per phase.
  let writtenLineOnceKeys = new Set();

  const persist = () => {
    if (!record) return;
    storageSet(storage, LOAD_LOG_STORAGE_KEY, JSON.stringify(record));
  };

  const isoAt = (t) => new Date(t).toISOString();
  const isoNow = () => isoAt(now());

  const pushMilestone = (stage, detail = null) => {
    if (!record) return;
    const entry = { stage: String(stage), at: isoNow() };
    if (detail != null && detail !== '') entry.detail = String(detail);
    record.milestones.push(entry);
    if (record.milestones.length > LOAD_LOG_MAX_MILESTONES) {
      record.milestones = [
        record.milestones[0],
        ...record.milestones.slice(-(LOAD_LOG_MAX_MILESTONES - 1)),
      ];
    }
    notifyMilestone(entry);
  };

  const freshSessionFields = (t) => ({
    sessionId: `${t}-${Math.random().toString(36).slice(2, 8)}`,
    sessionStartedAt: isoAt(t),
    lastAliveAt: isoAt(t),
    cleanEnd: false,
    milestones: [],
  });

  return {
    get active() {
      return !!record;
    },
    get record() {
      return record;
    },

    /**
     * v6.20.25: subscribe to milestone events ({ stage, detail })
     * for display purposes (the header sentinel status). Returns an
     * unsubscribe function. Past milestones are NOT replayed; seed
     * the display from `record` via
     * createSentinelStatusTracker().syncFromRecord instead.
     */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      milestoneListeners.add(fn);
      return () => {
        milestoneListeners.delete(fn);
      };
    },

    /**
     * Start watching a session that has no recorded load (yet).
     * The record is born `done` (no load is pending) and only the
     * session fields move until a load transitions it via start().
     */
    startSession({ version = '' } = {}) {
      const t = now();
      record = {
        loadId: '',
        ...freshSessionFields(t),
        startedAt: isoAt(t),
        projectName: '',
        version: version != null ? String(version) : '',
        stage: 'loading',
        lines: [],
        lastProgress: '',
        done: true,
        acknowledged: false,
        loadStarted: false,
      };
      pushMilestone('session-start');
      writtenLineOnceKeys = new Set();
      lastPersistedItem = -Infinity;
      lastPersistedAt = 0;
      persist();
      return record;
    },

    /**
     * Start (or transition into) a recorded load. When this recorder
     * already watches a session, the session identity and milestones
     * are carried over and the load is appended to the same record;
     * otherwise a fresh session begins with this load.
     */
    start({ projectName = '', backfillLines = [], version = '' } = {}) {
      const t = now();
      const hadSession = !!(record && record.sessionId);
      const session = hadSession
        ? {
            sessionId: record.sessionId,
            sessionStartedAt: record.sessionStartedAt || isoAt(t),
            milestones: Array.isArray(record.milestones) ? record.milestones : [],
          }
        : freshSessionFields(t);
      record = {
        loadId: `${t}-${Math.random().toString(36).slice(2, 8)}`,
        sessionId: session.sessionId,
        sessionStartedAt: session.sessionStartedAt,
        lastAliveAt: isoAt(t),
        cleanEnd: false,
        milestones: session.milestones,
        startedAt: isoAt(t),
        projectName: String(projectName || ''),
        version: version != null ? String(version) : '',
        stage: 'loading',
        lines: backfillLines.map((l) => String(l)),
        lastProgress: '',
        done: false,
        acknowledged: false,
        loadStarted: true,
      };
      if (!hadSession) pushMilestone('session-start');
      pushMilestone('load-start');
      writtenLineOnceKeys = new Set();
      lastPersistedItem = -Infinity;
      lastPersistedAt = 0;
      persist();
      return record;
    },

    /** Append one phase-log line and persist immediately. */
    line(text) {
      if (!record || text == null || text === '') return;
      record.lines.push(String(text));
      persist();
    },

    /**
     * Advance the load stage ('loading' -> 'imported' -> 'applied')
     * and persist immediately, so a crash in the apply / first-render
     * window still leaves the reached stage behind (v6.20.12).
     * Unknown stage names are ignored.
     */
    setStage(stage) {
      if (!record) return;
      if (!LOAD_LOG_STAGES.includes(stage)) return;
      if (record.stage === stage) return;
      record.stage = stage;
      persist();
    },

    /**
     * Record progress text, persisted throttled: at most once per
     * PROGRESS_ITEM_STEP items (when an item index is known) or once
     * per PROGRESS_TIME_STEP_MS, whichever comes first.
     */
    progress(text, itemIndex = null) {
      if (!record || text == null) return;
      record.lastProgress = String(text);
      const t = now();
      const itemDue =
        typeof itemIndex === 'number' &&
        Number.isFinite(itemIndex) &&
        itemIndex - lastPersistedItem >= PROGRESS_ITEM_STEP;
      const timeDue = t - lastPersistedAt >= PROGRESS_TIME_STEP_MS;
      if (itemDue || timeDue) {
        if (typeof itemIndex === 'number' && Number.isFinite(itemIndex)) {
          lastPersistedItem = itemIndex;
        }
        lastPersistedAt = t;
        persist();
      }
    },

    /**
     * Record a session milestone ({ stage, at, detail? }) and persist
     * immediately. Optionally also appends a line of evidence;
     * `lineOnceKey` dedupes repeated lines (e.g. auto-save starts)
     * until the next start / startSession / finish resets the keys.
     */
    milestone(stage, { detail = null, line = null, lineOnceKey = null } = {}) {
      if (!record || stage == null || stage === '') return;
      pushMilestone(stage, detail);
      if (line != null && line !== '') {
        if (lineOnceKey == null || !writtenLineOnceKeys.has(lineOnceKey)) {
          if (lineOnceKey != null) writtenLineOnceKeys.add(lineOnceKey);
          record.lines.push(String(line));
        }
      }
      record.lastAliveAt = isoNow();
      persist();
    },

    /**
     * Heartbeat: refresh `lastAliveAt` only. No lines, no milestones —
     * the record's content stays identical apart from the timestamp.
     */
    heartbeat() {
      if (!record) return;
      record.lastAliveAt = isoNow();
      persist();
    },

    /**
     * Mark the session as ended normally. Called synchronously from
     * `pagehide` (non-persisted): a crash or jetsam kill never runs
     * this, so `cleanEnd` staying false is the abnormal-end signal.
     */
    markCleanEnd() {
      if (!record) return;
      record.cleanEnd = true;
      record.lastAliveAt = isoNow();
      persist();
    },

    /**
     * Mark the load as completed successfully. Since v6.20.13 this
     * only completes the LOAD phase: the 'stable' milestone is
     * recorded and the recorder keeps watching the session (the
     * record is retired by the next boot's evaluation, by cancel(),
     * or by being superseded) instead of detaching.
     */
    finish(elapsedSec = null) {
      if (!record || record.done) return;
      const t = now();
      // The import's own final phase line is already '[読込] 完了'.
      if (record.lines[record.lines.length - 1] !== '[読込] 完了') {
        record.lines.push('[読込] 完了');
      }
      record.done = true;
      record.finishedAt = isoAt(t);
      if (elapsedSec != null && Number.isFinite(Number(elapsedSec))) {
        record.durationSec = Number(elapsedSec);
      }
      pushMilestone('stable');
      record.lastAliveAt = isoAt(t);
      writtenLineOnceKeys = new Set();
      persist();
    },

    /**
     * Drop the record entirely (user unchecked the box, or the import
     * failed with a caught error that was already surfaced in-page, so
     * no crash popup should follow). Also stops the session watchdog:
     * with no record in storage, the next boot starts nothing.
     */
    cancel() {
      record = null;
      storageRemove(storage, LOAD_LOG_STORAGE_KEY);
    },
  };
}

// v6.20.21: delays (seconds after the first completed auto-save) of
// the post-autosave survival checkpoints. The set spans the observed
// death window (same second as 'autosave-done', before the next 10 s
// heartbeat) out to well past it, so the last checkpoint reached
// bisects how long the tab survived the save.
export const AUTOSAVE_SURVIVAL_CHECKPOINT_SEC = [2, 5, 10, 20, 40, 80];

/**
 * v6.20.21: schedule the post-autosave survival checkpoints against
 * a recorder (measurement only). Each checkpoint records ONE
 * 'autosave-survival' milestone + line through the recorder's
 * existing channels — i.e. a small synchronous localStorage write,
 * nothing that touches layout or rendering. A throwing recorder is
 * swallowed per checkpoint: measurement must never break the app,
 * let alone the save that just completed. Timer functions are
 * injectable so the scheduling can be unit-tested with fake timers.
 * Returns a cancel function that disarms every pending checkpoint.
 */
export function scheduleAutosaveSurvivalCheckpoints(
  recorder,
  { setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = {}
) {
  const timers = [];
  let cancelled = false;
  for (const sec of AUTOSAVE_SURVIVAL_CHECKPOINT_SEC) {
    const timer = setTimeoutFn(() => {
      if (cancelled || !recorder) return;
      try {
        recorder.milestone('autosave-survival', {
          detail: `+${sec}s`,
          line: `[保存] 保存後生存 +${sec}秒`,
          lineOnceKey: `autosave-survival-${sec}`,
        });
      } catch (_) {
        /* measurement must never break the app */
      }
    }, sec * 1000);
    timers.push(timer);
  }
  return () => {
    cancelled = true;
    for (const timer of timers) {
      try {
        clearTimeoutFn(timer);
      } catch (_) {
        /* ignore */
      }
    }
  };
}

// v7.0.6: survival checkpoints inside a long export phase (frame
// rendering / recording / joining). The export phases were the one
// long-running job with NO sentinel coverage: when v7.0.5 died
// inside the muxer's final join on device, Safari itself went down
// and the record could not even say which phase was running. The
// exporter reports its phase boundaries as [書き出し] lines through
// a callback; this scheduler adds the "still alive inside the
// phase" evidence at widening offsets, exactly like the autosave
// checkpoints above. Offsets run longer than the autosave set
// because an export phase legitimately runs for minutes. The emit
// callback is invoked inside try/catch per checkpoint: measurement
// must never break the export it watches. Timer functions are
// injectable for unit tests. Returns a cancel function.
export const EXPORT_PHASE_CHECKPOINT_SEC = [10, 30, 60, 120, 240, 480];

export function scheduleExportPhaseCheckpoints(
  emitLine,
  label,
  { setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = {}
) {
  if (typeof emitLine !== 'function') return () => {};
  const timers = [];
  let cancelled = false;
  for (const sec of EXPORT_PHASE_CHECKPOINT_SEC) {
    const timer = setTimeoutFn(() => {
      if (cancelled) return;
      try {
        emitLine(`[書き出し] ${label} 継続中 +${sec}秒`);
      } catch (_) {
        /* measurement must never break the export */
      }
    }, sec * 1000);
    timers.push(timer);
  }
  return () => {
    cancelled = true;
    for (const timer of timers) {
      try {
        clearTimeoutFn(timer);
      } catch (_) {
        /* ignore */
      }
    }
  };
}

// ---------------------------------------------------------------------------
// v6.20.25: header sentinel status (display only)
// ---------------------------------------------------------------------------

// The survival offset (seconds) at which the status counts as
// completed （完走）. Matches the last entry of
// AUTOSAVE_SURVIVAL_CHECKPOINT_SEC; a checkpoint past it cannot
// occur today, but the comparison is >= so a longer future
// checkpoint would still read as complete.
export const SENTINEL_STATUS_COMPLETE_SEC = 80;

/**
 * Pure state machine behind the header sentinel status. Feed it
 * the recorder's milestones — live via recorder.subscribe, or
 * seeded from a record via syncFromRecord — and it tracks the text
 * the header badge should show.
 *
 * State: { active, text, complete }
 * - active:   a record exists, i.e. the watchdog is watching this
 *             session. Inactive renders no badge at all, so normal
 *             use on a device that never enabled recording is
 *             untouched.
 * - text:     the badge text ('' while inactive).
 * - complete: the +80 s survival checkpoint has been passed. The
 *             text says 完走 and HOLDS until the next auto-save
 *             starts (an 'autosave-start' moves it to 保存中） —
 *             surviving is the outcome the user wants to be able
 *             to confirm on screen.
 *
 * Only the waypoints that mark a phase change move the display.
 * The auto-save's internal sub-milestones (breakdown / DB open /
 * container / prune / …) deliberately keep the previous text, so
 * the badge reads 保存中 for the whole save instead of flickering
 * through internal steps.
 */
export function createSentinelStatusTracker() {
  let state = { active: false, text: '', complete: false };
  const set = (text, complete = false) => {
    state = { active: true, text, complete };
  };
  const applyMilestone = (stage, detail = null) => {
    if (stage == null || stage === '') return state;
    switch (String(stage)) {
      case 'session-start':
        // Base label only: any later phase overwrites it, and
        // within one record a session-start never follows a phase.
        if (!state.active || state.text === '') set('記録中');
        break;
      case 'load-start':
        set('記録中: 読込中');
        break;
      case 'imported':
      case 'applied':
      case 'first-render':
        set('記録中: 反映済み');
        break;
      case 'stable':
        set('記録中: 安定');
        break;
      case 'autosave-start':
        set('記録中: 保存中');
        break;
      case 'autosave-done':
        set('記録中: 保存完了');
        break;
      case 'autosave-failed':
        set('記録中: 保存失敗');
        break;
      case 'autosave-survival': {
        const m = /^\+(\d+)s$/.exec(detail != null ? String(detail) : '');
        if (!m) break;
        const sec = Number(m[1]);
        if (sec >= SENTINEL_STATUS_COMPLETE_SEC) {
          set(`記録中: 保存後 +${sec}秒 完走`, true);
        } else {
          set(`記録中: 保存後 +${sec}秒`);
        }
        break;
      }
      default:
        // Sub-milestones and unknown stages: keep the current text.
        break;
    }
    return state;
  };
  return {
    get state() {
      return state;
    },
    applyMilestone,
    /** Convenience for recorder.subscribe callbacks ({ stage, detail }). */
    applyEvent(event) {
      if (!event) return state;
      return applyMilestone(event.stage, event.detail);
    },
    /**
     * Seed from a record (the live recorder's current record, or a
     * stored one): inactive when there is no record; otherwise the
     * milestones are replayed in order, so the derived text matches
     * what the live event stream would have produced.
     */
    syncFromRecord(rec) {
      state = { active: false, text: '', complete: false };
      if (!rec) return state;
      state = { active: true, text: '記録中', complete: false };
      const milestones = Array.isArray(rec.milestones) ? rec.milestones : [];
      for (const m of milestones) {
        if (m && m.stage) applyMilestone(m.stage, m.detail != null ? m.detail : null);
      }
      return state;
    },
    /** Recording was discarded: the badge goes away. */
    reset() {
      state = { active: false, text: '', complete: false };
      return state;
    },
  };
}

// ---------------------------------------------------------------------------
// v6.20.33: sentinel badge transient display (change-only, timed)
// ---------------------------------------------------------------------------

// How long the badge stays on screen after a status change. The
// 完走 (complete) state is the verdict the user checks for, so it
// holds longer; the underlying record keeps everything regardless,
// and the log popup can be re-opened at any time.
export const SENTINEL_BADGE_DISPLAY_MS = 5000;
export const SENTINEL_BADGE_COMPLETE_DISPLAY_MS = 15000;

/**
 * Pure timing machine for the header sentinel badge's visibility.
 * Until v6.20.32 the badge was resident in the header; from v6.20.33
 * it is an overlay that appears only when the status CHANGES and
 * fades after a fixed window (SENTINEL_BADGE_DISPLAY_MS, or
 * SENTINEL_BADGE_COMPLETE_DISPLAY_MS for the 完走 state). Every new
 * change restarts the window, so a run of changes (e.g. the
 * post-save checkpoints +2s/+5s/+10s…) keeps the badge up until the
 * last one has had its full window. An empty text hides the badge
 * immediately. Display only — recording is untouched.
 *
 * v7.0.3: the settings toggle 「センチネル常時表示」 switches the
 * machine into always-visible mode (setAlwaysVisible / the
 * alwaysVisible option): while a status text exists the badge stays
 * on screen, like the resident badge of v6.20.32 and earlier, and
 * no fade timer runs. Turning it back off re-arms the timed window
 * from the last known status, so the badge behaves exactly as if
 * that status had just changed. An empty text hides the badge in
 * both modes (there is no record to show).
 *
 * Feed it the tracker status ({ text, complete }) whenever it
 * changes; read visibility via get visible() or the onChange
 * callback. Timers are injectable for tests.
 */
export function createSentinelBadgeVisibility({
  onChange = null,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  alwaysVisible = false,
} = {}) {
  let visible = false;
  let timer = null;
  let always = Boolean(alwaysVisible);
  let lastText = '';
  let lastComplete = false;
  const emit = () => {
    if (onChange) {
      try {
        onChange(visible);
      } catch (_) {
        /* display must never break the app */
      }
    }
  };
  const setVisible = (next) => {
    if (visible === next) return;
    visible = next;
    emit();
  };
  const clearTimer = () => {
    if (timer !== null) {
      try {
        clearTimeoutFn(timer);
      } catch (_) {
        /* ignore */
      }
      timer = null;
    }
  };
  const armTimer = () => {
    const ms = lastComplete
      ? SENTINEL_BADGE_COMPLETE_DISPLAY_MS
      : SENTINEL_BADGE_DISPLAY_MS;
    timer = setTimeoutFn(() => {
      timer = null;
      setVisible(false);
    }, ms);
  };
  return {
    get visible() {
      return visible;
    },
    get alwaysVisible() {
      return always;
    },
    /** Feed the latest tracker status. Call on every change. */
    update(status) {
      const text = status && typeof status.text === 'string' ? status.text : '';
      lastText = text;
      lastComplete = Boolean(status && status.complete);
      clearTimer();
      if (!text) {
        setVisible(false);
        return visible;
      }
      setVisible(true);
      if (!always) armTimer();
      return visible;
    },
    /**
     * v7.0.3: switch always-visible mode (the 「センチネル常時表示」
     * setting). On: cancel any pending fade and show the badge for
     * as long as a status text exists. Off: re-arm the timed window
     * from the last known status.
     */
    setAlwaysVisible(on) {
      const next = Boolean(on);
      if (next === always) return visible;
      always = next;
      clearTimer();
      if (!lastText) {
        setVisible(false);
        return visible;
      }
      setVisible(true);
      if (!always) armTimer();
      return visible;
    },
    /** Hide now and stop watching the clock (unmount / discard). */
    dispose() {
      clearTimer();
      setVisible(false);
    },
  };
}

/**
 * v6.20.34: write the badge's visibility straight to the DOM.
 *
 * In v6.20.33 the machine's onChange fed React state, so every
 * pop / fade re-rendered the whole app — and the fade lands a few
 * seconds after each sentinel checkpoint, squarely inside the
 * post-autosave window where a memory-edge session is likeliest
 * to be playing back. app.js now hands this function the badge
 * element and showing / hiding it never touches React state.
 * A missing element is skipped (the badge span only exists
 * while a status text does).
 */
export function applySentinelBadgeDom(el, visible) {
  if (el && el.style) el.style.display = visible ? '' : 'none';
}
