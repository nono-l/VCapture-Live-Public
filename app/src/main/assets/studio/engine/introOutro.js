import { STAGE_WIDTH, STAGE_HEIGHT } from './renderer.js?ver=8.4.2';
import { drawQrCodeToCanvas } from './qrcode.js?ver=8.4.2';

export const MAX_SCROLL_TEXT_CHARS = 20000;

export const INTRO_OUTRO_THEMES = [
  {
    id: 'cinema',
    label: 'ダークシネマ',
    bg1: '#09090b',
    bg2: '#18181b',
    accent: '#f43f5e',
    titleColor: '#ffffff',
    subColor: '#d4d4d8',
    bodyColor: '#f4f4f5',
    cardBg: 'rgba(24, 24, 27, 0.85)',
    border: 'rgba(244, 63, 94, 0.45)',
  },
  {
    id: 'cyber',
    label: 'ネオンサイバー',
    bg1: '#050b18',
    bg2: '#0f172a',
    accent: '#38bdf8',
    titleColor: '#f0f9ff',
    subColor: '#7dd3fc',
    bodyColor: '#e0f2fe',
    cardBg: 'rgba(15, 23, 42, 0.85)',
    border: 'rgba(56, 189, 248, 0.55)',
  },
  {
    id: 'gold',
    label: 'ウォームゴールド',
    bg1: '#140f08',
    bg2: '#23180c',
    accent: '#f59e0b',
    titleColor: '#fef3c7',
    subColor: '#fcd34d',
    bodyColor: '#fffbeb',
    cardBg: 'rgba(35, 24, 12, 0.85)',
    border: 'rgba(245, 158, 11, 0.5)',
  },
  {
    id: 'minimal',
    label: 'モノクロミニマル',
    bg1: '#fafafa',
    bg2: '#e4e4e7',
    accent: '#18181b',
    titleColor: '#09090b',
    subColor: '#52525b',
    bodyColor: '#18181b',
    cardBg: 'rgba(255, 255, 255, 0.9)',
    border: 'rgba(24, 24, 27, 0.25)',
  },
];

export const DEFAULT_INTRO_OUTRO_CONFIG = {
  theme: 'cinema',
  intro: {
    enabled: false,
    duration: 4,
    heading: 'COVERED BY',
    singerName: '',
    subCredit: '',
    scrollText: '',
    fontSize: 28,
    link1Label: '',
    link1Url: '',
    link2Label: '',
    link2Url: '',
  },
  outro: {
    enabled: false,
    duration: 8,
    heading: 'THANK YOU FOR WATCHING',
    singerName: '',
    subCredit: '',
    scrollText: '',
    fontSize: 26,
    link1Label: 'SNS / プロフィール',
    link1Url: '',
    link2Label: '',
    link2Url: '',
  },
};

export function getIntroOutroTheme(themeId) {
  return INTRO_OUTRO_THEMES.find((t) => t.id === themeId) || INTRO_OUTRO_THEMES[0];
}

// Cache wrapped lines for up to 20,000-character scrolling text so 60fps export stays ultra-fast
const wrapCache = new Map();

export function wrapScrollTextLines(ctx, rawText, maxWidth, fontSize) {
  const str = String(rawText || '').slice(0, MAX_SCROLL_TEXT_CHARS);
  if (!str.trim()) return [];
  const key = `${fontSize}|${Math.round(maxWidth)}|${str.length}|${str.slice(0, 48)}|${str.slice(-48)}`;
  if (wrapCache.has(key)) return wrapCache.get(key);

  ctx.save();
  ctx.font = `600 ${fontSize}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`;
  const lines = [];
  const paragraphs = str.split(/\r?\n/);

  // Fast character-width estimation + exact wrap for Japanese/Latin mixed up to 20,000 chars
  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    let cur = '';
    let curW = 0;
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      // Fast width approximation for long CJK strings (avoids 20,000 measureText calls per frame)
      const code = ch.charCodeAt(0);
      const cw = code < 128 ? fontSize * 0.56 : fontSize * 1.02;
      if (curW + cw > maxWidth && cur.length > 0) {
        lines.push(cur);
        cur = ch;
        curW = cw;
      } else {
        cur += ch;
        curW += cw;
      }
    }
    if (cur.length > 0) lines.push(cur);
  }
  ctx.restore();

  if (wrapCache.size > 16) wrapCache.clear();
  wrapCache.set(key, lines);
  return lines;
}

