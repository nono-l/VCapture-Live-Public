// VERMILION STUDIO — クリップの素材バインド差し替え（純粋関数）
// v7.0.12 で切り出し。アセット管理の一括置換（handleBatchSwapAsset）と
// 使用箇所ごとの単独差し替え（handleSwapSingleUsageAsset）が、同じ
// per-clip 変換を共有するための単一ソース。
//
// バインドの確定事項:
// - アセット管理の「タイムライン上の使用箇所」は、clip.assetId がデッキ
//   素材を指しているクリップだけが対象（usageMap は assetId 参照でのみ
//   構築される）。差し替えはこの assetId バインドだけを変更する。
// - クリップ内の差分画像切替（clip.assetSwaps）は別の仕組みで、
//   インスペクタで編集する。この差し替え（一括・単独とも）の対象外であり、
//   assetSwaps に触れると時刻ごとの切替まで巻き替わってしまうため、
//   ここでは一切変更しない。
// - タイミング・変形・キーフレーム等は保持する。寸法・尺が違う素材への
//   差し替え時の扱いは一括置換の従来挙動そのもの（動画はトリム範囲を
//   新素材の尺へリセットし、音量は既存値を維持、未設定なら 1）。
// - v7.0.13: 文字・図形クリップは、配置時（パッド／歌詞取り込み／
//   文字追加）と読み込み時（normalizeRestoredClip）に素材の
//   textStyle / shapeStyle がクリップ側へ複製され、描画は
//   clip.textStyle || asset.textStyle の順でクリップ側を優先する。
//   assetId だけ替えても古い文字・図形が描かれ続け、差し替えが
//   見た目に成立しない（実機確認前の監査で実証）。そのため差し替え
//   先の種類に合わせてクリップ側の複製を同期する：文字素材へは
//   その textStyle を複製し、図形素材へは shapeStyle を複製し、
//   それ以外（画像・動画・音声）へは両方を取り除く。textAnim /
//   animSpeed は保持する（文字へ戻したときに効く）。保存形式は
//   従来どおり（textStyle / shapeStyle は元々クリップの項目）。

// 1クリップの assetId バインドを toAsset へ差し替えた新しいクリップを返す。
// 既に toAsset を指している場合と引数が欠けている場合は、元のクリップを
// そのまま返す（no-op）。
export function applyClipAssetSwap(clip, toAsset) {
  if (!clip || !toAsset || !toAsset.id || clip.assetId === toAsset.id) return clip;
  const next = {
    ...clip,
    assetId: toAsset.id,
    ...(toAsset.isVideo
      ? {
          videoLoopMode: clip.videoLoopMode || 'fit',
          videoTrimStart: 0,
          videoTrimEnd: Number((toAsset.duration || 1).toFixed(3)),
        }
      : {}),
    ...(toAsset.isAudio || toAsset.isVideo
      ? { volume: clip.volume !== undefined ? clip.volume : 1 }
      : {}),
  };
  // v7.0.13: クリップ側に複製された文字・図形スタイルを差し替え先へ
  // 同期する（上の確定事項参照）。複製は配置時と同じ浅いコピー。
  if (toAsset.textStyle) {
    next.textStyle = { ...toAsset.textStyle };
    delete next.shapeStyle;
  } else if (toAsset.shapeStyle) {
    next.shapeStyle = { ...toAsset.shapeStyle };
    delete next.textStyle;
  } else {
    delete next.textStyle;
    delete next.shapeStyle;
  }
  return next;
}
