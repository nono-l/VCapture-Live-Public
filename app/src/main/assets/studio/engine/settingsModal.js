import {SampleSources} from './sampleSources.js';
/**
 * v6.18.0: 設定画面（全般・自動保存・プレビュー）
 * 設定値はブラウザ（localStorage）に保存され、プロジェクトZIPには含まれない。
 */
import React from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import {
  appSettings,
  useAppSettings,
  previewSettings,
  usePreviewSettings,
  PREVIEW_FPS_OPTIONS,
  AUTOSAVE_DELAY_OPTIONS,
  HEADER_BUTTON_DEFS,
} from './appSettings.js?ver=8.4.2';

const html = htm.bind(React.createElement);

function Section({ title, desc, children }) {
  return html`
    <section className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2">
      <div>
        <div className="text-[12px] font-bold text-zinc-100">${title}</div>
        ${desc && html`<div className="text-[10px] text-zinc-500 leading-snug">${desc}</div>`}
      </div>
      ${children}
    </section>
  `;
}

function Row({ label, hint, children }) {
  return html`
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[11px] text-zinc-200">${label}</div>
        ${hint && html`<div className="text-[9px] text-zinc-500 leading-snug">${hint}</div>`}
      </div>
      <div className="flex items-center gap-1 shrink-0">${children}</div>
    </div>
  `;
}