/**
 * Estimates a comfortable scroll duration (in seconds) for a given text length & font size.
 */
export function estimateScrollDuration(text, fontSize = 26) {
  const len = String(text || '').trim().length;
  if (len === 0) return 5;
  const charsPerLine = Math.max(10, Math.floor(600 / Math.max(18, fontSize)));
  const newlineCount = (String(text || '').match(/\n/g) || []).length;
  const estLines = Math.ceil(len / charsPerLine) + newlineCount;
  // ~1.35 lines/sec comfortable reading speed, capped between 5s and 180s
  return Math.max(5, Math.min(180, Math.round(3 + estLines * 0.72)));
}

/**
 * Renders a polished 9:16 Intro or Outro card frame with:
 * - Singer / Creator Title & Credits
 * - Up to 20,000-character virtual-scrolled text (only draws visible lines for 60fps speed!)
 * - Up to 2 scannable QR codes with labels
 */
export function renderCardSlideFrame({
  ctx,
  width = STAGE_WIDTH,
  height = STAGE_HEIGHT,
  cardConfig,
  themeId = 'cinema',
  progress = 0, // 0..1 across this card's duration
  kind = 'intro', // 'intro' | 'outro'
}) {
  if (!ctx || !cardConfig) return;
  const theme = getIntroOutroTheme(themeId);
  const scaleX = width / STAGE_WIDTH;
  const scaleY = height / STAGE_HEIGHT;
  const p = Math.max(0, Math.min(1, Number(progress) || 0));

  ctx.save();
  if (Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001) {
    ctx.scale(scaleX, scaleY);
  }

  const W = STAGE_WIDTH;
  const H = STAGE_HEIGHT;

  // 1. Background gradient
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, theme.bg1);
  grad.addColorStop(1, theme.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative glow orb
  const orb = ctx.createRadialGradient(W * 0.5, H * 0.22, 20, W * 0.5, H * 0.22, 420);
  orb.addColorStop(0, theme.border);
  orb.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Gentle fade-in (first 8%) & fade-out (last 8%)
  let masterAlpha = 1;
  if (p < 0.08) masterAlpha = p / 0.08;
  else if (p > 0.92) masterAlpha = (1 - p) / 0.08;
  ctx.globalAlpha = Math.max(0, Math.min(1, masterAlpha));

  const hasScrollText = String(cardConfig.scrollText || '').trim().length > 0;
  const qrItems = [];
  if (String(cardConfig.link1Url || '').trim()) {
    qrItems.push({
      url: String(cardConfig.link1Url).trim(),
      label: String(cardConfig.link1Label || '').trim() || String(cardConfig.link1Url).trim().replace(/^https?:\/\//i, '').slice(0, 26),
    });
  }
  if (String(cardConfig.link2Url || '').trim()) {
    qrItems.push({
      url: String(cardConfig.link2Url).trim(),
      label: String(cardConfig.link2Label || '').trim() || String(cardConfig.link2Url).trim().replace(/^https?:\/\//i, '').slice(0, 26),
    });
  }

  // Layout zones
  const headerTop = hasScrollText ? 86 : qrItems.length > 0 ? 220 : 420;
  const qrFooterH = qrItems.length > 0 ? 290 : 80;

  // 2. Top Singer / Title Block
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  let cursorY = headerTop;
  const heading = String(cardConfig.heading || '').trim();
  if (heading) {
    ctx.fillStyle = theme.accent;
    ctx.font = 'bold 24px ui-monospace, SFMono-Regular, Menlo, sans-serif';
    ctx.fillText(heading, W / 2, cursorY, W - 80);
    cursorY += 38;
  }

  const singerName = String(cardConfig.singerName || '').trim();
  if (singerName) {
    ctx.fillStyle = theme.titleColor;
    ctx.font = '800 54px "Hiragino Sans", "Noto Sans JP", sans-serif';
    ctx.fillText(singerName, W / 2, cursorY, W - 72);
    cursorY += 72;
  }

  const subCredit = String(cardConfig.subCredit || '').trim();
  if (subCredit) {
    ctx.fillStyle = theme.subColor;
    ctx.font = '500 24px "Hiragino Sans", "Noto Sans JP", sans-serif';
    ctx.fillText(subCredit, W / 2, cursorY, W - 84);
    cursorY += 38;
  }

  // Accent divider line
  if (heading || singerName || subCredit) {
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W * 0.34, cursorY + 8);
    ctx.lineTo(W * 0.66, cursorY + 8);
    ctx.stroke();
    cursorY += 28;
  }

  // 3. Virtual-Scrolled Text Box (Supports up to 20,000 characters smoothly!)
  if (hasScrollText) {
    const fontSize = Math.max(18, Math.min(44, Number(cardConfig.fontSize) || 26));
    const lineHeight = Math.round(fontSize * 1.58);
    const boxTop = Math.max(cursorY + 8, 120);
    const boxBottom = H - qrFooterH - 24;
    const boxH = Math.max(180, boxBottom - boxTop);
    const padX = 54;
    const textMaxW = W - padX * 2;

    const lines = wrapScrollTextLines(ctx, cardConfig.scrollText, textMaxW, fontSize);
    const totalTextH = lines.length * lineHeight;

    // Scroll from just below the viewport to just above the viewport
    const startY = boxTop + boxH + 10;
    const endY = boxTop - totalTextH - 10;
    // Slight hold at very start/end (4%..96%)
    const sp = Math.max(0, Math.min(1, (p - 0.04) / 0.92));
    const baseDrawY = startY + (endY - startY) * sp;

    ctx.save();
    ctx.beginPath();
    ctx.rect(24, boxTop, W - 48, boxH);
    ctx.clip();

    ctx.font = `600 ${fontSize}px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif`;
    ctx.fillStyle = theme.bodyColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // Virtual window: ONLY iterate & draw lines currently inside [boxTop - lineHeight .. boxBottom + lineHeight]
    const firstVisible = Math.max(0, Math.floor((boxTop - baseDrawY) / lineHeight) - 1);
    const lastVisible = Math.min(lines.length - 1, Math.ceil((boxBottom - baseDrawY) / lineHeight) + 1);

    for (let i = firstVisible; i <= lastVisible; i++) {
      const ly = baseDrawY + i * lineHeight;
      if (!lines[i]) continue;
      // Soft edge alpha fade near top & bottom of scroll viewport
      let lineAlpha = 1;
      const distTop = ly - boxTop;
      const distBot = boxBottom - (ly + lineHeight);
      if (distTop < 44) lineAlpha = Math.max(0, distTop / 44);
      else if (distBot < 44) lineAlpha = Math.max(0, distBot / 44);
      ctx.globalAlpha = masterAlpha * lineAlpha;
      ctx.fillText(lines[i], padX, ly);
    }

    ctx.restore();
    ctx.globalAlpha = masterAlpha;
  }

  // 4. QR Code Footer (1 or 2 scannable links)
  if (qrItems.length > 0) {
    const qrSize = qrItems.length === 1 ? 190 : 168;
    const qrTop = H - qrFooterH + 20;

    if (qrItems.length === 1) {
      const item = qrItems[0];
      const qx = (W - qrSize) / 2;
      drawQrCodeToCanvas(ctx, item.url, qx, qrTop, qrSize, {
        fgColor: '#09090b',
        bgColor: '#ffffff',
        quietZone: 2,
        borderRadius: 12,
      });
      ctx.fillStyle = theme.titleColor;
      ctx.font = 'bold 22px "Hiragino Sans", "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(item.label, W / 2, qrTop + qrSize + 14, W - 80);
      ctx.fillStyle = theme.subColor;
      ctx.font = '500 16px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(item.url.replace(/^https?:\/\//i, ''), W / 2, qrTop + qrSize + 44, W - 80);
    } else {
      const gap = 46;
      const totalW = qrSize * 2 + gap;
      const leftX = (W - totalW) / 2;
      qrItems.forEach((item, idx) => {
        const qx = leftX + idx * (qrSize + gap);
        drawQrCodeToCanvas(ctx, item.url, qx, qrTop, qrSize, {
          fgColor: '#09090b',
          bgColor: '#ffffff',
          quietZone: 2,
          borderRadius: 12,
        });
        const cx = qx + qrSize / 2;
        ctx.fillStyle = theme.titleColor;
        ctx.font = 'bold 20px "Hiragino Sans", "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(item.label, cx, qrTop + qrSize + 12, qrSize + 32);
        ctx.fillStyle = theme.subColor;
        ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(item.url.replace(/^https?:\/\//i, ''), cx, qrTop + qrSize + 38, qrSize + 32);
      });
    }
  }

  ctx.restore();
}
