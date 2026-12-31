/**
 * referencesModal.js — リファレンス（プロジェクト同梱ドキュメント）の管理画面。
 *
 * v6.20.39: 楽曲情報・歌詞メモ・登場キャラクターのリファレンスシート
 * などをプロジェクトに同梱するための枠。データは referencesModel.js の
 * state 正規形（project.json では参照のみ、実ファイルはZIP内
 * references/ に格納され、オートセーブにも含まれる）。
 *
 * メモリ安全:
 * - 画像は Blob のまま保持し、デコードは表示時にブラウザへ任せる。
 *   一覧サムネイルは IntersectionObserver で視界に入ったものだけ
 *   オブジェクトURLを作る遅延読み込みで、全画像を一括で開かない。
 * - 大きな拡大プレビューは選択中の1件だけ。
 *
 * v6.20.37 の教訓（サムネイル作成の確定クラッシュ）に従い、hooks は
 * 早期リターンの前に全て置く。テキスト編集はモーダル内ドラフトに留め、
 * 「保存」・項目切替・閉じる で1回だけ親へ反映する。
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import {
  normalizeReferences,
  createTextReference,
  createImageReference,
  addReference,
  updateReference,
  removeReference,
  checkReferenceAddition,
  checkReferenceReplacement,
  referenceExtFromFileName,
  referenceKindForExt,
  referenceTextBytes,
  referencesTotalBytes,
  formatReferenceBytes,
  REFERENCE_MAX_COUNT,
  REFERENCE_MAX_TOTAL_BYTES,
} from './referencesModel.js?ver=8.4.2';
import { guardDelete, DeleteModeSwitch } from './deleteGuard.js?ver=8.4.2';

const html = htm.bind(React.createElement);

// ---------------------------------------------------------------------------
// 画像の遅延サムネイル／プレビュー（オブジェクトURLは表示時だけ作る）
// ---------------------------------------------------------------------------

function useLazyObjectUrl(blob, eager = false) {
  const [url, setUrl] = useState(null);
  const holderRef = useRef(null);
  useEffect(() => {
    if (!(blob instanceof Blob)) {
      setUrl(null);
      return undefined;
    }
    let live = true;
    let objUrl = null;
    const make = () => {
      if (objUrl) return;
      objUrl = URL.createObjectURL(blob);
      if (live) setUrl(objUrl);
    };
    let io = null;
    if (eager || typeof IntersectionObserver === 'undefined' || !holderRef.current) {
      make();
    } else {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            make();
            io.disconnect();
          }
        },
        { rootMargin: '160px' }
      );
      io.observe(holderRef.current);
    }
    return () => {
      live = false;
      if (io) io.disconnect();
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [blob, eager]);
  return [url, holderRef];
}

function LazyThumb({ blob, label }) {
  const [url, holderRef] = useLazyObjectUrl(blob, false);
  return html`
    <span
      ref=${holderRef}
      className="block w-14 h-14 shrink-0 rounded bg-zinc-800 border border-zinc-700 overflow-hidden"
    >
      ${url
        ? html`<img src=${url} alt=${label} className="w-full h-full object-cover" draggable=${false} />`
        : html`<span className="flex w-full h-full items-center justify-center text-[10px] text-zinc-500">画像</span>`}
    </span>
  `;
}

function PreviewImage({ blob, label }) {
  const [url, holderRef] = useLazyObjectUrl(blob, true);
  return html`
    <div ref=${holderRef} className="flex-1 min-h-0 flex items-center justify-center bg-zinc-950/60 rounded border border-zinc-800 overflow-auto p-2">
      ${url
        ? html`<img src=${url} alt=${label} className="max-w-full max-h-full object-contain" draggable=${false} />`
        : html`<span className="text-xs text-zinc-500">読み込み中…</span>`}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 簡易Markdownプレビュー（外部ライブラリなし・要素として構築するので
// HTML注入は起きない。リンクは遷移させずテキストとして見せる）
// ---------------------------------------------------------------------------

/**
 * v7.0.1: 線形スキャナ。従来の正規表現
 * /(\[[^\]]*\]\([^)]*\))|…/g は、閉じない `[` が並ぶ入力で
 * 各位置から末尾まで走査し直すため O(n²) だった（80,000字で約6秒）。
 * ここでは特殊文字の次の出現位置をキャッシュしながら1回だけ走査する。
 * 対応する記法は従来と同じ: `code` / **strong** / ~~del~~ / *em* /
 * [label](url)（リンクは遷移させずラベルだけ表示）。
 */
