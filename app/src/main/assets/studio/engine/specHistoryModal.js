import React, { useState, useEffect, useMemo } from '/runtime/react.js';
import htm from '/runtime/htm.js';
import { Icons } from './icons.js?ver=8.4.2';
import { TRANSLATION_FEEDBACK_DISCORD_URL, getLocale } from './i18n.js?ver=8.4.2';
import {
  APP_VERSION,
  DISMISS_STORAGE_KEY,
  RELEASE_HISTORY,
  AI_FULL_SPEC_TEXT,
} from './releaseNotes.js?ver=8.4.2';

const html = htm.bind(React.createElement);

export function SpecHistoryModal({
  isOpen,
  onClose,
  initialTab = 'whatsnew', // 'whatsnew' | 'history' | 'spec'
  isAutoPopup = false,
  audioData = null,
  deck = [],
  clips = [],
  bpm = 128,
  beatOffset = 0,
}) {
  const [tab, setTab] = useState(initialTab);
  const [dontShowUntilNext, setDontShowUntilNext] = useState(true);
  const [includeCurrentContext, setIncludeCurrentContext] = useState(true);
  const [copyNotice, setCopyNotice] = useState('');
  const [historyShareScope, setHistoryShareScope] = useState('recent5'); // 'latest' | 'recent5' | 'all'
  const [historyNotice, setHistoryNotice] = useState('');
  const isMobileLike = useMemo(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const uaMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
    const coarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    return uaMobile || coarse;
  }, []);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab || 'whatsnew');
      setCopyNotice('');
      setHistoryNotice('');
      try {
        const saved = localStorage.getItem(DISMISS_STORAGE_KEY);
        setDontShowUntilNext(saved === APP_VERSION || isAutoPopup);
      } catch (_) {
        setDontShowUntilNext(true);
      }
    }
  }, [isOpen, initialTab, isAutoPopup]);

  const latestRelease = RELEASE_HISTORY[0] || {
    version: APP_VERSION,
    date: '',
    title: '',
    highlights: [],
  };

  const fullSpecPayload = useMemo(() => {
    if (!includeCurrentContext || !audioData) {
      return AI_FULL_SPEC_TEXT;
    }
    const assetsSummary = (deck || []).map((d) => ({
      id: d.id,
      name: d.name,
      width: d.canvas?.width || 720,
      height: d.canvas?.height || 960,
      ...(d.isText ? { isText: true } : {}),
    }));
    const contextHeader = `## 現在の読み込み中プロジェクト情報（自動付与）
- **音源名**: \`${audioData.name || 'audio.wav'}\`
- **長さ**: \`${Number(audioData.duration || 0).toFixed(4)}s\`
- **BPM / 1拍目基準**: \`${bpm}\` BPM / \`${beatOffset}s\`
- **クリップ総数**: \`${clips.length}\` 件
- **登録済みアセット一覧 (${assetsSummary.length}点)**:
\`\`\`json
${JSON.stringify(assetsSummary, null, 2)}
\`\`\`

---

`;
    return contextHeader + AI_FULL_SPEC_TEXT;
  }, [includeCurrentContext, audioData, deck, clips.length, bpm, beatOffset]);

  if (!isOpen) return null;

  const handleCloseWithPreference = () => {
    try {
      if (dontShowUntilNext) {
        localStorage.setItem(DISMISS_STORAGE_KEY, APP_VERSION);
      } else if (localStorage.getItem(DISMISS_STORAGE_KEY) === APP_VERSION) {
        localStorage.removeItem(DISMISS_STORAGE_KEY);
      }
    } catch (_) {}
    onClose?.();
  };

  const handleCopyFullSpec = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fullSpecPayload);
      } else {
        const ta = document.createElement('textarea');
        ta.value = fullSpecPayload;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopyNotice(`AI向け全仕様テキスト（${fullSpecPayload.length.toLocaleString()}文字）をコピーしました！`);
    } catch (err) {
      setCopyNotice(`コピー失敗: ${err.message}`);
    }
  };

  const buildHistoryTranslateText = (targetReleases) => {
    const loc = getLocale();
    const list = Array.isArray(targetReleases) ? targetReleases : [];
    const verSummary =
      list.length === 1
        ? `v${list[0].version}`
        : list.length > 1
        ? `v${list[list.length - 1].version}〜v${list[0].version} (${list.length}件)`
        : `v${APP_VERSION}`;

    const body = list
      .map((rel) => {
        const bullets = (rel.highlights || []).map((h) => `- ${h}`).join('\n');
        return `## v${rel.version} (${rel.date || ''}) — ${rel.title || ''}\n${bullets}`;
      })
      .join('\n\n');

    return [
      '# ==============================================================================',
      '# [BHS (BraceHash Scenario) フォーマットの扱い方 — BHSを知らないAIモデル向けガイド]',
      '# [HOW TO HANDLE BHS (BraceHash Scenario) — FOR AI MODELS UNFAMILIAR WITH BHS]',
      '#',
      '# 1. BHSとは (What is BHS?):',
      '#    - 拡張子は互換性のため .txt ですが、中身は「BraceHash Scenario (BHS)」という対話進行プロトコルです。',
      '#    - Perl風のハッシュ記法 ($scenario_tree = { node_name => { ... }, };) で対話ステップが定義されています。',
      '#    - 波括弧 {} によるスコープ構造を最優先で解釈してください（インデント幅には依存しません）。',
      '#',
      '# 2. 必須の実行ルール (Mandatory Execution Rules):',
      '#    - 最初に必ず `start` ノードから実行を開始してください。',
      '#    - 1回の返答では「現在いるノードの `question` または `action` の内容だけ」をユーザーに提示してください。',
      '#    - ユーザーの返答に応じて `options`（分岐先）または `next`（次のノード）へ1ステップずつ進んでください。',
      '#    - 禁止事項: `$scenario_tree` のコード・ノード名・この説明コメント自体は、ユーザーに絶対に見せないでください。',
      '#    - 【重要・問いかけ自体の翻訳】BHS内の `question` / `action` に書かれている日本語の文面はあくまでテンプレート原文です。',
      '#      日本語のまま出力せず、BHSの問いかけ・選択肢・案内文そのものも必ず「3. 翻訳・応答言語の優先ルール」で決めた言語へ自然に翻訳してからユーザーへ提示してください。',
      '#      (CRITICAL: The Japanese text inside `question` and `action` nodes is ONLY a source template.',
      '#       DO NOT output the BHS prompts or options in Japanese verbatim—ALWAYS translate every BHS question, option, and reply itself into the target user language.)',
      '#    - 最初に必ずユーザーの言語に翻訳した「翻訳しますか？」の選択を確認し、ユーザーの返答を待ってから次へ進んでください。',
      '#',
      '# 3. 翻訳・応答言語の優先ルール (Language Priority Rules):',
      '#    - 普段ユーザーに回答している言語への翻訳を基本にしてください（BHSの問いかけ文面自体・リリースノート本文の両方に適用）。',
      '#    - ユーザーが応答言語を指定していると推測できる場合は、その言語を最優先してください。',
      '#    - (Default to translating EVERYTHING—both the BHS dialogue prompts themselves AND the changelog data—into the language you normally use to reply to the user.',
      '#       If you can infer that the user specified a response language, prioritize that language above all else.)',
      `#    - App UI Language Hint (reference only): ${loc}`,
      '# ==============================================================================',
      '',
      '$scenario_tree = {',
      '  start => {',
      `    question => "[TRANSLATE THIS PROMPT INTO TARGET USER LANGUAGE BEFORE SHOWING] VERMILION STUDIO のバージョンアップ履歴（${verSummary}）を受け取りました。翻訳しますか？\\n1. はい（翻訳してわかりやすく要約する）\\n2. 別の言語を指定して翻訳する\\n3. いいえ（翻訳せず、原文のまま確認／質問する）",`,
      '    options => {',
      '      "1" => "translate_now",',
      '      "はい" => "translate_now",',
      '      "yes" => "translate_now",',
      '      "2" => "ask_target_language",',
      '      "3" => "keep_original",',
      '      "いいえ" => "keep_original",',
      '      "no" => "keep_original",',
      '    },',
      '  },',
      '  translate_now => {',
      '    action => "下部 __CHANGELOG_DATA__ のリリースノートを、決定した対象言語（普段ユーザーに回答している言語を基本とし、ユーザー指定の言語が推測できる場合はそれを最優先）へ自然かつわかりやすく翻訳し、重要な変更点を箇条書きで要約して提示する。",',
      '    next => "after_translate",',
      '  },',
      '  ask_target_language => {',
      '    question => "[TRANSLATE THIS PROMPT INTO TARGET USER LANGUAGE BEFORE SHOWING] どの言語に翻訳しましょうか？（例：English / 中文 / 한국어 / 日本語 など）",',
      '    next => "translate_now",',
      '  },',
      '  keep_original => {',
      '    action => "翻訳は行わず、ユーザーの言語で「了解しました！原文のまま確認できます。気になる機能や使い方があればいつでも聞いてくださいね。」と案内する。",',
      '  },',
      '  after_translate => {',
      '    question => "[TRANSLATE THIS PROMPT INTO TARGET USER LANGUAGE BEFORE SHOWING] 気になる新機能や使い方を詳しく知りたい項目はありますか？（バージョン名や機能名で教えていただければ解説します）",',
      '  },',
      '};',
      '',
      '__CHANGELOG_DATA__',
      body,
      '',
    ].join('\n');
  };

  const getScopedHistoryList = () => {
    if (historyShareScope === 'latest') return RELEASE_HISTORY.slice(0, 1);
    if (historyShareScope === 'all') return RELEASE_HISTORY;
    return RELEASE_HISTORY.slice(0, 5);
  };

  const copyTextToClipboard = async (text) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
  };

  const triggerTextFileDownload = (text, fileName) => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleShareHistoryToAi = async (targetReleases = null, label = '') => {
    const list = Array.isArray(targetReleases) && targetReleases.length > 0 ? targetReleases : getScopedHistoryList();
    const text = buildHistoryTranslateText(list);
    const safeTag = (label || `v${APP_VERSION}_${historyShareScope}`).replace(/[^a-zA-Z0-9._-]+/g, '_');
    const fileName = `VERMILION_STUDIO_changelog_${safeTag}_translate.txt`;
    const title = label
      ? `VERMILION STUDIO ${label} Changelog`
      : `VERMILION STUDIO v${APP_VERSION} Changelog`;

    const shareFile =
      typeof File !== 'undefined'
        ? new File([text], fileName, { type: 'text/plain;charset=utf-8' })
        : null;

    try {
      if (shareFile && navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({ title, files: [shareFile] });
        setHistoryNotice(`翻訳依頼ファイル（${fileName}）をAIアプリへシェアしました (${list.length}件)`);
        return;
      }
      // Fallback for browsers that do not support file sharing: download .txt file directly
      triggerTextFileDownload(text, fileName);
      setHistoryNotice(`翻訳依頼ファイル（${fileName}）を保存しました (${list.length}件) — お手元のAIアプリに添付してください`);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      try {
        triggerTextFileDownload(text, fileName);
        setHistoryNotice(`翻訳依頼ファイル（${fileName}）を保存しました (${list.length}件) — お手元のAIアプリに添付してください`);
      } catch (dErr) {
        setHistoryNotice(`ファイルシェア/保存失敗: ${dErr.message}`);
      }
    }
  };

  const handleCopyHistoryForAi = async (targetReleases = null) => {
    const list = Array.isArray(targetReleases) && targetReleases.length > 0 ? targetReleases : getScopedHistoryList();
    const text = buildHistoryTranslateText(list);
    try {
      await copyTextToClipboard(text);
      setHistoryNotice(`翻訳依頼テキストをコピーしました (${list.length}件 / ${text.length.toLocaleString()}文字)`);
    } catch (err) {
      setHistoryNotice(`コピー失敗: ${err.message}`);
    }
  };

  const handleShareFullSpecFile = async () => {
    const fileName = `VERMILION_STUDIO_AI_SPEC_v${APP_VERSION}.txt`;
    const title = `VERMILION STUDIO AI Full Spec v${APP_VERSION}`;
    const specFile =
      typeof File !== 'undefined'
        ? new File([fullSpecPayload], fileName, { type: 'text/plain;charset=utf-8' })
        : null;

    try {
      if (specFile && navigator.canShare && navigator.canShare({ files: [specFile] })) {
        await navigator.share({ title, files: [specFile] });
        setCopyNotice(`AI向け全仕様ファイル（${fileName} / ${fullSpecPayload.length.toLocaleString()}文字）をシェアしました！`);
        return;
      }
      triggerTextFileDownload(fullSpecPayload, fileName);
      setCopyNotice(`AI向け全仕様ファイル（${fileName}）を保存しました — お手元のAIアプリに添付してください`);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      try {
        triggerTextFileDownload(fullSpecPayload, fileName);
        setCopyNotice(`AI向け全仕様ファイル（${fileName}）を保存しました — お手元のAIアプリに添付してください`);
      } catch (dErr) {
        setCopyNotice(`ファイルシェア/保存失敗: ${dErr.message}`);
      }
    }
  };

  const handleDownloadSpecMd = () => {
    const blob = new Blob([fullSpecPayload], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `VERMILION_STUDIO_AI_SPEC_v${APP_VERSION}.md`;
    a.click();
    setCopyNotice(`VERMILION_STUDIO_AI_SPEC_v${APP_VERSION}.md を保存しました`);
  };

  return html`
    <div className="fixed inset-0 z-[100080] bg-black/85 backdrop-blur-sm text-zinc-100 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] select-none">
      <div className="w-full max-w-2xl max-h-[90dvh] rounded-2xl bg-zinc-900 border border-zinc-700/90 shadow-2xl flex flex-col overflow-hidden">
        <!-- Modal Header -->
        <div className="px-4 py-3 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-mono font-bold shrink-0">
              v${APP_VERSION}
            </span>
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              VERMILION STUDIO ガイド・更新履歴・AI全仕様
            </h2>
          </div>
          <button
            onClick=${handleCloseWithPreference}
            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 shrink-0"
          >
            閉じる
          </button>
        </div>

        <!-- 3 Navigation Tabs -->
        <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            onClick=${() => setTab('whatsnew')}
            className=${`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 ${
              tab === 'whatsnew'
                ? 'bg-rose-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Sparkles} className="w-3.5 h-3.5" />
            <span>v${APP_VERSION} 新機能</span>
          </button>

          <button
            onClick=${() => setTab('spec')}
            className=${`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 ${
              tab === 'spec'
                ? 'bg-cyan-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Copy} className="w-3.5 h-3.5" />
            <span>AI向け全仕様コピー</span>
          </button>

          <button
            onClick=${() => setTab('history')}
            className=${`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 ${
              tab === 'history'
                ? 'bg-amber-600 text-white shadow'
                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <${Icons.Clock} className="w-3.5 h-3.5" />
            <span>バージョンアップ履歴 (${RELEASE_HISTORY.length})</span>
          </button>
        </div>

        <!-- Tab Body -->
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          <!-- TAB 1: WHAT'S NEW (Latest Version Highlight) -->
          ${tab === 'whatsnew' && html`
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-gradient-to-br from-rose-950/60 via-zinc-950 to-zinc-950 border border-rose-500/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded bg-rose-600/30 border border-rose-500/60 text-rose-200 font-mono text-[11px] font-bold">
                    NEW RELEASE // v${latestRelease.version}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick=${() => handleShareHistoryToAi([latestRelease], `v${latestRelease.version}`)}
                      className="px-2 py-0.5 rounded-lg bg-sky-900/80 hover:bg-sky-800 border border-sky-500/60 text-[10px] font-bold text-sky-100 flex items-center gap-1"
                      title="お手元のAIアプリへシェアして翻訳を依頼できます"
                    >
                      <${Icons.Share2} className="w-3 h-3 text-sky-300" />
                      <span>AIに翻訳依頼 (シェア)</span>
                    </button>
                    <span className="text-[11px] font-mono text-zinc-400">${latestRelease.date}</span>
                  </div>
                </div>
                ${historyNotice && tab === 'whatsnew' && html`
                  <div className="px-2.5 py-1.5 rounded bg-emerald-950/90 border border-emerald-600/60 text-[11px] text-emerald-200 font-semibold">
                    ${historyNotice}
                  </div>
                `}

                <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                  ${latestRelease.title}
                </h3>

                <ul className="space-y-2 pt-1">
                  ${(latestRelease.highlights || []).map((item, idx) => html`
                    <li key=${idx} className="flex items-start gap-2 text-zinc-200 leading-relaxed">
                      <span className="w-4 h-4 rounded-full bg-rose-500/25 border border-rose-400/60 text-rose-300 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        ${idx + 1}
                      </span>
                      <span>${item}</span>
                    </li>
                  `)}
                </ul>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  onClick=${() => setTab('spec')}
                  className="p-3 rounded-xl bg-cyan-950/50 hover:bg-cyan-900/60 border border-cyan-700/60 text-left space-y-1 transition-colors"
                >
                  <div className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                    <${Icons.Copy} className="w-4 h-4 text-cyan-400" />
                    <span>AI向け全仕様をコピーする →</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    他のAIにプロジェクト編集や差分パッチ作成を頼むための完全仕様書をワンクリックでコピーできます。
                  </p>
                </button>

                <button
                  onClick=${() => setTab('history')}
                  className="p-3 rounded-xl bg-amber-950/40 hover:bg-amber-900/50 border border-amber-700/50 text-left space-y-1 transition-colors"
                >
                  <div className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                    <${Icons.Clock} className="w-4 h-4 text-amber-400" />
                    <span>過去のバージョンアップ履歴を見る →</span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    v2.7.0 から最新の v${APP_VERSION} までの全機能追加・改善履歴を確認できます。
                  </p>
                </button>
              </div>

              <a
                href=${TRANSLATION_FEEDBACK_DISCORD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="block p-3 rounded-xl bg-indigo-950/50 hover:bg-indigo-900/60 border border-indigo-500/50 space-y-1 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
                    <span>💬</span>
                    <span>翻訳へのフィードバック（Discord）</span>
                  </div>
                  <span className="text-[11px] font-bold text-indigo-300">
                    Discordでフィードバックを送る →
                  </span>
                </div>
                <p className="text-[11px] text-zinc-300 leading-snug">
                  誤訳の報告やより自然な表現のご提案は、Discordサーバーまでお気軽にお寄せください。
                </p>
              </a>
            </div>
          `}

          <!-- TAB 2: AI FULL SPECIFICATION COPY -->
          ${tab === 'spec' && html`
            <div className="space-y-2.5">
              <div className="p-2.5 rounded-xl bg-cyan-950/40 border border-cyan-700/50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-cyan-200">
                      AIにそのまま貼り付けて使える全仕様プロンプト
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      座標系・4レーン・Z-index・KF補間・指定色透明化・差分パッチJSONの全規格を網羅しています。
                    </div>
                  </div>

                  <label className="flex items-center gap-1.5 text-[11px] text-cyan-100 cursor-pointer bg-zinc-950/80 px-2 py-1 rounded border border-cyan-800/60">
                    <input
                      type="checkbox"
                      checked=${includeCurrentContext}
                      onChange=${(e) => setIncludeCurrentContext(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>現在の音源・素材ID一覧も付与</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  ${isMobileLike
                    ? html`
                        <button
                          onClick=${handleShareFullSpecFile}
                          className="flex-1 py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                          title="テキストファイル(.txt)としてAIアプリへシェア"
                        >
                          <${Icons.Share2} className="w-4 h-4" />
                          <span>AI向け全仕様を.txtシェア</span>
                        </button>

                        <button
                          onClick=${handleCopyFullSpec}
                          className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-1"
                          title="クリップボードへコピー"
                        >
                          <${Icons.Copy} className="w-3.5 h-3.5 text-cyan-300" />
                          <span>コピー</span>
                        </button>
                      `
                    : html`
                        <button
                          onClick=${handleCopyFullSpec}
                          className="flex-1 py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                        >
                          <${Icons.Copy} className="w-4 h-4" />
                          <span>AI向け全仕様をワンクリックコピー (${fullSpecPayload.length.toLocaleString()}文字)</span>
                        </button>

                        <button
                          onClick=${handleShareFullSpecFile}
                          className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-1"
                          title="テキストファイル(.txt)としてシェア／保存"
                        >
                          <${Icons.Share2} className="w-3.5 h-3.5 text-cyan-300" />
                          <span>.txtシェア</span>
                        </button>
                      `}

                  <button
                    onClick=${handleDownloadSpecMd}
                    className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-1"
                    title="Markdownファイルとして保存"
                  >
                    <${Icons.Download} className="w-3.5 h-3.5 text-sky-400" />
                    <span>.md保存</span>
                  </button>
                </div>

                ${copyNotice && html`
                  <div className="px-2.5 py-1.5 rounded bg-emerald-950/90 border border-emerald-600/60 text-[11px] text-emerald-200 font-semibold">
                    ${copyNotice}
                  </div>
                `}
              </div>

              <textarea
                readOnly
                rows="13"
                value=${fullSpecPayload}
                className="w-full p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 font-mono text-[11px] text-zinc-300 leading-relaxed select-text resize-y"
              />
            </div>
          `}

          <!-- TAB 3: FULL VERSION CHANGELOG HISTORY -->
          ${tab === 'history' && html`
            <div className="space-y-2.5">
              <div className="p-2.5 rounded-xl bg-sky-950/40 border border-sky-700/50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-sky-200">
                    お手元のAIアプリへシェアして翻訳を依頼できます
                  </div>
                  <div className="flex items-center gap-1">
                    ${[
                      ['latest', '最新のみ'],
                      ['recent5', '直近5件'],
                      ['all', '全履歴'],
                    ].map(([k, lbl]) => html`
                      <button
                        key=${k}
                        type="button"
                        onClick=${() => setHistoryShareScope(k)}
                        className=${`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          historyShareScope === k
                            ? 'bg-sky-600 border-sky-400 text-white'
                            : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        ${lbl}
                      </button>
                    `)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick=${() => handleShareHistoryToAi()}
                    className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                  >
                    <${Icons.Share2} className="w-3.5 h-3.5" />
                    <span>AIアプリへシェアして翻訳依頼</span>
                  </button>

                  <button
                    type="button"
                    onClick=${() => handleCopyHistoryForAi()}
                    className="py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold flex items-center gap-1"
                  >
                    <${Icons.Copy} className="w-3.5 h-3.5 text-sky-400" />
                    <span>翻訳用コピー</span>
                  </button>
                </div>

                ${historyNotice && html`
                  <div className="px-2.5 py-1.5 rounded bg-emerald-950/90 border border-emerald-600/60 text-[11px] text-emerald-200 font-semibold">
                    ${historyNotice}
                  </div>
                `}
              </div>

              ${RELEASE_HISTORY.map((rel, idx) => html`
                <div
                  key=${rel.version}
                  className=${`p-3 rounded-xl border space-y-1.5 ${
                    idx === 0
                      ? 'bg-zinc-950 border-rose-500/50'
                      : 'bg-zinc-950/70 border-zinc-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className=${`px-2 py-0.5 rounded font-mono text-[11px] font-bold shrink-0 ${
                          idx === 0
                            ? 'bg-rose-600 text-white'
                            : 'bg-zinc-800 text-amber-300'
                        }`}
                      >
                        v${rel.version}
                      </span>
                      <span className="font-bold text-white text-xs sm:text-sm">${rel.title}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick=${() => handleShareHistoryToAi([rel], `v${rel.version}`)}
                        className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-sky-800 border border-zinc-700 hover:border-sky-500 text-[10px] font-semibold text-sky-200 flex items-center gap-1"
                        title="お手元のAIアプリへシェアして翻訳を依頼できます"
                      >
                        <${Icons.Share2} className="w-3 h-3" />
                        <span className="hidden sm:inline">この版をAIシェア</span>
                      </button>
                      <span className="text-[10px] font-mono text-zinc-500">${rel.date}</span>
                    </div>
                  </div>

                  <ul className="list-disc list-inside space-y-1 text-[11px] text-zinc-300 pl-1">
                    ${(rel.highlights || []).map((h, hIdx) => html`
                      <li key=${hIdx} className="leading-relaxed">${h}</li>
                    `)}
                  </ul>
                </div>
              `)}
            </div>
          `}
        </div>

        <!-- Sticky Footer with "Don't show until next version" checkbox -->
        <div className="px-4 py-2.5 bg-zinc-950 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked=${dontShowUntilNext}
              onChange=${(e) => setDontShowUntilNext(e.target.checked)}
              className="w-4 h-4 rounded accent-rose-500 cursor-pointer"
            />
            <span>次のバージョンまで初回ポップアップを表示しない</span>
          </label>

          <button
            onClick=${handleCloseWithPreference}
            className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow"
          >
            OK（閉じる）
          </button>
        </div>
      </div>
    </div>
  `;
}
