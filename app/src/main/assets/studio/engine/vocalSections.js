/**
 * v6.16.0: プロMIXのフレーズ区切り生成（proMixModal.js から分離）。
 * 起動時に重いプロMIX画面を読み込まずに使えるよう、小さなモジュールに切り出した。
 */
/**
 * v6.18.45: 区間の中の細かいピッチ補正（pitchEdits）を正規化する。
 * 1件: { id, startTime, endTime, cents(-1200〜1200), rampMs(5〜300, 既定40), note? }
 * start / end の短い書き方も受け付ける。range を渡すとその範囲（区間）に収まるものだけ残す。
 */
export function normalizePitchEdits(list, range = null) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((e, i) => {
    if (!e || typeof e !== 'object') return;
    let st = Number(e.startTime ?? e.start);
    let en = Number(e.endTime ?? e.end);
    if (!Number.isFinite(st) || !Number.isFinite(en)) return;
    if (range) {
      st = Math.max(st, Number(range.startTime) || 0);
      en = Math.min(en, Number(range.endTime) || en);
    }
    if (!(en - st >= 0.02)) return;
    const cents = Math.max(-1200, Math.min(1200, Math.round(Number(e.cents) || 0)));
    const rampMs = Math.max(5, Math.min(300, Math.round(Number(e.rampMs) || 40)));
    const item = {
      id: String(e.id || `pe-${Date.now().toString(36)}-${i}`),
      startTime: Number(st.toFixed(3)),
      endTime: Number(en.toFixed(3)),
      cents,
      rampMs,
    };
    if (e.note || e.aiComment) item.note = String(e.note || e.aiComment).slice(0, 120);
    out.push(item);
  });
  return out.sort((a, b) => a.startTime - b.startTime).slice(0, 200);
}

export function buildSectionsFromCutPoints(cutPoints, defaultTakeId, prevSections = []) {
  const pts = Array.from(
    new Set(
      (cutPoints || [])
        .map((v) => Math.max(0, Number(v) || 0))
        .map((v) => Number(v.toFixed(2)))
    )
  ).sort((a, b) => a - b);

  if (pts.length < 2) return [];
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i];
    const e = pts[i + 1];
    if (e - s < 0.08) continue;
    // Try to preserve previous take choice & pitch/gain settings if start time is close
    const match = prevSections.find((ps) => Math.abs((ps.startTime || 0) - s) < 0.25);
    out.push({
      id: match?.id || `vsec-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      label: match?.label || `フレーズ ${i + 1}`,
      startTime: s,
      endTime: e,
      selectedTakeId: match?.selectedTakeId || defaultTakeId || '',
      pitchSemitones: Number(match?.pitchSemitones) || 0,
      pitchCents: Number(match?.pitchCents) || 0,
      gainDb: Number(match?.gainDb) || 0,
      offsetMs: Number(match?.offsetMs) || 0,
      muted: Boolean(match?.muted),
      // v6.18.45: 区切り直しても、新しい区間に入る細かい補正は残す
      pitchEdits: normalizePitchEdits(
        prevSections.flatMap((ps) => ps.pitchEdits || []),
        { startTime: s, endTime: e }
      ),
    });
  }
  return out;
}