export function renderInline(text, keyPrefix) {
  const src = String(text || '');
  const out = [];
  let k = 0;
  let plainStart = 0;
  let i = 0;
  // 次の出現位置キャッシュ（-1 = もう無い）。i が進んでも、キャッシュ済み
  // 位置が i より後ろならそれが「次の出現」であり続けるため再走査しない。
  const nextCache = { '`': -2, '*': -2, '~': -2, ']': -2, ')': -2 };
  const nextOf = (ch, from) => {
    const cached = nextCache[ch];
    if (cached === -1 || cached >= from) return cached;
    const found = src.indexOf(ch, from);
    nextCache[ch] = found;
    return found;
  };
  const flushPlain = (end) => {
    if (end > plainStart) out.push(src.slice(plainStart, end));
  };
  const pushToken = (element, end) => {
    flushPlain(i);
    out.push(element);
    i = end;
    plainStart = end;
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '`') {
      const close = nextOf('`', i + 1);
      if (close > i + 1) {
        const key = `${keyPrefix}-i${k++}`;
        const body = src.slice(i + 1, close);
        pushToken(
          html`<code key=${key} className="px-1 rounded bg-zinc-800 text-amber-200 text-[0.9em]">${body}</code>`,
          close + 1
        );
        continue;
      }
    } else if (ch === '*') {
      if (src[i + 1] === '*') {
        const close = nextOf('*', i + 2);
        if (close > i + 2 && src[close + 1] === '*') {
          const key = `${keyPrefix}-i${k++}`;
          const body = src.slice(i + 2, close);
          pushToken(html`<strong key=${key} className="font-bold text-zinc-50">${body}</strong>`, close + 2);
          continue;
        }
        // strong にならない `**` は1文字だけ素通しし、次の `*` から
        // em として解釈し直す（従来の正規表現と同じ左端優先）。
      } else {
        const close = nextOf('*', i + 1);
        if (close > i + 1) {
          const body = src.slice(i + 1, close);
          if (!body.includes('\n')) {
            const key = `${keyPrefix}-i${k++}`;
            pushToken(html`<em key=${key}>${body}</em>`, close + 1);
            continue;
          }
        }
      }
    } else if (ch === '~' && src[i + 1] === '~') {
      const close = nextOf('~', i + 2);
      if (close > i + 2 && src[close + 1] === '~') {
        const key = `${keyPrefix}-i${k++}`;
        const body = src.slice(i + 2, close);
        pushToken(html`<s key=${key}>${body}</s>`, close + 2);
        continue;
      }
    } else if (ch === '[') {
      const closeBracket = nextOf(']', i + 1);
      if (closeBracket >= 0 && src[closeBracket + 1] === '(') {
        const closeParen = nextOf(')', closeBracket + 2);
        if (closeParen >= 0) {
          const key = `${keyPrefix}-i${k++}`;
          const label = src.slice(i + 1, closeBracket);
          pushToken(
            html`<span key=${key} className="text-sky-300 underline decoration-dotted">${label}</span>`,
            closeParen + 1
          );
          continue;
        }
      }
    }
    i++;
  }
  flushPlain(src.length);
  return out;
}

function MarkdownPreview({ text }) {
  const blocks = useMemo(() => {
    const lines = String(text || '').split('\n');
    const out = [];
    let i = 0;
    let key = 0;
    const nextKey = () => `b${key++}`;
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++;
        out.push(
          html`<pre key=${nextKey()} className="my-2 p-2 rounded bg-zinc-900 border border-zinc-800 text-[12px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-all">${buf.join('\n')}</pre>`
        );
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        const level = heading[1].length;
        const cls =
          level === 1
            ? 'text-lg font-bold mt-3 mb-1 text-zinc-50'
            : level === 2
              ? 'text-base font-bold mt-3 mb-1 text-zinc-50'
              : 'text-sm font-bold mt-2 mb-1 text-zinc-100';
        out.push(html`<div key=${nextKey()} className=${cls}>${renderInline(heading[2], nextKey())}</div>`);
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        out.push(html`<hr key=${nextKey()} className="my-3 border-zinc-700" />`);
        i++;
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        out.push(
          html`<ul key=${nextKey()} className="my-1 pl-5 list-disc space-y-0.5">
            ${items.map((it, j) => html`<li key=${j}>${renderInline(it, `${nextKey()}-${j}`)}</li>`)}
          </ul>`
        );
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        out.push(
          html`<ol key=${nextKey()} className="my-1 pl-5 list-decimal space-y-0.5">
            ${items.map((it, j) => html`<li key=${j}>${renderInline(it, `${nextKey()}-${j}`)}</li>`)}
          </ol>`
        );
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(
          html`<blockquote key=${nextKey()} className="my-2 pl-3 border-l-2 border-zinc-600 text-zinc-300">
            ${buf.map((b, j) => html`<div key=${j}>${renderInline(b, `${nextKey()}-${j}`)}</div>`)}
          </blockquote>`
        );
        continue;
      }
      if (!line.trim()) {
        i++;
        continue;
      }
      const buf = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+[.)]\s|\s*>)/.test(lines[i])
      ) {
        buf.push(lines[i]);
        i++;
      }
      out.push(
        html`<p key=${nextKey()} className="my-1 leading-relaxed">
          ${buf.map((b, j) => html`<span key=${j}>${renderInline(b, `${nextKey()}-${j}`)}${j < buf.length - 1 ? html`<br />` : ''}</span>`)}
        </p>`
      );
    }
    return out;
  }, [text]);
  return html`<div className="text-[13px] text-zinc-200">${blocks}</div>`;
}

