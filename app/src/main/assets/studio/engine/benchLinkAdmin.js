/**
 * v8.3.0: 管理画面「スマホのベンチマーク」の操作（コピー・QR・送る・ZIP選択・削除の確認）。
 */
import { drawCrispQr } from './benchLinkResult.js?ver=8.4.2';

const wrap = document.querySelector('.vst-bench');

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

for (const card of wrap.querySelectorAll('.link')) {
  const url = card.dataset.url;
  const share = card.querySelector('[data-act=share]');
  if (navigator.share) share.hidden = false;
  share.addEventListener('click', () => navigator.share({ url }).catch(() => {}));
  const copyBtn = card.querySelector('[data-act=copy]');
  copyBtn.addEventListener('click', async () => {
    copyBtn.textContent = (await copy(url)) ? 'コピーしました' : 'コピーできませんでした';
    setTimeout(() => (copyBtn.textContent = 'リンクをコピー'), 2000);
  });
  const canvas = card.querySelector('canvas');
  const qrBtn = card.querySelector('[data-act=qr]');
  const toggleQr = () => {
    if (canvas.hidden) drawCrispQr(canvas.getContext('2d'), url, 0, 0, canvas.width, { quietZone: 4, borderRadius: 0 });
    canvas.hidden = !canvas.hidden;
    qrBtn.textContent = canvas.hidden ? 'QRコード' : 'QRコードを閉じる';
  };
  qrBtn.addEventListener('click', toggleQr);
  if (card.classList.contains('new')) toggleQr();
}

for (const f of wrap.querySelectorAll('form[data-confirm]')) {
  f.addEventListener('submit', (e) => {
    if (!window.confirm(f.dataset.confirm)) e.preventDefault();
  });
}

// 測る内容の切り替え
const form = document.getElementById('vst-bench-form');
const zipBox = document.getElementById('vst-bench-zip');
const zipName = document.getElementById('vst-bench-zipname');
const sync = () => {
  const zip = form.elements.content.value === 'zip';
  zipBox.hidden = !zip;
  // 標準テストは12秒なので、それより長い条件は選べない
  for (const o of form.elements.sec.options) {
    if (o.dataset.zip) o.disabled = !zip;
    if (o.disabled && o.selected) form.elements.sec.value = '10';
  }
};
form.addEventListener('change', sync);
sync();

let frame = null;
document.getElementById('vst-bench-pick').addEventListener('click', () => {
  if (!window.wp?.media) return;
  if (!frame) {
    frame = window.wp.media({ title: '測るプロジェクトZIPを選ぶ', button: { text: 'このZIPで測る' }, library: { type: ['application/zip', 'application/x-zip-compressed'] }, multiple: false });
    frame.on('select', () => {
      const a = frame.state().get('selection').first().toJSON();
      form.elements.zip_id.value = a.id;
      zipName.textContent = a.filename || a.title;
    });
  }
  frame.open();
});
form.addEventListener('submit', (e) => {
  if (form.elements.content.value === 'zip' && !(Number(form.elements.zip_id.value) > 0)) {
    e.preventDefault();
    window.alert('メディアライブラリからプロジェクトZIPを選んでください。');
  }
});
