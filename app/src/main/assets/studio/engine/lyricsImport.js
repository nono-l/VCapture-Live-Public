/**
 * v6.18.1: 歌詞・字幕ファイルの読み込み（LRC / SRT / WebVTT / テキスト）
 * 1行ごとに { start, end, text }（秒）を返す。クリップ化は app.js 側で行う。
 */

function toSec(h, m, s, frac) {
  const f = frac ? Number(`0.${String(frac).replace(/[^0-9]/g, '')}`) : 0;
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0) + f;
}

// LRC: [mm:ss.xx]歌詞（1行に複数タグ可・[offset:+100] 対応）
export function parseLrc(text) {
  const rows = [];
  let offsetSec = 0;
  String(text || '')
    .split(/\r?\n/)
    .forEach((line) => {
      const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(line);
      if (off) {
        offsetSec = Number(off[1]) / 1000;
        return;
      }
      const tags = [];
      const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      let m;
      let lastIdx = 0;
      while ((m = re.exec(line))) {
        tags.push(toSec(0, m[1], m[2], m[3]));
        lastIdx = re.lastIndex;
      }
      if (!tags.length) return;
      // 行内の単語タイム <mm:ss.xx> は取り除く
      const body = line.slice(lastIdx).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
      tags.forEach((t) => rows.push({ start: Math.max(0, t - offsetSec), text: body }));
    });
  rows.sort((a, b) => a.start - b.start);
  const out = [];
  rows.forEach((r, i) => {
    if (!r.text) return; // 空行は「前の行の終わり」の目印
    const next = rows[i + 1];
    // 次の行まで（間奏などで長く空く場合は最大8秒で切る）
    out.push({ start: r.start, end: next ? Math.min(next.start, r.start + 8) : r.start + 4, text: r.text });
  });
  return out;
}

// SRT / WebVTT: 00:00:01,000 --> 00:00:03,500
export function parseSrtVtt(text) {
  const out = [];
  const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}/);
  const timeRe = /(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
  blocks.forEach((block) => {
    const lines = block.split('\n');
    const idx = lines.findIndex((l) => timeRe.test(l));
    if (idx < 0) return;
    const m = timeRe.exec(lines[idx]);
    const start = toSec(m[1], m[2], m[3], m[4]);
    const end = toSec(m[5], m[6], m[7], m[8]);
    const body = lines
      .slice(idx + 1)
      .map((l) => l.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean)
      .join('\n');
    if (body && end > start) out.push({ start, end, text: body });
  });
  return out.sort((a, b) => a.start - b.start);
}

// タイムなしテキスト: 1行ずつ、startAt から barsPerLine 小節ごとに並べる
export function parsePlainLines(text, { startAt = 0, secondsPerLine = 3.2 } = {}) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((t, i) => ({ start: startAt + i * secondsPerLine, end: startAt + (i + 1) * secondsPerLine, text: t }));
}

/**
 * ファイル名と中身から形式を判定して解析する。
 * 戻り値: { format: 'lrc' | 'srt' | 'vtt' | 'text', rows: [{ start, end, text }] }
 */
export function parseLyricsText(text, fileName = '', opts = {}) {
  const name = String(fileName).toLowerCase();
  const body = String(text || '').replace(/^﻿/, '');
  if (name.endsWith('.lrc') || /^\s*\[\d{1,3}:\d{1,2}/m.test(body)) return { format: 'lrc', rows: parseLrc(body) };
  if (name.endsWith('.vtt') || /^WEBVTT/.test(body)) return { format: 'vtt', rows: parseSrtVtt(body) };
  if (name.endsWith('.srt') || /-->/.test(body)) return { format: 'srt', rows: parseSrtVtt(body) };
  return { format: 'text', rows: parsePlainLines(body, opts) };
}