// ---------------------------------------------------------------------------
// 本体
// ---------------------------------------------------------------------------

export function ReferencesModal({ isOpen, onClose, references = [], onReferencesChange }) {
  const safeReferences = useMemo(() => normalizeReferences(references), [references]);
  const [selectedId, setSelectedId] = useState(null);
  const [notice, setNotice] = useState('');
  const [pasteName, setPasteName] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [draftText, setDraftText] = useState(null);
  const [draftForId, setDraftForId] = useState(null);
  const [renameDraft, setRenameDraft] = useState(null);
  const [showPasteForm, setShowPasteForm] = useState(false);
  const fileInputRef = useRef(null);
  const onReferencesChangeRef = useRef(onReferencesChange);
  // v7.0.1: 非同期のファイル読み込み完了時に最新の一覧へ積むための参照。
  const safeReferencesRef = useRef(safeReferences);
  safeReferencesRef.current = safeReferences;
  useEffect(() => {
    onReferencesChangeRef.current = onReferencesChange;
  });

  const selected = useMemo(
    () => safeReferences.find((r) => r.id === selectedId) || safeReferences[0] || null,
    [safeReferences, selectedId]
  );

  // 編集中ドラフトを親へ1回だけ反映する（項目切替・閉じる・保存ボタン）。
  // v7.0.1: 上限チェックを通ってからドラフトをクリアする。従来は
  // チェック前にクリアしていたため、256KB超の編集が警告と一緒に
  // 破棄されていた。通らなければドラフトを残して警告し、false を返す
  // （呼び出し側は項目切替・閉じるを止める）。
  const flushDraft = useCallback(() => {
    if (draftForId === null || draftText === null) return true;
    const target = safeReferences.find((r) => r.id === draftForId);
    if (!target || target.kind !== 'text' || target.text === draftText) {
      setDraftText(null);
      setDraftForId(null);
      return true;
    }
    const err = checkReferenceReplacement(safeReferences, target.id, referenceTextBytes(draftText));
    if (err) {
      setNotice(`${err}（編集内容は保持しています）`);
      return false;
    }
    onReferencesChangeRef.current(updateReference(safeReferences, target.id, { text: draftText }));
    setDraftText(null);
    setDraftForId(null);
    return true;
  }, [draftForId, draftText, safeReferences]);

  // 閉じたらドラフトを反映してから閉じる（未保存の編集を落とさない）。
  // 上限超過で反映できない間は閉じず、警告と編集内容を残す。
  const handleClose = useCallback(() => {
    if (!flushDraft()) return;
    onClose?.();
  }, [flushDraft, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setNotice('');
      setShowPasteForm(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const totalBytes = referencesTotalBytes(safeReferences);

  const selectReference = (id) => {
    if (!flushDraft()) return;
    setSelectedId(id);
    setRenameDraft(null);
  };

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    // まず全ファイルを読んで候補化する（上限判定は完了時点の最新一覧に
    // 対して行う。v7.0.1: 従来は開始時点の一覧から次状態を作り、
    // 読み込み中に起きた編集・削除・追加を古い一覧で上書きしていた）。
    const candidates = [];
    const readErrors = [];
    for (const file of files) {
      const ext = referenceExtFromFileName(file.name);
      const kind = referenceKindForExt(ext);
      if (!kind) {
        readErrors.push(`${file.name}: 対応していない形式です（.md / .txt / .png / .jpg / .webp / .gif）`);
        continue;
      }
      if (kind === 'text') {
        const text = await file.text();
        const entry = createTextReference(file.name, text, ext);
        if (!entry) {
          readErrors.push(`${file.name}: サイズ上限を超えています`);
          continue;
        }
        candidates.push({ fileName: file.name, entry });
      } else {
        const entry = createImageReference(file.name, file);
        if (!entry) {
          readErrors.push(`${file.name}: サイズ上限を超えています`);
          continue;
        }
        candidates.push({ fileName: file.name, entry });
      }
    }
    if (candidates.length === 0) {
      if (readErrors.length > 0) setNotice(readErrors.join(' / '));
      return;
    }
    // 純粋関数として切り出し、関数型更新（最新状態への適用）と
    // 通知・選択の計算（直近の一覧で見積もる）の両方に使う。
    const applyCandidates = (base) => {
      let next = normalizeReferences(base);
      const errors = [];
      let added = 0;
      let lastId = null;
      for (const { fileName, entry } of candidates) {
        const limitError = checkReferenceAddition(next, entry);
        if (limitError) {
          errors.push(`${fileName}: ${limitError}`);
          continue;
        }
        next = addReference(next, entry);
        added++;
        lastId = entry.id;
      }
      return { next, errors, added, lastId };
    };
    const preview = applyCandidates(safeReferencesRef.current);
    onReferencesChange((prev) => applyCandidates(prev).next);
    if (preview.added > 0 && preview.lastId) setSelectedId(preview.lastId);
    const errors = [...readErrors, ...preview.errors];
    setNotice(
      errors.length > 0
        ? errors.join(' / ')
        : preview.added > 0
          ? `${preview.added}件のリファレンスを追加しました`
          : ''
    );
  };

  const handlePasteAdd = () => {
    const name = pasteName.trim() || 'メモ.md';
    const ext = referenceExtFromFileName(name) || 'md';
    if (referenceKindForExt(ext) !== 'text') {
      setNotice('貼り付けで追加できるのはテキスト（.md / .txt）だけです');
      return;
    }
    const err = checkReferenceAddition(safeReferences, {
      kind: 'text',
      size: referenceTextBytes(pasteText),
    });
    if (err) {
      setNotice(err);
      return;
    }
    const entry = createTextReference(name, pasteText, ext);
    if (!entry) {
      setNotice('サイズ上限を超えています');
      return;
    }
    const next = addReference(safeReferences, entry);
    onReferencesChange(next);
    setSelectedId(entry.id);
    setPasteName('');
    setPasteText('');
    setShowPasteForm(false);
    setNotice('テキストリファレンスを追加しました');
  };

  const handleDownload = (entry) => {
    const blob =
      entry.kind === 'text'
        ? new Blob([entry.text || ''], { type: 'text/plain;charset=utf-8' })
        : entry.blob;
    if (!(blob instanceof Blob)) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const commitRename = (entry) => {
    const name = (renameDraft ?? '').trim();
    setRenameDraft(null);
    if (!name || name === entry.name) return;
    onReferencesChange(updateReference(safeReferences, entry.id, { name }));
  };

  const editingText =
    selected && selected.kind === 'text'
      ? draftForId === selected.id && draftText !== null
        ? draftText
        : selected.text
      : '';

  return html`
    <div className="fixed inset-0 z-[95] bg-zinc-950/[0.98] flex flex-col text-zinc-100">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 flex-wrap">
        <span className="text-sm font-bold">📚 リファレンス</span>
        <span className="text-[11px] text-zinc-400">
          ${`${safeReferences.length}件 / 合計 ${formatReferenceBytes(totalBytes)}（上限 ${REFERENCE_MAX_COUNT}件・${formatReferenceBytes(REFERENCE_MAX_TOTAL_BYTES)}）`}
        </span>
        <span className="flex-1"></span>
        <${DeleteModeSwitch} />
        <button
          onClick=${() => fileInputRef.current?.click()}
          className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 border border-sky-400/70 text-[11px] font-bold text-white"
        >
          ファイルを追加
        </button>
        <button
          onClick=${() => setShowPasteForm((v) => !v)}
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px] font-bold"
        >
          テキストを貼り付け
        </button>
        <button
          onClick=${handleClose}
          className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px] font-bold"
        >
          閉じる
        </button>
        <input
          ref=${fileInputRef}
          type="file"
          accept=".md,.txt,.png,.jpg,.jpeg,.webp,.gif"
          multiple
          className="hidden"
          onChange=${(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      ${notice &&
      html`<div className="px-3 py-1.5 text-[11px] bg-amber-950/70 text-amber-200 border-b border-amber-900">${notice}</div>`}
      ${showPasteForm &&
      html`
        <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-900/60 space-y-2">
          <input
            value=${pasteName}
            onInput=${(e) => setPasteName(e.target.value)}
            placeholder="ファイル名（例: 歌詞メモ.md）"
            className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[12px]"
          />
          <textarea
            value=${pasteText}
            onInput=${(e) => setPasteText(e.target.value)}
            placeholder="ここにテキストを貼り付け"
            rows=${6}
            className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[12px] leading-relaxed"
          ></textarea>
          <div className="flex gap-2">
            <button
              onClick=${handlePasteAdd}
              className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 border border-sky-400/70 text-[11px] font-bold text-white"
            >
              この内容で追加
            </button>
            <button
              onClick=${() => setShowPasteForm(false)}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px]"
            >
              キャンセル
            </button>
          </div>
        </div>
      `}

      <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
        <div className="sm:w-72 shrink-0 border-b sm:border-b-0 sm:border-r border-zinc-800 overflow-y-auto max-h-56 sm:max-h-none">
          ${safeReferences.length === 0 &&
          html`<div className="p-3 text-[12px] text-zinc-400 leading-relaxed">
            まだリファレンスがありません。楽曲情報・歌詞メモ・キャラクターのリファレンスシート（Markdown / テキスト / 画像）をプロジェクトに同梱できます。同梱した資料はプロジェクトZIPとオートセーブに保存され、AI向けの仕様コピーにも一覧が載ります。
          </div>`}
          ${safeReferences.map(
            (entry) => html`
              <button
                key=${entry.id}
                onClick=${() => selectReference(entry.id)}
                className=${`w-full flex items-center gap-2 px-2 py-2 text-left border-b border-zinc-800/70 ${
                  selected && selected.id === entry.id ? 'bg-zinc-800/80' : 'hover:bg-zinc-900'
                }`}
              >
                ${entry.kind === 'image'
                  ? html`<${LazyThumb} blob=${entry.blob} label=${entry.name} />`
                  : html`<span className="w-14 h-14 shrink-0 rounded bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-bold text-zinc-300">.${entry.ext}</span>`}
                <span className="min-w-0">
                  <span className="block text-[12px] font-bold truncate">${entry.name}</span>
                  <span className="block text-[10px] text-zinc-400">
                    ${`${entry.kind === 'text' ? 'テキスト' : '画像'} (.${entry.ext}) ・ ${formatReferenceBytes(entry.size)}`}
                  </span>
                </span>
              </button>
            `
          )}
        </div>

        <div className="flex-1 min-w-0 min-h-0 flex flex-col p-3 gap-2 overflow-y-auto">
          ${!selected &&
          html`<div className="text-[12px] text-zinc-500">左の一覧からリファレンスを選んでください。</div>`}
          ${selected &&
          html`
            <div className="flex items-center gap-2 flex-wrap">
              <input
                value=${renameDraft !== null ? renameDraft : selected.name}
                onInput=${(e) => setRenameDraft(e.target.value)}
                onBlur=${() => commitRename(selected)}
                onKeyDown=${(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="flex-1 min-w-40 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[13px] font-bold"
              />
              <button
                onClick=${() => handleDownload(selected)}
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-[11px] font-bold"
              >
                ファイルとして保存
              </button>
              <button
                data-del-guard="1"
                onClick=${guardDelete(() => {
                  const next = removeReference(safeReferences, selected.id);
                  onReferencesChange(next);
                  setSelectedId(next[0]?.id || null);
                })}
                className="px-2 py-1 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-600/70 text-[11px] font-bold text-rose-200"
              >
                削除
              </button>
            </div>
            ${selected.kind === 'image'
              ? html`<${PreviewImage} blob=${selected.blob} label=${selected.name} />`
              : html`
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-400">編集欄で直して「保存」を押すと反映されます（プレビューは Markdown 簡易表示）</span>
                    <span className="flex-1"></span>
                    <button
                      onClick=${flushDraft}
                      className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 border border-sky-400/70 text-[11px] font-bold text-white"
                    >
                      保存
                    </button>
                  </div>
                  <div className="grid md:grid-cols-2 gap-2 flex-1 min-h-0">
                    <textarea
                      value=${editingText}
                      onInput=${(e) => {
                        setDraftForId(selected.id);
                        setDraftText(e.target.value);
                      }}
                      className="w-full h-full min-h-40 px-2 py-2 rounded bg-zinc-900 border border-zinc-700 text-[12px] leading-relaxed font-mono"
                    ></textarea>
                    <div className="min-h-40 px-3 py-2 rounded bg-zinc-900/50 border border-zinc-800 overflow-y-auto">
                      <${MarkdownPreview} text=${editingText} />
                    </div>
                  </div>
                `}
          `}
        </div>
      </div>
    </div>
  `;
}