function Seg({ value, options, onChange }) {
  return html`
    <div className="flex items-center gap-0.5 bg-zinc-950 p-0.5 rounded border border-zinc-800">
      ${options.map(
        ([v, label]) => html`
          <button
            key=${String(v)}
            type="button"
            onClick=${() => onChange(v)}
            className=${`px-2 py-0.5 rounded text-[10px] font-semibold ${
              String(value) === String(v) ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            ${label}
          </button>
        `
      )}
    </div>
  `;
}

export function SettingsModal({
  isOpen,
  onClose,
  locale,
  locales = [],
  onChangeLocale,
  feedbackUrl = '',
  autoSaveStatusText = '',
  canSaveNow = false,
  onSaveNow,
  onDiscardAutoSave,
  exportConfig = null,
  onChangeExportConfig,
  exportBusy = false,
  onOpenProExport = null, // v6.19.0
  onOpenBenchmark, // v6.18.18
  midiBankStatus = null, // v8.1.1: { bank, bg } (getMidiBankStatus / getMidiStageBgStatus)
  onPickMidiBank = null,
  onRemoveMidiBank = null,
  onPickMidiBg = null,
  onRemoveMidiBg = null,
}) {
  const app = useAppSettings();
  const prev = usePreviewSettings();
  if (!isOpen) return null;

  return html`
    <div className="fixed inset-0 z-[100090] bg-black/85 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-lg max-h-full flex flex-col rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="px-3 py-2 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/90">
          <div className="flex items-center gap-2">
            <${Icons.Sliders} className="w-4 h-4 text-zinc-300" />
            <span className="text-sm font-bold">設定</span>
            <span className="text-[10px] text-zinc-500">このブラウザに保存されます</span>
          </div>
          <button onClick=${onClose} className="p-1 rounded hover:bg-zinc-800" title="閉じる">
            <${Icons.X} className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          <${SampleSources} />
          <${Section} title="全般">
            <${Row} label="言語 / Language">
              <select
                data-no-i18n="1"
                value=${locale}
                onChange=${(e) => onChangeLocale?.(e.target.value)}
                aria-label="Language"
                className="px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-bold"
              >
                ${locales.map((l) => html`<option key=${l.id} value=${l.id}>${l.label || l.short || l.id}</option>`)}
              </select>
            <//>
            ${feedbackUrl && html`
              <${Row} label="翻訳フィードバック" hint="訳の間違いや分かりにくい表現を Discord で受け付けています">
                <a
                  href=${feedbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-1 rounded bg-indigo-950/90 hover:bg-indigo-800 border border-indigo-500/60 text-[10px] font-bold text-indigo-200"
                >💬 Discordを開く</a>
              <//>
            `}
            <${Row} label="新バージョンのお知らせ" hint="アップデート後の初回起動時に「新機能」画面を自動で開く">
              <${Seg}
                value=${app.whatsNewPopup ? 'on' : 'off'}
                options=${[['on', '表示する'], ['off', '表示しない']]}
                onChange=${(v) => appSettings.set({ whatsNewPopup: v === 'on' })}
              />
            <//>
            <${Row} label="デバッグモード" hint="ONにすると、編集画面の上にデバッグバー（📋 貼って実行／ベンチマーク／コマンド）を出します。この端末だけに記憶します">
              <${Seg}
                value=${app.debugMode ? 'on' : 'off'}
                options=${[['on', 'ON'], ['off', 'OFF']]}
                onChange=${(v) => appSettings.set({ debugMode: v === 'on' })}
              />
            <//>
            <${Row} label="センチネル常時表示" hint="ONにすると、セッション記録（見張り）のバッジを常に表示します。OFFでは状態が変わったときだけ数秒表示します。この端末だけに記憶します">
              <${Seg}
                value=${app.sentinelAlwaysVisible ? 'on' : 'off'}
                options=${[['on', 'ON'], ['off', 'OFF']]}
                onChange=${(v) => appSettings.set({ sentinelAlwaysVisible: v === 'on' })}
              />
            <//>
          <//>

          <${Section} title="ヘッダーのボタン" desc="「読込 ▾」メニューと同じ機能のボタンです。ONにしたものだけヘッダーに並べます。OFFでもメニューからいつでも使えます。">
            <div className="flex flex-wrap gap-1">
              ${HEADER_BUTTON_DEFS.map(
                (d) => html`
                  <button
                    key=${d.id}
                    type="button"
                    onClick=${() => appSettings.set({ headerButtons: { [d.id]: !app.headerButtons?.[d.id] } })}
                    className=${`px-2 py-1 rounded border text-[10px] font-bold ${
                      app.headerButtons?.[d.id]
                        ? 'bg-sky-700 border-sky-400 text-white'
                        : 'bg-zinc-950 border-zinc-700 text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    ${app.headerButtons?.[d.id] ? '✓ ' : ''}${d.label}
                  </button>
                `
              )}
            </div>
            <div className="text-[9px] text-zinc-500">「音源」は押すと差し替え前の注意を表示します。</div>
          <//>

          <${Section} title="自動保存" desc="編集内容をブラウザ内（IndexedDB）に保存し、次に開いたときに復元できます。プロジェクトZIPの保存とは別です。">
            <${Row} label="自動保存">
              <${Seg}
                value=${app.autoSaveEnabled ? 'on' : 'off'}
                options=${[['on', 'ON'], ['off', 'OFF']]}
                onChange=${(v) => appSettings.set({ autoSaveEnabled: v === 'on' })}
              />
            <//>
            <${Row} label="保存するタイミング" hint="編集が止まってから保存するまでの秒数。大きなプロジェクトで操作が重いときは長めに">
              <select
                value=${String(app.autoSaveDelaySec)}
                disabled=${!app.autoSaveEnabled}
                onChange=${(e) => appSettings.set({ autoSaveDelaySec: Number(e.target.value) })}
                className="px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] disabled:opacity-40"
              >
                ${AUTOSAVE_DELAY_OPTIONS.map((s) => html`<option key=${s} value=${String(s)}>${s}秒後</option>`)}
              </select>
            <//>
            <${Row} label="状態" hint=${autoSaveStatusText || 'まだ保存されていません'}>
              <button
                onClick=${onSaveNow}
                disabled=${!canSaveNow}
                className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[10px] font-bold text-white"
              >今すぐ保存</button>
              <button
                onClick=${() => {
                  if (window.confirm('ブラウザ内の自動保存データを削除します。よろしいですか？（プロジェクトZIPは消えません）')) onDiscardAutoSave?.();
                }}
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-rose-900 border border-zinc-700 text-[10px] text-zinc-300"
              >保存データを削除</button>
            <//>
          <//>

          <${Section} title="MIDI音源バンク" desc="MIDIの再生音を作るサウンドフォントと、MIDIステージの背景画は、端末内に登録するとこの端末の中に保存します。サーバーやバーミリオンハブに置かれている環境では自動で取得されます。プロジェクトZIPには含まれないため、別の端末で開いたらその端末で登録してください">
            <${Row}
              label="音源バンク (.sf2)"
              hint=${!midiBankStatus
                ? '確認中...'
                : midiBankStatus.bank?.registered
                  ? `登録済み: ${midiBankStatus.bank.name || ''} (${((midiBankStatus.bank.size || 0) / (1024 * 1024)).toFixed(1)} MB)`
                  : '未登録（サーバー／ハブに音源がある環境では自動取得されます）'}
            >
              <button
                onClick=${onPickMidiBank}
                className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-[10px] font-bold text-white"
              >${midiBankStatus?.bank?.registered ? '差し替える' : '登録する'}</button>
              ${midiBankStatus?.bank?.registered && html`
                <button
                  onClick=${() => {
                    if (window.confirm('端末内の音源バンクを削除します。よろしいですか？（MIDIの再生音が作れなくなります）')) onRemoveMidiBank?.();
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-rose-900 border border-zinc-700 text-[10px] text-zinc-300"
                >削除</button>
              `}
            <//>
            <${Row}
              label="ステージ背景画"
              hint=${!midiBankStatus
                ? '確認中...'
                : midiBankStatus.bg?.registered
                  ? `登録済み: ${midiBankStatus.bg.name || ''} (${((midiBankStatus.bg.size || 0) / (1024 * 1024)).toFixed(1)} MB)`
                  : '未登録（サーバー／ハブに背景画がある環境では自動取得されます）'}
            >
              <button
                onClick=${onPickMidiBg}
                className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-[10px] font-bold text-white"
              >${midiBankStatus?.bg?.registered ? '差し替える' : '登録する'}</button>
              ${midiBankStatus?.bg?.registered && html`
                <button
                  onClick=${() => {
                    if (window.confirm('端末内のステージ背景画を削除します。よろしいですか？')) onRemoveMidiBg?.();
                  }}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-rose-900 border border-zinc-700 text-[10px] text-zinc-300"
                >削除</button>
              `}
            <//>
            <div className="text-[9px] text-zinc-500 leading-snug">音源は TimGM6mb.sf2（GPL v2、© 2004 Tim Brechbill / 2010 David Bolton）のような .sf2 ファイルを想定しています。ブラウザの保存領域が消えた場合は、もう一度登録してください。</div>
          <//>

          ${exportConfig && html`
            <${Section} title="書き出し（このプロジェクト）" desc="「保存 ▾」→「動画を書き出す」で使う設定です。プロジェクトZIPに保存されます。">
              <${Row} label="サイズ・画質" hint="目標サイズは書き出し後のMP4がその容量に収まるよう画質を自動調整します">
                <select
                  value=${exportConfig.sizeLimitEnabled ? `mb:${exportConfig.targetSizeMb}` : `br:${exportConfig.bitrate}`}
                  disabled=${exportBusy}
                  onChange=${(e) => {
                    const v = String(e.target.value);
                    if (v.startsWith('mb:')) onChangeExportConfig?.({ sizeLimitEnabled: true, targetSizeMb: Number(v.slice(3)) || 50 });
                    else onChangeExportConfig?.({ sizeLimitEnabled: false, bitrate: Number(v.slice(3)) || 6_000_000 });
                  }}
                  className="px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-mono disabled:opacity-40"
                >
                  ${exportConfig.sizeLimitEnabled && ![10, 25, 50, 100].includes(Number(exportConfig.targetSizeMb))
                    ? html`<option value=${`mb:${exportConfig.targetSizeMb}`}>目標${exportConfig.targetSizeMb}MB</option>`
                    : null}
                  <option value="mb:10">目標10MB</option>
                  <option value="mb:25">目標25MB</option>
                  <option value="mb:50">目標50MB</option>
                  <option value="mb:100">目標100MB</option>
                  ${!exportConfig.sizeLimitEnabled && ![6_000_000, 12_000_000].includes(Number(exportConfig.bitrate))
                    ? html`<option value=${`br:${exportConfig.bitrate}`}>${(Number(exportConfig.bitrate) / 1_000_000).toFixed(1)}Mbps</option>`
                    : null}
                  <option value="br:6000000">固定6Mbps</option>
                  <option value="br:12000000">固定12Mbps</option>
                </select>
              <//>
              <${Row} label="フレームレート">
                <${Seg}
                  value=${Number(exportConfig.fps)}
                  options=${[12, 15, 24, 30, 60].map((f) => [f, `${f}`])}
                  onChange=${(v) => !exportBusy && onChangeExportConfig?.({ fps: Number(v) })}
                />
              <//>
              ${onOpenProExport
                ? html`<${Row} label="プロ書き出し" hint="コンテナ（MP4/WebM/MKV）・映像コーデック（H.264/H.265/VP9/AV1）・音声フォーマットを細かく指定して書き出します">
                    <button
                      onClick=${onOpenProExport}
                      disabled=${exportBusy}
                      className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-[11px] font-bold text-white"
                    >詳細設定を開く</button>
                  <//>`
                : null}
              ${onOpenBenchmark
                ? html`<${Row} label="書き出しベンチマーク" hint="この端末で書き出しがどれくらい速いかを測ります。並列あり・なしを比べ、実時刻を焼き込んだ動画と最後にスコアを出します">
                    <button
                      onClick=${onOpenBenchmark}
                      disabled=${exportBusy}
                      className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-[11px] font-bold text-white"
                    >計測する</button>
                  <//>`
                : null}
            <//>
          `}

          <${Section} title="プレビュー" desc="編集画面のプレビューと小窓だけに効きます。書き出し・全画面の本番確認は常に720×1280・設定どおりのfpsです。">
            <${Row} label="描画fpsの上限" hint="「自動」は画面のリフレッシュごと（120Hz画面では毎秒120回）。重いときは30や24にすると一定のテンポで動きます">
              <${Seg}
                value=${prev.fpsCap}
                options=${PREVIEW_FPS_OPTIONS.map((v) => [v, v === 'auto' ? '自動' : `${v}`])}
                onChange=${(v) => previewSettings.setFpsCap(v)}
              />
            <//>
            <${Row} label="影" hint="「軽量」は影だけ半分の解像度で計算します（ぼかしがあるので見た目はほぼ同じ）。「OFF」は影を描きません">
              <${Seg}
                value=${prev.shadow}
                options=${[['full', '本番どおり'], ['lite', '軽量'], ['off', 'OFF']]}
                onChange=${(v) => previewSettings.setShadow(v)}
              />
            <//>
            ${prev.shadow === 'full'
              ? html`<${Row} label="影の自動調整" hint="再生中に描画が追いつかないときだけ、その再生の間は影を「軽量」で描きます。止めると「本番どおり」に戻ります">
                  <${Seg}
                    value=${prev.shadowAuto ? 'on' : 'off'}
                    options=${[['on', 'ON'], ['off', 'OFF']]}
                    onChange=${(v) => previewSettings.setShadowAuto(v === 'on')}
                  />
                <//>`
              : null}
            <${Row} label="描画の解像度" hint="「表示サイズ」は画面に映る大きさ×画面倍率で描くので、見た目はそのままで軽くなります">
              <${Seg}
                value=${prev.resolution}
                options=${[['fit', '表示サイズ'], ['full', '720×1280']]}
                onChange=${(v) => previewSettings.setResolution(v)}
              />
            <//>
          <//>
        </div>

        <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-900/90 flex justify-end">
          <button onClick=${onClose} className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-[11px] font-bold text-white">閉じる</button>
        </div>
      </div>
    </div>
  `;
}
