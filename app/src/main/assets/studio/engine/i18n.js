// VERMILION STUDIO — Internationalization (i18n) Module
// Supported locales: ja (日本語), en (English), zh (中文), ko (한국어)

export const LANG_STORAGE_KEY = 'vermilion_studio_lang';
export const TRANSLATION_FEEDBACK_DISCORD_URL = 'https://discord.gg/2wjQ6resQf';

export const SUPPORTED_LOCALES = [
  { id: 'ja', short: 'JA', label: '日本語' },
  { id: 'en', short: 'EN', label: 'English' },
  { id: 'zh', short: '中文', label: '中文' },
  { id: 'ko', short: '한국어', label: '한국어' },
];

const VALID_LOCALE_IDS = new Set(SUPPORTED_LOCALES.map((l) => l.id));

export function normalizeLocale(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'ja' || s.startsWith('ja-')) return 'ja';
  if (s === 'en' || s.startsWith('en-')) return 'en';
  if (s === 'zh' || s.startsWith('zh-') || s === 'cn') return 'zh';
  if (s === 'ko' || s.startsWith('ko-') || s === 'kr') return 'ko';
  return VALID_LOCALE_IDS.has(s) ? s : null;
}

let currentLocale = 'ja';
const listeners = new Set();

export function initLocale(initialLang = '') {
  let detected = null;
  try {
    const params = new URLSearchParams(window.location.search);
    detected = normalizeLocale(params.get('lang'));
  } catch (_) {}

  if (!detected) {
    try {
      detected = normalizeLocale(localStorage.getItem(LANG_STORAGE_KEY));
    } catch (_) {}
  }

  if (!detected && initialLang) {
    detected = normalizeLocale(initialLang);
  }

  if (!detected && typeof navigator !== 'undefined') {
    const navLang = navigator.language || (Array.isArray(navigator.languages) ? navigator.languages[0] : '');
    const navNorm = normalizeLocale(navLang);
    detected = navNorm || 'en';
  }

  currentLocale = detected || 'ja';
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = currentLocale;
  }
  return currentLocale;
}

export function getLocale() {
  return currentLocale;
}

export function setLocale(next) {
  const norm = normalizeLocale(next) || 'ja';
  if (norm === currentLocale) return currentLocale;
  currentLocale = norm;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, currentLocale);
  } catch (_) {}
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = currentLocale;
  }
  listeners.forEach((fn) => {
    try {
      fn(currentLocale);
    } catch (_) {}
  });
  return currentLocale;
}

export function subscribeLocale(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Format: { '日本語': [en, zh, ko] }
const EXACT_DICT = {
  // --- v8.4.1 曲がったら別の絵にする ---
  '曲がったら別の絵にする': ['Switch image when bent', '弯曲后换成另一张图', '휘면 다른 그림으로'],
  '切り替え': ['Switch at', '切换角度', '전환 각도'],
  '途中の幅': ['Blend range', '过渡范围', '전환 폭'],
  '絵を選ぶ（立った耳など）': ['Choose an image (such as an upright ear)', '选择图片（例如竖起的耳朵）', '그림 선택 (선 귀 등)'],
  '全体の曲がりが「切り替え」の角度を超えると、この絵になります。動きは続いたままです': ['When the overall bend passes the switch angle, this image is shown. The motion carries on', '整体弯曲超过切换角度时会换成这张图，动作保持连续', '전체 휨이 전환 각도를 넘으면 이 그림이 됩니다. 움직임은 그대로 이어집니다'],
  // --- v8.4.0 しなるボーン ---
  '🌿 しなるボーン': ['🌿 Flex Bone', '🌿 柔性骨骼', '🌿 휘는 본'],
  'しなるボーンON': ['Flex Bone ON', '柔性骨骼已开启', '휘는 본 ON'],
  '尻尾・耳・髪の束などの絵を、根元から先へなめらかに曲げます': ['Smoothly bends a tail, ear or lock of hair from its root to its tip', '让尾巴、耳朵、发束等图片从根部到末端平滑弯曲', '꼬리·귀·머리 다발 같은 그림을 뿌리에서 끝까지 부드럽게 휩니다'],
  'この絵には骨を置けませんでした': ['Bones could not be placed on this image', '无法在这张图上放置骨骼', '이 그림에는 본을 놓을 수 없었습니다'],
  '曲げる': ['Bend', '弯曲', '휘기'],
  '骨を置く': ['Place bones', '放置骨骼', '본 놓기'],
  '点を動かして、絵の真ん中を通します。黄色が根元、赤が先です': ['Move the points so they run through the middle of the image. Yellow is the root, red is the tip', '移动各点，使其穿过图片的中间。黄色是根部，红色是末端', '점을 움직여 그림 한가운데를 지나게 합니다. 노란색이 뿌리, 빨간색이 끝입니다'],
  '骨の数': ['Bones', '骨骼数量', '본 개수'],
  '骨を減らす': ['Fewer bones', '减少骨骼', '본 줄이기'],
  '骨を増やす': ['More bones', '增加骨骼', '본 늘리기'],
  '自動で置き直す': ['Place automatically', '自动重新放置', '자동으로 다시 놓기'],
  '根元と先を入れ替える': ['Swap root and tip', '交换根部和末端', '뿌리와 끝 바꾸기'],
  '点をつかんで動かすと、いまの時刻にキーが入ります': ['Drag a point to add a key at the current time', '拖动点即可在当前时刻添加关键帧', '점을 잡고 움직이면 현재 시각에 키가 들어갑니다'],
  '点をつかんで動かすと曲がります。動かすには、時刻を変えながらキーを打ちます': ['Drag a point to bend it. To animate, add keys at different times', '拖动点即可弯曲。要做动画，请在不同时刻添加关键帧', '점을 잡고 움직이면 휩니다. 움직이게 하려면 시각을 바꿔 가며 키를 찍습니다'],
  '全体の曲がり': ['Overall bend', '整体弯曲', '전체 휨'],
  '▾ 骨ごとの曲がり': ['▾ Bend per bone', '▾ 每根骨骼的弯曲', '▾ 본별 휨'],
  '▸ 骨ごとの曲がり': ['▸ Bend per bone', '▸ 每根骨骼的弯曲', '▸ 본별 휨'],
  '根元側': ['Root side', '根部侧', '뿌리 쪽'],
  '先側': ['Tip side', '末端侧', '끝 쪽'],
  '◆ この形をキーに打つ': ['◆ Add key with this shape', '◆ 用此形状添加关键帧', '◆ 이 모양으로 키 찍기'],
  '元の形に戻す': ['Back to original shape', '恢复原来的形状', '원래 모양으로'],
  'このキーの時刻へ移動': ['Go to this key', '跳到此关键帧', '이 키 시각으로 이동'],
  'このキーを消す': ['Delete this key', '删除此关键帧', '이 키 지우기'],
  '素早く': ['Quick', '快速', '빠르게'],
  '先が遅れてついてくる': ['Tip trails behind', '末端延迟跟随', '끝이 늦게 따라옴'],
  '遅れ': ['Delay', '延迟', '지연'],
  'はずみ': ['Bounce', '弹性', '탄력'],
  'このパーツや親が動くと、先が少し遅れて揺れます。この見本には出ません。上の画面で確かめてください': ['When this part or its parent moves, the tip sways a little later. This sample does not show it, so check it on the stage', '当该部件或其父级移动时，末端会稍晚摆动。此预览中不显示，请在上方画面确认', '이 파츠나 부모가 움직이면 끝이 조금 늦게 흔들립니다. 이 견본에는 나오지 않으니 위 화면에서 확인하세요'],
  '骨とキーをすべて消す': ['Delete all bones and keys', '删除全部骨骼和关键帧', '본과 키 모두 지우기'],
  // --- v8.3.0 スマホのベンチマーク（短縮リンク） ---
  'いろいろなスマホで測る短縮リンクを発行する': ['Issue a short link to benchmark other phones', '发布短链接，用各种手机测试', '여러 스마트폰으로 측정할 짧은 링크 발행'],
  // --- v8.2.2 画面サイズの記録が無い自動保存 ---
  'この自動保存には、画面サイズが記録されていません。どちらで作っていましたか？': ['This auto-save has no canvas size recorded. Which one were you working in?', '此自动保存没有记录画面尺寸。您当时使用的是哪一种？', '이 자동 저장에는 화면 크기가 기록되어 있지 않습니다. 어느 쪽으로 만들고 있었나요?'],
  '縦長の作品なら、そのままで大丈夫です。': ['If your project is portrait, you can keep it as it is.', '如果是竖屏作品，保持不变即可。', '세로 작품이라면 그대로 두어도 됩니다.'],
  '保存や書き出しの前に選んでください。ほかのサイズは「生成・舞台」の「ステージサイズ」で変えられます。': ['Choose before you save or export. For other sizes, use "Stage size" in the "Gen & Stage" tab.', '请在保存或导出前选择。其他尺寸可在“生成・舞台”的“舞台尺寸”中更改。', '저장하거나 내보내기 전에 선택해 주세요. 다른 크기는 "생성·무대"의 "스테이지 크기"에서 바꿀 수 있습니다.'],
  // --- v8.2.1 動画の読み込み状態 ---
  'もう一度読み込む': ['Load again', '重新读取', '다시 불러오기'],
  '読めません': ['Cannot read', '无法读取', '읽을 수 없음'],
  'タップ待ち': ['Tap to load', '等待点按', '탭 대기'],
  '読込待ち': ['Waiting', '等待读取', '대기 중'],
  '動画の読み込みを待っています': ['Waiting to load the video', '正在等待读取视频', '동영상 불러오기를 기다리는 중'],
  '画面をタップすると読み込みます': ['Tap the screen to load it', '点按屏幕即可读取', '화면을 탭하면 불러옵니다'],
  '動画の読み込みが時間内に終わりませんでした': ['The video did not finish loading in time', '视频未能在规定时间内读取完成', '동영상을 시간 안에 불러오지 못했습니다'],
  '動画を読み込めませんでした': ['The video could not be loaded', '无法读取视频', '동영상을 불러오지 못했습니다'],
  '動画ファイルの中身を読み出せませんでした': ['The contents of the video file could not be read', '无法读出视频文件的内容', '동영상 파일의 내용을 읽지 못했습니다'],
  '動画ファイルの中身が空です': ['The video file is empty', '视频文件内容为空', '동영상 파일이 비어 있습니다'],
  'ZIP から動画の中身を取り出せませんでした': ['The video could not be extracted from the ZIP', '无法从 ZIP 中取出视频', 'ZIP에서 동영상을 꺼내지 못했습니다'],
  'この端末では読めない動画の形式です。H.264 の MP4 に変換すると使えます': ['This device cannot read this video format. Convert it to an H.264 MP4 to use it', '此设备无法读取该视频格式。转换为 H.264 的 MP4 即可使用', '이 기기에서 읽을 수 없는 동영상 형식입니다. H.264 MP4로 변환하면 사용할 수 있습니다'],
  // --- v8.2.0 この色に染める ---
  '🎨 この色に染める': ['🎨 Dye to This Color', '🎨 染成这个颜色', '🎨 이 색으로 염색'],
  '色を染めるON': ['Dye ON', '染色已开启', '염색 ON'],
  '陰影と線を残したまま、このパーツの色を変えます。白や黒も染められます': ['Changes this part\'s color while keeping its shading and lines. White and black can be dyed too', '保留阴影和线条，改变该部件的颜色。白色和黑色也能染', '음영과 선을 남긴 채 이 파츠의 색을 바꿉니다. 흰색이나 검은색도 염색할 수 있습니다'],
  '元の色': ['Original color', '原来的颜色', '원래 색'],
  '染める色': ['New color', '染成的颜色', '염색할 색'],
  'そのまま残す': ['Leave as is', '保持原样', '그대로 남기기'],
  '残す': ['Keep', '保留', '남기기'],
  'この色は染めずに残す': ['Leave this color undyed', '不染这个颜色', '이 색은 염색하지 않고 남기기'],
  'この色を外す': ['Remove this color', '移除这个颜色', '이 색 빼기'],
  '全体': ['All', '全部', '전체'],
  '似た色の範囲': ['Similar colors', '相近色范围', '비슷한 색 범위'],
  '染める強さ': ['Strength', '染色强度', '염색 세기'],
  '選び直す元の色をタップしてください': ['Tap the original color to use instead', '请点击要重新选择的原色', '다시 고를 원래 색을 탭하세요'],
  '色は6つまでです': ['Up to 6 colors', '最多 6 种颜色', '색은 6개까지입니다'],
  '別の色も変えるには、下の色か左の絵の中をタップします': ['To change another color, tap a color below or a spot in the left picture', '要改变其他颜色，请点击下方的颜色或左图中的位置', '다른 색도 바꾸려면 아래 색이나 왼쪽 그림 속을 탭하세요'],
  '似た色のパーツも一緒に染める': ['Dye parts with similar colors too', '相近颜色的部件也一起染', '비슷한 색의 파츠도 함께 염색'],
  '似た色のパーツは見つかりませんでした': ['No parts with similar colors were found', '没有找到相近颜色的部件', '비슷한 색의 파츠를 찾지 못했습니다'],
  '選択中・同じグループの画像パーツのうち、いま選んでいる行と似た色を含むものを同じ色に染めます': ['Dyes the image parts in the selection or group that contain a similar color', '将选中或同组图片部件中含有相近颜色的部件染成同样的颜色', '선택 중이거나 같은 그룹의 이미지 파츠 중 비슷한 색이 있는 것을 같은 색으로 염색합니다'],
  '元の色を選び直す': ['Pick the original color again', '重新选择原色', '원래 색 다시 고르기'],
  '染め設定をコピー': ['Copy dye settings', '复制染色设置', '염색 설정 복사'],
  'コピーした染め設定を貼り付け': ['Paste dye settings', '粘贴染色设置', '복사한 염색 설정 붙여넣기'],
  // --- v8.1.13 切り替えを変形でつなぐ ---
  '🌀 切り替えを変形でつなぐ': ['🌀 Morph Between Images', '🌀 用变形衔接切换', '🌀 전환을 변형으로 잇기'],
  '切り替えを変形でつなぐON': ['Morph Between Images ON', '变形衔接已开启', '변형으로 잇기 ON'],
  '親の絵の変形に合わせて動かす': ['Follow the parent image\'s morph', '跟随父级图片的变形', '부모 이미지의 변형에 맞춰 움직이기'],
  '顔の向きは、目や口ではなく頭のパーツでONにします。目や口は自動で一緒に動きます': ['For face turns, turn this on for the head part, not the eyes or mouth. They follow automatically', '要做转头效果，请在头部部件上开启，而不是眼睛或嘴巴，它们会自动跟随', '얼굴 방향은 눈이나 입이 아니라 머리 파츠에서 켭니다. 눈과 입은 자동으로 함께 움직입니다'],
  'つなぐ時間': ['Duration', '衔接时间', '잇는 시간'],
  '動き方': ['Motion', '动作方式', '움직임'],
  '一定の速さ': ['Constant speed', '匀速', '일정한 속도'],
  '上の設定どおり': ['Use setting above', '按上方设置', '위 설정대로'],
  '別の長さ': ['Own duration', '单独时长', '다른 길이'],
  '止める位置': ['Stop at', '停止位置', '멈출 위치'],
  '100%で次の絵そのもの。下げると、前の絵との間の角度で止まります': ['100% is the next image itself. Lower it to stop partway from the previous image', '100% 即为下一张图。调低则停在与上一张图之间的角度', '100%면 다음 그림 그대로입니다. 낮추면 이전 그림과의 중간 각도에서 멈춥니다'],
  'この切替の時刻へ移動': ['Go to this swap', '跳到此切换时刻', '이 전환 시각으로 이동'],
  'カット': ['Cut', '硬切', '컷'],
  '長さ': ['Length', '长度', '길이'],
  'なめらか': ['Smooth', '平滑', '부드럽게'],
  // --- Effect Maker (v8.1.9) ---
  'エフェクト制作': ['Effect Maker', '效果制作', '효과 제작'],
  '名前付きエフェクトセットを手で作って登録できます': ['Create and register named effect sets by hand', '手动创建并注册命名效果集', '이름 있는 효과 세트를 직접 만들어 등록할 수 있습니다'],
  '新規作成': ['Create new', '新建', '새로 만들기'],
  'プロジェクト定義': ['Project sets', '项目定义', '프로젝트 정의'],
  'まだありません。「新規作成」か、組み込みの「複製して編集」から作れます。': ['None yet. Use “Create new” or duplicate a built-in preset to edit it.', '尚无。可通过“新建”或复制内置预设来创建。', '아직 없습니다. “새로 만들기” 또는 내장 프리셋 복제로 만들 수 있습니다.'],
  '組み込みプリセット（読み取り専用）': ['Built-in presets (read-only)', '内置预设（只读）', '내장 프리셋 (읽기 전용)'],
  '複製して編集': ['Duplicate and edit', '复制并编辑', '복제하여 편집'],
  'サンプル文字': ['Sample text', '示例文字', '샘플 문자'],
  '文字と切り抜き画像の両方に、編集中の列をそのまま適用しています': ['The chain being edited is applied to both the text and the cutout image', '正在将编辑中的效果链同时应用于文字和抠图', '편집 중인 체인을 문자와 누끼 이미지 모두에 적용하고 있습니다'],
  'セット名': ['Set name', '效果集名称', '세트 이름'],
  '例: 蛍光ポスター': ['e.g. Neon poster', '例：荧光海报', '예: 형광 포스터'],
  '保存する': ['Save', '保存', '저장'],
  '組み込みプリセットは読み取り専用です。変えたい場合は「複製して編集」でプロジェクト定義として登録してください。': ['Built-in presets are read-only. Duplicate one to register an editable project set.', '内置预设为只读。如需修改，请复制为项目定义。', '내장 프리셋은 읽기 전용입니다. 바꾸려면 복제하여 프로젝트 정의로 등록하세요.'],
  '同名の組み込みプリセットがあります。このプロジェクト定義が組み込みより優先されます。': ['A built-in preset has the same name. This project set will take precedence.', '存在同名内置预设。此项目定义将优先于内置预设。', '같은 이름의 내장 프리셋이 있습니다. 이 프로젝트 정의가 우선합니다.'],
  '同名のプロジェクト定義が既にあります。別の名前を付けてください。': ['A project set with this name already exists. Choose another name.', '已存在同名项目定义。请使用其他名称。', '같은 이름의 프로젝트 정의가 이미 있습니다. 다른 이름을 사용하세요.'],
  '未保存の変更があります（プレビューには反映済み）': ['Unsaved changes (already shown in the preview)', '有未保存的更改（已反映在预览中）', '저장되지 않은 변경 사항이 있습니다 (미리보기에 반영됨)'],
  'エフェクト列（上から順に適用）': ['Effect chain (applied top to bottom)', '效果链（从上到下应用）', '효과 체인 (위에서 아래 순서로 적용)'],
  'エフェクトがありません。下の追加欄から積み上げてください。': ['No effects yet. Add some below.', '尚无效果。请在下方添加。', '효과가 없습니다. 아래에서 추가하세요.'],
  'エフェクトを追加': ['Add effect', '添加效果', '효과 추가'],
  '末尾に追加': ['Add to end', '添加到末尾', '끝에 추가'],
  '文字専用': ['Text only', '仅文字', '문자 전용'],
  '共通': ['Shared', '通用', '공통'],
  '画像・動画': ['Image / video', '图像・视频', '이미지・동영상'],
  '変形': ['Deformation', '变形', '변형'],
  '読み込み中はエフェクト制作を開けません': ['Effect Maker cannot be opened while loading', '加载期间无法打开效果制作', '불러오는 동안에는 효과 제작을 열 수 없습니다'],
  '名前付きエフェクトセットを手で作ってプロジェクトに登録する専用画面を開く': ['Open the screen for creating and registering named effect sets', '打开手动创建并注册命名效果集的专用画面', '이름 있는 효과 세트를 직접 만들어 프로젝트에 등록하는 전용 화면 열기'],
  // --- Compare Canvas (v8.1.15) ---
  '比較キャンバス': ['Compare Canvas', '比较画布', '비교 캔버스'],
  '書き出しが終わりました。シェアボタンから保存・送信できます': ['Export finished. Use the Share button to save or send it', '导出完成。可通过分享按钮保存或发送', '내보내기가 끝났습니다. 공유 버튼으로 저장·전송할 수 있습니다'],
  'シェアする': ['Share', '分享', '공유하기'],
  'シェア中…': ['Sharing…', '分享中…', '공유 중…'],
  'ダウンロード': ['Download', '下载', '다운로드'],
  'シェアシートを開いています…': ['Opening the share sheet…', '正在打开分享面板…', '공유 시트를 여는 중…'],
  'シェアが完了しました': ['Sharing completed', '分享已完成', '공유가 완료되었습니다'],
  '大きいためシェアできない場合があります。ダウンロードも試してください': ['This file is large and may not be shareable. Please also try downloading', '文件较大，可能无法分享。也请尝试下载', '파일이 커서 공유하지 못할 수 있습니다. 다운로드도 시도해 주세요'],
  '複数動画を同時再生して画面分割で比較し、比較動画として書き出す専用画面を開く': ['Open the screen for playing multiple videos side by side and exporting a comparison video', '打开多视频同屏比较并导出比较视频的专用画面', '여러 동영상을 동시 재생해 화면 분할로 비교하고 비교 동영상으로 내보내는 전용 화면 열기'],
  '複数動画を同時再生して画面分割で比較・書き出し。プロジェクトには保存されません（この画面を開いている間だけ）': ['Play multiple videos side by side to compare and export. Not saved in the project (only while this screen is open)', '多视频同屏比较与导出。不会保存到项目中（仅在此画面打开期间）', '여러 동영상을 동시 재생해 화면 분할로 비교·내보내기. 프로젝트에 저장되지 않습니다(이 화면이 열린 동안만)'],
  '動画を追加': ['Add videos', '添加视频', '동영상 추가'],
  'ドラッグ&ドロップでも追加できます（最大9本）': ['You can also drag & drop (up to 9 videos)', '也可拖放添加（最多9个）', '드래그 앤 드롭으로도 추가할 수 있습니다(최대 9개)'],
  '並び': ['Layout', '排列', '배열'],
  '自動': ['Auto', '自动', '자동'],
  '横並び': ['Side by side', '横排', '가로 배열'],
  '縦並び': ['Stacked', '竖排', '세로 배열'],
  '格子': ['Grid', '网格', '격자'],
  '書き出し解像度': ['Export resolution', '导出分辨率', '내보내기 해상도'],
  '書き出し画質': ['Export quality', '导出画质', '내보내기 화질'],
  '標準（12Mbps）': ['Standard (12Mbps)', '标准（12Mbps）', '표준(12Mbps)'],
  '軽量（4Mbps）': ['Light (4Mbps)', '轻量（4Mbps）', '경량(4Mbps)'],
  '最軽量（2Mbps）': ['Smallest (2Mbps)', '最轻量（2Mbps）', '최경량(2Mbps)'],
  '推定サイズ': ['Estimated size', '预估大小', '예상 크기'],
  '推定100MB超のためシェアできない場合があります。軽量も選べます': ['Estimated over 100MB, so sharing may fail. A lighter quality is available', '预估超过100MB，可能无法分享。也可选择更轻量的画质', '예상 크기가 100MB를 넘어 공유하지 못할 수 있습니다. 경량 화질도 선택할 수 있습니다'],
  '推定100MB超のためシェアできない場合があります。ダウンロードも試してください': ['Estimated over 100MB, so sharing may fail. Please also try downloading', '预估超过100MB，可能无法分享。也请尝试下载', '예상 크기가 100MB를 넘어 공유하지 못할 수 있습니다. 다운로드도 시도해 주세요'],
  '1920×1080（横）': ['1920×1080 (landscape)', '1920×1080（横）', '1920×1080(가로)'],
  '1080×1920（縦）': ['1080×1920 (portrait)', '1080×1920（竖）', '1080×1920(세로)'],
  'ファイル名ラベルを焼き込む': ['Burn in file name labels', '烧录文件名标签', '파일명 라벨 새기기'],
  '動画を追加してください': ['Add videos to compare', '请添加视频', '동영상을 추가해 주세요'],
  '一時停止': ['Pause', '暂停', '일시정지'],
  '比較動画を書き出す': ['Export comparison video', '导出比较视频', '비교 동영상 내보내기'],
  '書き出し中止': ['Cancel export', '中止导出', '내보내기 중단'],
  '開始オフセット（秒）': ['Start offset (sec)', '开始偏移（秒）', '시작 오프셋(초)'],
  'ミュート解除': ['Unmute', '取消静音', '음소거 해제'],
  'ミュート': ['Mute', '静音', '음소거'],
  'この環境は MediaRecorder に対応していないため、比較動画を書き出せません': ['This environment does not support MediaRecorder, so the comparison video cannot be exported', '此环境不支持 MediaRecorder，无法导出比较视频', '이 환경은 MediaRecorder를 지원하지 않아 비교 동영상을 내보낼 수 없습니다'],
  'この環境は canvas.captureStream に対応していないため、比較動画を書き出せません': ['This environment does not support canvas.captureStream, so the comparison video cannot be exported', '此环境不支持 canvas.captureStream，无法导出比较视频', '이 환경은 canvas.captureStream을 지원하지 않아 비교 동영상을 내보낼 수 없습니다'],
  'WebAudio が使えないため、音声なしで書き出します': ['WebAudio is unavailable, exporting without audio', 'WebAudio 不可用，将无声导出', 'WebAudio를 사용할 수 없어 음성 없이 내보냅니다'],
  '書き出しを中止しました': ['Export cancelled', '已中止导出', '내보내기를 중단했습니다'],
  '動画ファイルが見つかりませんでした': ['No video files found', '未找到视频文件', '동영상 파일을 찾을 수 없습니다'],
  'プレビュー再生は実時間再生のため端末によってずれが見えることがあります。書き出しは1/30秒刻みで全動画をそろえてから描くため、フレーム単位で同期します（実時間より遅くなることがあります）。': ['Preview playback is real-time and may drift depending on the device. Export aligns every video frame by frame (1/30s steps), so it stays in sync (and may take longer than real time).', '预览播放为实时播放，可能因设备而出现偏差。导出时以1/30秒为步进对齐所有视频，帧级同步（可能比实时更慢）。', '미리보기 재생은 실시간이라 기기에 따라 어긋날 수 있습니다. 내보내기는 1/30초 단위로 모든 동영상을 맞춰 그리므로 프레임 단위로 동기화됩니다(실시간보다 느릴 수 있습니다).'],
  '音声を読み取れない動画があります。黙って無音にはしません。': ['Some videos\' audio could not be read. It will not be silently muted.', '有视频的音频无法读取。不会默默变成无声。', '음성을 읽을 수 없는 동영상이 있습니다. 조용히 무음으로 만들지 않습니다.'],
  '映像のみで書き出す': ['Export video only', '仅导出视频', '영상만 내보내기'],
  '実時間記録で書き出す（ずれの可能性あり）': ['Export with real-time recording (may drift)', '用实时录制导出（可能有偏差）', '실시간 기록으로 내보내기(어긋날 수 있음)'],
  'この環境は WebCodecs（VideoEncoder）に対応していないため、フレーム刻み書き出しができません': ['This environment does not support WebCodecs (VideoEncoder), so frame-stepped export is unavailable', '此环境不支持 WebCodecs（VideoEncoder），无法进行逐帧导出', '이 환경은 WebCodecs(VideoEncoder)를 지원하지 않아 프레임 단위 내보내기를 할 수 없습니다'],
  '音声のある動画が無いため、無音で書き出します': ['No video has audio, exporting silently', '没有带音频的视频，将无声导出', '음성이 있는 동영상이 없어 무음으로 내보냅니다'],
  '待つ': ['Keep waiting', '继续等待', '기다리기'],
  '節電モードだと遅くなることがあります': ['Low Power Mode can make this slower', '低电量模式下可能会变慢', '저전력 모드에서는 느려질 수 있습니다'],
  '書き出し中は動画を追加・削除できません（中止すると操作できます）': ['Videos cannot be added or removed while exporting (cancel to edit)', '导出期间不能添加或删除视频（中止后可操作）', '내보내는 중에는 동영상을 추가·삭제할 수 없습니다(중단하면 조작 가능)'],
  'キャンセル': ['Cancel', '取消', '취소'],
  'プレビューが真っ黒な場合は一度再生してください。プレビュー再生は実時間再生のため端末によってずれが見えることがあります。書き出しは1/30秒刻みで全動画をそろえてから描くため、フレーム単位で同期します（実時間より遅くなることがあります）。': ['If the preview is black, press play once. Preview playback is real-time and may drift depending on the device. Export aligns every video frame by frame (1/30s steps), so it stays in sync (and may take longer than real time).', '预览为黑屏时请先播放一次。预览播放为实时播放，可能因设备而出现偏差。导出时以1/30秒为步进对齐所有视频，帧级同步（可能比实时更慢）。', '미리보기가 검으면 한 번 재생해 주세요. 미리보기 재생은 실시간이라 기기에 따라 어긋날 수 있습니다. 내보내기는 1/30초 단위로 모든 동영상을 맞춰 그리므로 프레임 단위로 동기화됩니다(실시간보다 느릴 수 있습니다).'],
  '字間': ['Letter spacing', '字距', '자간'],
  '太らせ': ['Weight boost', '加粗', '굵게'],
  '太らせ量': ['Boost amount', '加粗量', '굵기 양'],
  'アルファ膨張': ['Alpha dilate', 'Alpha 膨胀', '알파 확장'],
  '膨張量': ['Dilate amount', '膨胀量', '확장량'],
  '膨張色（任意）': ['Dilate color (optional)', '膨胀颜色（可选）', '확장 색상 (선택)'],
  '網点': ['Halftone', '网点', '하프톤'],
  '網点の間隔': ['Dot pitch', '网点间距', '점 간격'],
  '二重縁取り': ['Second outline', '双重描边', '이중 테두리'],
  'ハードシャドウ': ['Hard shadow', '硬阴影', '하드 섀도'],
  'ずらし X': ['Offset X', '偏移 X', '오프셋 X'],
  'ずらし Y': ['Offset Y', '偏移 Y', '오프셋 Y'],
  '周辺減光': ['Vignette', '暗角', '비네트'],
  'ピクセレート': ['Pixelate', '像素化', '픽셀화'],
  '粗さ': ['Pixel size', '粗糙度', '픽셀 크기'],
  'グロー': ['Glow', '辉光', '글로우'],
  '階調削減': ['Posterize', '色调分离', '포스터라이즈'],
  '階調数': ['Levels', '阶调数', '단계 수'],
  'グレイン': ['Grain', '颗粒', '그레인'],
  'ぼかし': ['Blur', '模糊', '블러'],
  'ぼかし量': ['Blur amount', '模糊量', '블러 양'],
  'シルエット化': ['Silhouette', '剪影化', '실루엣'],
  '強さ': ['Strength', '强度', '강도'],
  'ゼリー伸縮': ['Jelly wobble', '果冻伸缩', '젤리 흔들림'],
  '振幅': ['Amplitude', '振幅', '진폭'],
  '速さ': ['Speed', '速度', '속도'],
  '拍に同期': ['Sync to beat', '同步节拍', '박자에 동기화'],
  '波打ち': ['Wave', '波浪', '물결'],
  '波長': ['Wavelength', '波长', '파장'],
  '字間（配置）': ['Letter spacing (layout)', '字距（排版）', '자간 (배치)'],
  '距離場で字を太らせる': ['Fattens glyphs with a distance field', '用距离场加粗字形', '거리장으로 글자를 굵게'],
  'アルファを膨らませる（color 省略時は縁の色を伸ばす）': ['Expands alpha (edge color if color is omitted)', '膨胀 Alpha（省略颜色时延伸边缘颜色）', '알파를 확장 (색상 생략 시 가장자리 색상 연장)'],
  '塗り／絵の内側だけにドット格子の暗み': ['Dot-grid darkening inside the fill/image only', '仅在填充/图像内部添加点阵暗纹', '채움/이미지 내부에만 도트 격자 어둡게'],
  'マスク外側の縁取り': ['Outline outside the mask', '蒙版外侧描边', '마스크 바깥 테두리'],
  '縁取りのさらに外側の二重縁取り': ['Second outline outside the first', '第一层描边外侧的第二层描边', '첫 테두리 바깥의 두 번째 테두리'],
  'ぼかさないハードシャドウ': ['Unblurred hard shadow', '无模糊的硬阴影', '흐림 없는 하드 섀도'],
  '決定的グレイン': ['Deterministic grain', '确定性颗粒', '결정적 그레인'],
  'ゼリー状の伸縮（scaleX/scaleY 逆位相）': ['Jelly squash and stretch (opposite-phase scaleX/scaleY)', '果冻状伸缩（scaleX/scaleY 反相）', '젤리 같은 신축 (scaleX/scaleY 역위상)'],
  '横帯ごとの正弦波ずれ': ['Sine displacement by horizontal strips', '按横条正弦偏移', '가로 띠별 사인파 이동'],
  '空欄で自動': ['Empty = automatic', '留空为自动', '비우면 자동'],
  // --- Save file-name base (v8.1.8) ---
  '保存ファイル名のベース': ['Save file-name base', '保存文件名前缀', '저장 파일 이름 베이스'],
  '例: neko-jelly（空なら従来名）': ['e.g. neko-jelly (empty = default name)', '例：neko-jelly（为空则用默认名）', '예: neko-jelly (비우면 기본 이름)'],
  // --- Stage size (v8.1.0) ---
  'ステージサイズ（座標系）': ['Stage size (coordinate system)', '舞台尺寸（坐标系）', '스테이지 크기 (좌표계)'],
  '基準点（旧キャンバスの置き場所）': ['Anchor (where the old canvas sits)', '基准点（旧画布的放置位置）', '기준점 (이전 캔버스를 놓을 위치)'],
  '左上': ['Top left', '左上', '왼쪽 위'],
  '上': ['Top', '上', '위'],
  '右上': ['Top right', '右上', '오른쪽 위'],
  '左': ['Left', '左', '왼쪽'],
  '中央': ['Center', '中央', '중앙'],
  '右': ['Right', '右', '오른쪽'],
  '左下': ['Bottom left', '左下', '왼쪽 아래'],
  '下': ['Bottom', '下', '아래'],
  '右下': ['Bottom right', '右下', '오른쪽 아래'],
  '絶対座標（移動のみ）': ['Absolute (move only)', '绝对坐标（仅移动）', '절대 좌표 (이동만)'],
  '比率（拡縮する）': ['Ratio (scale)', '比例（缩放）', '비율 (확대/축소)'],
  'サイズを変更（座標も変換）': ['Change size (convert coordinates)', '更改尺寸（同时转换坐标）', '크기 변경 (좌표도 변환)'],
  'ステージサイズを変更中...': ['Changing the stage size...', '正在更改舞台尺寸...', '스테이지 크기를 변경하는 중...'],
  '中断する（プロジェクトは元のまま）': ['Cancel (project stays unchanged)', '取消（项目保持不变）', '중단 (프로젝트는 그대로 유지)'],
  '書き出し中はステージサイズを変更できません': ['Cannot change the stage size during export', '导出期间无法更改舞台尺寸', '내보내는 동안에는 스테이지 크기를 변경할 수 없습니다'],
  'ステージ×1.5': ['Stage ×1.5', '舞台×1.5', '스테이지 ×1.5'],
  'ステージ原寸': ['Stage native size', '舞台原始尺寸', '스테이지 원본 크기'],
  'ステージ×0.75': ['Stage ×0.75', '舞台×0.75', '스테이지 ×0.75'],
  'ステージ×0.5': ['Stage ×0.5', '舞台×0.5', '스테이지 ×0.5'],
  // --- Frame style: border + drop shadow (v8.0.1) ---
  '枠線・影': ['Border & shadow', '边框与阴影', '테두리 및 그림자'],
  '画像・動画・MIDIステージのクリップに枠線と影を付けます': [
    'Adds a border and drop shadow to image, video and MIDI stage clips',
    '为图像、视频和 MIDI 舞台片段添加边框和阴影',
    '이미지, 동영상, MIDI 스테이지 클립에 테두리와 그림자를 추가합니다',
  ],
  '枠の太さ': ['Border width', '边框粗细', '테두리 두께'],
  '枠の色': ['Border color', '边框颜色', '테두리 색상'],
  '角丸': ['Corner radius', '圆角', '모서리 둥글기'],
  '影のぼかし': ['Shadow blur', '阴影模糊', '그림자 흐림'],
  '影のずらし X': ['Shadow offset X', '阴影偏移 X', '그림자 오프셋 X'],
  '影のずらし Y': ['Shadow offset Y', '阴影偏移 Y', '그림자 오프셋 Y'],
  '影の色': ['Shadow color', '阴影颜色', '그림자 색상'],
  '影の濃さ': ['Shadow opacity', '阴影浓度', '그림자 진하기'],
  // --- MIDI device bank (v8.1.1) ---
  'MIDI音源バンク': ['MIDI sound bank', 'MIDI 音源库', 'MIDI 사운드 뱅크'],
  '音源バンク (.sf2)': ['Sound bank (.sf2)', '音源库 (.sf2)', '사운드 뱅크 (.sf2)'],
  'ステージ背景画': ['Stage background image', '舞台背景图', '스테이지 배경 이미지'],
  '登録する': ['Register', '注册', '등록'],
  '差し替える': ['Replace', '更换', '교체'],
  '未登録（サーバー／ハブに音源がある環境では自動取得されます）': [
    'Not registered (fetched automatically where the server or hub provides the bank)',
    '未注册（服务器或Hub上有所需音源的环境会自动获取）',
    '미등록 (서버나 허브에 음원이 있는 환경에서는 자동 취득됩니다)',
  ],
  '未登録（サーバー／ハブに背景画がある環境では自動取得されます）': [
    'Not registered (fetched automatically where the server or hub provides the background image)',
    '未注册（服务器或Hub上有背景图的环境会自动获取）',
    '미등록 (서버나 허브에 배경 이미지가 있는 환경에서는 자동 취득됩니다)',
  ],
  '確認中...': ['Checking...', '确认中...', '확인 중...'],
  '夜空 (端末内)': ['Night sky (on device)', '夜空（设备内）', '밤하늘 (기기 내)'],
  '夜空': ['Night sky', '夜空', '밤하늘'],
  'MIDIの再生音を作るサウンドフォントと、MIDIステージの背景画は、端末内に登録するとこの端末の中に保存します。サーバーやバーミリオンハブに置かれている環境では自動で取得されます。プロジェクトZIPには含まれないため、別の端末で開いたらその端末で登録してください': [
    'The soundfont used to render MIDI audio and the MIDI stage background image are stored on this device when registered locally. Where they are provided on the server or the Vermilion Hub, they are fetched automatically. They are not included in project ZIPs, so register them on each device you use.',
    '用于生成MIDI播放声音的音源库和MIDI舞台背景图，注册到设备内后保存在此设备中。在服务器或Vermilion Hub上提供的环境中会自动获取。不包含在项目ZIP中，在其他设备上打开时请在该设备上注册。',
    'MIDI 재생 소리를 만드는 사운드폰트와 MIDI 스테이지 배경 이미지는 기기 내에 등록하면 이 기기에 저장됩니다. 서버나 Vermilion Hub에 있는 환경에서는 자동으로 가져옵니다. 프로젝트 ZIP에는 포함되지 않으므로 다른 기기에서 열 때는 그 기기에서 등록해 주세요.',
  ],
  '音源は TimGM6mb.sf2（GPL v2、© 2004 Tim Brechbill / 2010 David Bolton）のような .sf2 ファイルを想定しています。ブラウザの保存領域が消えた場合は、もう一度登録してください。': [
    'The bank is expected to be an .sf2 file such as TimGM6mb.sf2 (GPL v2, © 2004 Tim Brechbill / 2010 David Bolton). If the browser storage is cleared, please register it again.',
    '音源库应为 .sf2 文件，例如 TimGM6mb.sf2（GPL v2，© 2004 Tim Brechbill / 2010 David Bolton）。如果浏览器存储被清除，请重新注册。',
    '음원은 TimGM6mb.sf2(GPL v2, © 2004 Tim Brechbill / 2010 David Bolton)와 같은 .sf2 파일을 상정합니다. 브라우저 저장 영역이 지워진 경우 다시 등록해 주세요.',
  ],
  // --- MIDI (v8.0.0) ---
  'メイン音源と連動': ['Linked to the main audio', '与主音源联动', '메인 음원과 연동'],
  '先読み (ノートの落下)': ['Look-ahead (note fall time)', '预读（音符下落）', '미리 읽기 (노트 낙하)'],
  '曲時刻オフセット': ['Song time offset', '乐曲时间偏移', '곡 시간 오프셋'],
  '夜空 (同梱)': ['Night sky (bundled)', '夜空（内置）', '밤하늘 (내장)'],
  'ミュート・音量は再生音にも反映されます': ['Mute and volume also apply to the baked playback audio', '静音和音量也会反映到播放声音中', '음소거와 볼륨은 재생 소리에도 반영됩니다'],
  'MIDIステージ設定': ['MIDI stage settings', 'MIDI 舞台设置', 'MIDI 스테이지 설정'],
  // --- Player mode (v7.0.40) ---
  'プレイヤー': ['Player', '播放器', '플레이어'],
  '再生しますか？': ['Play now?', '要播放吗？', '재생할까요?'],
  '読み込みは続いています。まだ届いていない素材は、届き次第表示されます。': [
    'Loading is still in progress. Assets that have not arrived yet will appear as soon as they do.',
    '加载仍在继续。尚未到达的素材会在到达后立即显示。',
    '불러오기가 계속 진행 중입니다. 아직 도착하지 않은 소재는 도착하는 대로 표시됩니다.',
  ],
  '▶ 再生する': ['▶ Play', '▶ 播放', '▶ 재생'],
  'あとで': ['Later', '稍后', '나중에'],
  '▶ 再生画面を開く': ['▶ Open the player', '▶ 打开播放画面', '▶ 재생 화면 열기'],
  '再生できるようになったら確認ダイアログが出ます': [
    'A confirmation dialog will appear as soon as playback is ready',
    '可以播放时会显示确认对话框',
    '재생할 수 있게 되면 확인 대화상자가 표시됩니다',
  ],
  'ページを再読み込みしてもう一度お試しください。': [
    'Please reload the page and try again.',
    '请重新加载页面后重试。',
    '페이지를 새로고침한 뒤 다시 시도해 주세요.',
  ],
  '読み込み完了': ['Loading complete', '加载完成', '불러오기 완료'],
  // --- MP3 convert prompt for non-MP3 main audio (v7.0.36) ---
  'メイン音源はMP3ではない形式です': [
    'The main audio is not in MP3 format',
    '主音源不是MP3格式',
    '메인 음원이 MP3 형식이 아닙니다',
  ],
  'このプロジェクトのメイン音源はMP3ではない形式のため区間分割ができず、開くたびに初回再生で全体のデコードが走ります。': [
    'Because this project\u2019s main audio is not MP3, it cannot be split into segments, so the whole track is decoded on the first play after every open.',
    '此项目的主音源不是MP3格式，无法分割为区段，因此每次打开后首次播放都会解码整首曲目。',
    '이 프로젝트의 메인 음원은 MP3 형식이 아니라 구간으로 나눌 수 없어, 열 때마다 첫 재생에서 전체 디코딩이 실행됩니다.',
  ],
  'アプリ内でMP3に変換すると、その場で区間分割まで行われ、次回から再生がすぐ始まるようになります。変換すれば次から楽になります。': [
    'Converting it to MP3 in the app also splits it into segments on the spot, so playback starts right away from next time. Converting now makes things easier later.',
    '在应用内转换为MP3后，会当场分割为区段，下次起播放即可立即开始。现在转换，以后更轻松。',
    '앱에서 MP3로 변환하면 그 자리에서 구간 분할까지 이루어져, 다음부터는 재생이 바로 시작됩니다. 변환해 두면 다음부터 편해집니다.',
  ],
  '変換はこのセッションにだけ適用され、保存するまでは保存済みのデータは変わりません。再エンコードのため、音質はわずかに劣化します。': [
    'The conversion applies only to this session; your saved data does not change until you save. Re-encoding slightly reduces the sound quality.',
    '转换仅适用于本次会话，在保存之前，已保存的数据不会改变。重新编码会使音质略有下降。',
    '변환은 이 세션에만 적용되며, 저장하기 전까지는 저장된 데이터가 바뀌지 않습니다. 재인코딩으로 음질이 약간 저하됩니다.',
  ],
  'MP3に変換する': ['Convert to MP3', '转换为MP3', 'MP3로 변환'],
  'このまま使う': ['Use as is', '直接使用', '이대로 사용'],
  '今後このプロジェクトでは表示しない': [
    'Don\u2019t show again for this project',
    '今后在此项目中不再显示',
    '이 프로젝트에서는 다시 표시하지 않기',
  ],
  'MP3に変換中...': ['Converting to MP3...', '正在转换为MP3...', 'MP3로 변환 중...'],
  'MP3にエンコード中...': ['Encoding to MP3...', '正在编码为MP3...', 'MP3로 인코딩 중...'],
  '音源をデコード中...': ['Decoding audio...', '正在解码音源...', '음원을 디코딩 중...'],
  'MP3への変換をキャンセルしました（音源は元のままです）': [
    'MP3 conversion cancelled (the audio is unchanged)',
    '已取消MP3转换（音源保持原样）',
    'MP3 변환이 취소되었습니다 (음원은 그대로입니다)',
  ],
  'プロジェクトが切り替わったため、MP3変換の結果は適用されませんでした': [
    'The project changed, so the MP3 conversion result was not applied',
    '由于项目已切换，MP3转换的结果未被应用',
    '프로젝트가 전환되어 MP3 변환 결과가 적용되지 않았습니다',
  ],
  // --- Save-time MP3 preflight (v7.0.37) ---
  '保存する前に（音源の形式）': [
    'Before you save (audio format)',
    '保存前确认（音源格式）',
    '저장하기 전에 (음원 형식)',
  ],
  'このまま保存すると、メイン音源はAAC（.m4a）に変換されて保存されます。M4Aは区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。': [
    'If you save as-is, the main audio will be converted to AAC (.m4a) when saved. M4A cannot be split into segments, so the whole track will be decoded on the first play next time you open it, too.',
    '如果直接保存，主音源将被转换为AAC（.m4a）后保存。M4A无法分割为区段，因此下次打开时首次播放仍会解码整首曲目。',
    '이대로 저장하면 메인 음원이 AAC(.m4a)로 변환되어 저장됩니다. M4A는 구간으로 나눌 수 없어, 다음에 열 때도 첫 재생에서 전체 디코딩이 실행됩니다.',
  ],
  'このまま保存すると、メイン音源はM4Aのまま保存されます。M4Aは区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。': [
    'If you save as-is, the main audio will be saved as M4A. M4A cannot be split into segments, so the whole track will be decoded on the first play next time you open it, too.',
    '如果直接保存，主音源将以M4A格式保存。M4A无法分割为区段，因此下次打开时首次播放仍会解码整首曲目。',
    '이대로 저장하면 메인 음원이 M4A인 채로 저장됩니다. M4A는 구간으로 나눌 수 없어, 다음에 열 때도 첫 재생에서 전체 디코딩이 실행됩니다.',
  ],
  'このまま保存すると、メイン音源はMP3ではない形式のまま保存されます。MP3でない形式は区間分割ができないため、次回開いたときも初回再生で全体のデコードが走ります。': [
    'If you save as-is, the main audio will be saved in a non-MP3 format. Non-MP3 formats cannot be split into segments, so the whole track will be decoded on the first play next time you open it, too.',
    '如果直接保存，主音源将以非MP3格式保存。非MP3格式无法分割为区段，因此下次打开时首次播放仍会解码整首曲目。',
    '이대로 저장하면 메인 음원이 MP3가 아닌 형식인 채로 저장됩니다. MP3가 아닌 형식은 구간으로 나눌 수 없어, 다음에 열 때도 첫 재생에서 전체 디코딩이 실행됩니다.',
  ],
  'MP3に変換してから保存すると、変換結果がそのまま保存され、次回から再生がすぐ始まるようになります。': [
    'If you convert to MP3 before saving, the converted audio is what gets saved, and playback will start right away from next time.',
    '如果先转换为MP3再保存，保存的就是转换后的音源，下次起播放即可立即开始。',
    'MP3로 변환한 뒤 저장하면 변환된 음원이 그대로 저장되어, 다음부터는 재생이 바로 시작됩니다.',
  ],
  '「やめる」を選ぶと保存自体を中止します。変換をキャンセルした場合も、保存は行われません（音源は元のままです）。': [
    'Choosing "Cancel" aborts the save itself. If the conversion is cancelled, nothing is saved either (the audio stays unchanged).',
    '选择“取消”将中止保存本身。取消转换时也不会保存（音源保持原样）。',
    '"취소"를 선택하면 저장 자체가 중단됩니다. 변환을 취소한 경우에도 저장되지 않습니다 (음원은 그대로입니다).',
  ],
  'MP3に変換してから保存': ['Convert to MP3, then save', '转换为MP3后保存', 'MP3로 변환한 뒤 저장'],
  'このまま保存（M4Aになります）': [
    'Save as-is (it will be M4A)',
    '直接保存（将变为M4A）',
    '이대로 저장 (M4A가 됩니다)',
  ],
  'このまま保存': ['Save as-is', '直接保存', '이대로 저장'],
  '保存を中止しました': ['Save cancelled', '已取消保存', '저장이 취소되었습니다'],
  'MP3変換が完了しなかったため、保存を中止しました（音源は元のままです）': [
    'The MP3 conversion did not complete, so the save was cancelled (the audio is unchanged)',
    'MP3转换未完成，已取消保存（音源保持原样）',
    'MP3 변환이 완료되지 않아 저장이 취소되었습니다 (음원은 그대로입니다)',
  ],
  // --- Crash-surviving load log (v6.20.8) ---
  '読み込みログをセッションに記録する（長い読み込み用）': [
    'Record the load log to this session (for long loads)',
    '将加载日志记录到会话（用于长时间加载）',
    '불러오기 로그를 세션에 기록 (긴 불러오기용)',
  ],
  '前回の読み込みは完了しませんでした（途中で落ちた可能性があります）': [
    'The previous load did not finish (it may have crashed midway)',
    '上次加载未完成（可能在中途崩溃）',
    '이전 불러오기가 완료되지 않았습니다 (도중에 종료되었을 수 있습니다)',
  ],
  'ログを見る': ['View log', '查看日志', '로그 보기'],
  'ログを隠す': ['Hide log', '隐藏日志', '로그 숨기기'],
  // --- Load-log deferred completion (v6.20.12) ---
  '前回の読み込みは完了表示まで進みましたが、プロジェクトが開く前に落ちた可能性があります': [
    'The previous load reached the completion screen, but may have crashed before the project opened',
    '上次加载已到达完成画面，但可能在项目打开之前崩溃',
    '이전 불러오기가 완료 화면까지 진행되었지만, 프로젝트가 열리기 전에 종료되었을 수 있습니다',
  ],
  // --- Session watchdog popup (v6.20.13) ---
  '前回のセッションは異常終了した可能性があります': [
    'The previous session may have ended abnormally',
    '上一个会话可能异常结束',
    '이전 세션이 비정상적으로 종료되었을 수 있습니다',
  ],
  '（バックグラウンドでブラウザに終了された場合などでも表示されることがあります）': [
    '(This can also appear when the browser closed the tab in the background)',
    '（浏览器在后台关闭标签页等情况也可能显示）',
    '(백그라운드에서 브라우저가 탭을 종료한 경우 등에도 표시될 수 있습니다)',
  ],
  // --- Rig PSD Export & Motion Reference (v6.20.0) ---
  'PSD書出': ['Export PSD', '导出PSD', 'PSD 내보내기'],
  'PSD書出中...': ['Exporting PSD...', '正在导出PSD...', 'PSD 내보내는 중...'],
  '選択中リグをレイヤー構造＋動きリファレンス＆AI引き継ぎメモ付きでPSD書き出し': [
    'Export selected rig as PSD with layer hierarchy, motion reference, and AI handoff memo',
    '将当前骨骼导出为带图层结构、动作参考和AI交接备忘的PSD',
    '선택한 리그를 레이어 구조·움직임 레퍼런스·AI 인수인계 메모와 함께 PSD로 내보내기',
  ],
  '📄 リグをPSD書き出し（動きリファレンス＋AI引き継ぎメモ付き）': [
    '📄 Export Rig as PSD (with Motion Reference & AI Handoff Memo)',
    '📄 导出骨骼为PSD（含动作参考与AI交接备忘）',
    '📄 리그를 PSD로 내보내기 (움직임 레퍼런스 + AI 인수인계 메모 포함)',
  ],
  '720×1280（標準）': ['720×1280 (Standard)', '720×1280（标准）', '720×1280 (표준)'],
  '1440×2560（高画質2x）': ['1440×2560 (High-Res 2x)', '1440×2560（高清2x）', '1440×2560 (고화질 2x)'],
  '動きリファレンス＆AI引き継ぎメモを同梱': [
    'Include Motion Reference & AI Handoff Memo',
    '附带动作参考与AI交接备忘',
    '움직임 레퍼런스 및 AI 인수인계 메모 포함',
  ],
  '瞬き・口パク差分を非表示レイヤーで同梱': [
    'Include Blink/Lip-Sync Variants as Hidden Layers',
    '将眨眼/口型差分作为隐藏图层包含',
    '눈깜빡임·립싱크 파츠를 숨김 레이어로 포함',
  ],
  '次のAIへの引き継ぎメモ（別プロジェクトへPSD読込時に自動復元され、軸・視差・ばね・関節カット・ポーズも引き継がれます）': [
    'Handoff memo for the next AI (auto-restored with pivots, parallax, spring, jointCut, and poses when imported into a blank project)',
    '给下一个AI的交接备忘（导入到空白项目时会自动还原轴心、视差、弹簧、关节裁切和姿势）',
    '다음 AI를 위한 인수인계 메모 (새 프로젝트로 PSD를 불러올 때 피벗·시차·스프링·관절 컷·포즈가 자동 복원됩니다)',
  ],
  'PSDを書き出す': ['Export PSD', '导出PSD', 'PSD 내보내기'],
  'PSD書き出し中...': ['Exporting PSD...', '正在导出PSD...', 'PSD 내보내는 중...'],
  // --- Pro Export (v6.19.0) ---
  'プロ書き出し': ['Pro Export', '专业导出', '프로 내보내기'],
  'プロ書出': ['Pro Exp', '专业导出', '프로출력'],
  'プロ書き出し（形式・画質を詳細設定）…': [
    'Pro Export (Container, Codec, Bitrate)…',
    '专业导出（容器、编码、码率详细设置）…',
    '프로 내보내기 (컨테이너·코덱·화질 상세 설정)…',
  ],
  'MP4/WebM/MKV・H.264/H.265/VP9/AV1・AAC/Opus・1080p対応': [
    'MP4/WebM/MKV · H.264/H.265/VP9/AV1 · AAC/Opus · up to 1080p',
    '支持 MP4/WebM/MKV · H.264/H.265/VP9/AV1 · AAC/Opus · 1080p',
    'MP4/WebM/MKV · H.264/H.265/VP9/AV1 · AAC/Opus · 1080p 지원',
  ],
  'プロ書き出しを開く（コンテナ形式・映像コーデック・音声フォーマットを詳細設定）': [
    'Open Pro Export (configure container, video codec, and audio format)',
    '打开专业导出（详细设置容器、视频编码与音频格式）',
    '프로 내보내기 열기 (컨테이너·비디오 코덱·오디오 포맷 상세 설정)',
  ],
  'コンテナ（MP4/WebM/MKV）・映像コーデック（H.264/H.265/VP9/AV1）・音声フォーマットを細かく指定して書き出します': [
    'Export with fine-grained control over container (MP4/WebM/MKV), video codec (H.264/H.265/VP9/AV1), and audio format',
    '精细设置容器（MP4/WebM/MKV）、视频编码（H.264/H.265/VP9/AV1）与音频格式进行导出',
    '컨테이너(MP4/WebM/MKV), 비디오 코덱(H.264/H.265/VP9/AV1), 오디오 포맷을 세밀하게 지정해 내보냅니다',
  ],
  '詳細設定を開く': ['Open Pro Settings', '打开详细设置', '상세 설정 열기'],
  'コンテナ形式・映像コーデック・音声フォーマット・ビットレートを詳細指定': [
    'Configure container, video codec, audio format, and bitrate in detail',
    '精细配置容器格式、视频编码、音频格式与码率',
    '컨테이너 형식·비디오 코덱·오디오 포맷·비트레이트를 상세 지정',
  ],
  'クイックプリセット': ['Quick Presets', '快速预设', '빠른 프리셋'],
  'YouTube 高画質マスター': ['YouTube HQ Master', 'YouTube 高画质母版', 'YouTube 고화질 마스터'],
  'SNS 標準（X / Shorts）': ['SNS Standard (X / Shorts)', 'SNS 标准（X / Shorts）', 'SNS 표준 (X / Shorts)'],
  'Discord 軽量（10MB）': ['Discord Compact (10MB)', 'Discord 轻量（10MB）', 'Discord 경량 (10MB)'],
  'WebM 高圧縮（VP9）': ['WebM High-Compression (VP9)', 'WebM 高压缩（VP9）', 'WebM 고압축 (VP9)'],
  '次世代高効率（H.265）': ['Next-Gen High Efficiency (H.265)', '新一代高效率（H.265）', '차세대 고효율 (H.265)'],
  'コンテナ形式・エンコード方式': ['Container & Encoding Engine', '容器格式与编码方式', '컨테이너 형식 및 인코딩 방식'],
  '汎用・SNS / スマホ最適': ['Universal · Best for SNS & Mobile', '通用 · 适合社交平台与手机', '범용 · SNS 및 모바일 최적'],
  'Web / 高圧縮・VP9+Opus': ['Web · High Compression (VP9+Opus)', '网页 · 高压缩 (VP9+Opus)', '웹 · 고압축 (VP9+Opus)'],
  'Matroska 互換コンテナ': ['Matroska Compatible Container', 'Matroska 兼容容器', 'Matroska 호환 컨테이너'],
  'WebCodecs 高速（推奨）': ['WebCodecs Fast (Recommended)', 'WebCodecs 高速（推荐）', 'WebCodecs 고속 (권장)'],
  'フレーム落ちなし・オフライン処理': ['Zero frame drops · Offline rendering', '无掉帧 · 离线渲染', '프레임 드롭 없음 · 오프라인 처리'],
  'MediaRecorder（互換）': ['MediaRecorder (Compatible)', 'MediaRecorder（兼容）', 'MediaRecorder (호환)'],
  'ブラウザ録画方式・実時間処理': ['Browser recording · Real-time', '浏览器录制 · 实时处理', '브라우저 녹화 방식 · 실시간 처리'],
  '映像フォーマット': ['Video Format', '视频格式', '비디오 포맷'],
  '映像コーデック': ['Video Codec', '视频编码', '비디오 코덱'],
  'H.264 プロファイル': ['H.264 Profile', 'H.264 配置文件', 'H.264 프로파일'],
  'フレームレート（FPS）': ['Frame Rate (FPS)', '帧率 (FPS)', '프레임 레이트 (FPS)'],
  '映像ビットレート制御': ['Video Bitrate Control', '视频码率控制', '비디오 비트레이트 제어'],
  '固定Mbps': ['Fixed Mbps', '固定码率', '고정 Mbps'],
  '目標MB': ['Target MB', '目标大小', '목표 MB'],
  'レート制御': ['Rate Control', '码率模式', '레이트 제어'],
  'VBR（画質優先）': ['VBR (Quality Priority)', 'VBR（画质优先）', 'VBR (화질 우선)'],
  'CBR（安定・配信向け）': ['CBR (Constant / Streaming)', 'CBR（稳定 / 推流）', 'CBR (안정 / 스트리밍)'],
  'キーフレーム間隔': ['Keyframe Interval', '关键帧间隔', '키프레임 간격'],
  '1秒（高シーク精度）': ['1s (High Seek Accuracy)', '1秒（高定位精度）', '1초 (높은 탐색 정밀도)'],
  '2秒（標準）': ['2s (Standard)', '2秒（标准）', '2초 (표준)'],
  '3秒（圧縮重視）': ['3s (Compression)', '3秒（注重压缩）', '3초 (압축 우선)'],
  '5秒（高圧縮）': ['5s (High Compression)', '5秒（高压缩）', '5초 (고압축)'],
  'エンコーダ処理': ['Encoder Acceleration', '编码加速', '인코더 가속'],
  '自動（推奨）': ['Auto (Recommended)', '自动（推荐）', '자동 (권장)'],
  'ハードウェア優先': ['Prefer Hardware', '硬件优先', '하드웨어 우선'],
  'ソフトウェア優先': ['Prefer Software', '软件优先', '소프트웨어 우선'],
  '音声フォーマット': ['Audio Format', '音频格式', '오디오 포맷'],
  '音声なし': ['No Audio', '无音频', '오디오 없음'],
  '音声ビットレート': ['Audio Bitrate', '音频码率', '오디오 비트레이트'],
  'サンプルレート': ['Sample Rate', '采样率', '샘플 레이트'],
  '48 kHz（動画標準）': ['48 kHz (Video Standard)', '48 kHz（视频标准）', '48 kHz (비디오 표준)'],
  '44.1 kHz（CD標準）': ['44.1 kHz (CD Standard)', '44.1 kHz（CD标准）', '44.1 kHz (CD 표준)'],
  'Opus は 48kHz 固定です': ['Opus uses fixed 48 kHz', 'Opus 固定为 48 kHz', 'Opus는 48kHz 고정입니다'],
  'チャンネル': ['Channels', '声道', '채널'],
  'ステレオ（2ch）': ['Stereo (2ch)', '立体声 (2ch)', '스테레오 (2ch)'],
  'モノラル（1ch）': ['Mono (1ch)', '单声道 (1ch)', '모노 (1ch)'],
  '推定ファイルサイズ': ['Estimated Size', '预计文件大小', '예상 파일 크기'],
  '映像ビットレート': ['Video Bitrate', '视频码率', '비디오 비트레이트'],
  '出力時間 / フレーム': ['Duration / Frames', '时长 / 帧数', '출력 시간 / 프레임'],
  '出力形式': ['Output Format', '输出格式', '출력 형식'],
  '対応確認中…': ['Checking support…', '正在检测支持…', '지원 확인 중…'],
  'WebCodecs 高速対応': ['WebCodecs Fast Supported', '支持 WebCodecs 高速', 'WebCodecs 고속 지원'],
  '互換録画モード対応': ['Compatible Recording Supported', '支持兼容录制模式', '호환 녹화 모드 지원'],
  'この端末では非対応': ['Unsupported on This Device', '当前设备不支持', '이 기기에서 미지원'],
  'プロ書き出しが完了しました': ['Pro Export Completed', '专业导出已完成', '프로 내보내기가 완료되었습니다'],
  'この設定で書き出す': ['Export with These Settings', '按此设置导出', '이 설정으로 내보내기'],
  '書き出しを中止': ['Cancel Export', '取消导出', '내보내기 중지'],
  '現在位置から5秒': ['5s from Playhead', '从当前位置起5秒', '현재 위치에서 5초'],
  '現在位置から15秒': ['15s from Playhead', '从当前位置起15秒', '현재 위치에서 15초'],
  // --- Changelog Share / AI Translation Request (v5.2.4) ---
  'AIに翻訳依頼 (シェア)': ['Share to AI (Translate)', '分享给AI翻译', 'AI에 번역 요청 (공유)'],
  'AIアプリへシェアして翻訳依頼': ['Share to AI App for Translation', '分享到AI应用请求翻译', 'AI 앱으로 공유해 번역 요청'],
  'お手元のAIアプリへシェアして翻訳を依頼できます': [
    'Share release notes to your AI app for instant translation',
    '可将更新日志分享到您的AI应用请求翻译',
    '사용 중인 AI 앱으로 공유해 번역을 요청할 수 있습니다',
  ],
  '翻訳用コピー': ['Copy for AI', '复制给AI', '번역용 복사'],
  '最新のみ': ['Latest Only', '仅最新', '최신만'],
  '直近5件': ['Latest 5', '最近5条', '최근 5건'],
  '全履歴': ['All History', '全部历史', '전체 이력'],
  'この版をAIシェア': ['Share to AI', '分享此版给AI', '이 버전 AI 공유'],
  'AI向け全仕様を.txtシェア': ['Share Full Spec (.txt)', '分享全规格 (.txt)', '전체 사양 .txt 공유'],
  '.txtシェア': ['Share .txt', '分享 .txt', '.txt 공유'],
  'バージョンアップ履歴 (': ['Version History (', '版本更新历史 (', '업데이트 이력 ('],

  // --- Translation Feedback (Discord) ---
  '翻訳フィードバック': ['Translation Feedback', '翻译反馈', '번역 피드백'],
  '翻訳フィードバック (Discord)': ['Translation Feedback (Discord)', '翻译反馈 (Discord)', '번역 피드백 (Discord)'],
  '翻訳へのフィードバック（Discord）': ['Translation Feedback (Discord)', '翻译反馈（Discord）', '번역 피드백 (Discord)'],
  '誤訳の報告やより自然な表現のご提案は、Discordサーバーまでお気軽にお寄せください。': [
    'Found an awkward translation or typo? Share your feedback on our Discord server!',
    '如发现翻译有误或有更自然的表达建议，欢迎加入 Discord 服务器反馈！',
    '어색한 번역이나 오역 제보, 더 자연스러운 표현 제안은 Discord 서버로 편하게 남겨주세요.',
  ],
  'Discordでフィードバックを送る →': [
    'Send Feedback on Discord →',
    '前往 Discord 提交反馈 →',
    'Discord에서 피드백 보내기 →',
  ],

  // --- v5.2.3: Comprehensive UI & Split-Node Fragments (Main, Timeline, Inspector, VocalRec, ProMix) ---
  'アセット管理(': ['Assets (', '素材管理(', '에셋 관리('],
  'プロMIX (': ['Pro MIX (', '专业混音 (', '프로 MIX ('],
  'プロMIXスタジオ (': ['Pro MIX Studio (', '专业混音工作室 (', '프로 MIX 스튜디오 ('],
  'ログ(': ['Logs (', '日志(', '로그('],
  'デバッグログ (': ['Debug Logs (', '调试日志 (', '디버그 로그 ('],
  'クリップ / 素材': [' clips / Assets ', ' 片段 / 素材 ', ' 클립 / 에셋 '],
  'テイク / ': [' takes / ', ' 条录音 / ', ' 테이크 / '],
  'テイク /': [' takes /', ' 条录音 /', ' 테이크 /'],
  '区間': [' sections', ' 区间', ' 구간'],
  '区間)': [' sections)', ' 区间)', ' 구간)'],
  '点': ['', '个', '개'],
  '個': ['', '个', '개'],
  '本)': [')', '条)', '개)'],
  '秒)': ['s)', '秒)', '초)'],
  '秒間)': ['s)', '秒)', '초)'],
  '拍目)': [' beat)', '拍)', '박)'],
  '複数選択': ['Multi-Select', '多选', '다중 선택'],
  // v6.18.39: タイムライン2段目（選択中クリップ）
  '複数選択：タップで複数クリップを追加/解除選択': ['Multi-select: tap clips to add/remove them', '多选：点按以添加/取消选择多个片段', '다중 선택: 탭하여 여러 클립을 추가/해제'],
  '同刻一括：同じグループ、または同じ時間帯のルビ・歌詞・訳・背景をまとめて選択': ['Same time: select the same group, or the ruby/lyrics/translation/background at the same time', '同时批量：选择同一组，或同一时间段的注音・歌词・翻译・背景', '동시 일괄: 같은 그룹 또는 같은 시간대의 루비・가사・번역・배경을 함께 선택'],
  'グループ化：選択中の複数クリップをまとめる': ['Group: combine the selected clips', '编组：将所选多个片段归为一组', '그룹화: 선택한 여러 클립을 묶기'],
  // v6.18.45: プロMIX 音階分析
  '🎼 音階分析（ピッチ補正をAIに任せる）': ['🎼 Pitch analysis (let AI handle pitch correction)', '🎼 音阶分析（把音高修正交给AI）', '🎼 음계 분석 (피치 보정을 AI에 맡기기)'],
  '分析中…': ['Analyzing…', '分析中…', '분석 중…'],
  '再分析': ['Re-analyze', '重新分析', '다시 분석'],
  '分析する': ['Analyze', '分析', '분석하기'],
  '結果を見る': ['Show results', '查看结果', '결과 보기'],
  'テイクを取り込み、区間を作ると分析できます。': ['Import a take and create sections to analyze.', '导入录音并创建区间后即可分析。', '테이크를 가져오고 구간을 만들면 분석할 수 있습니다.'],
  '推定キー：': ['Estimated key: ', '推测调性：', '추정 키: '],
  '主な音': ['Main notes', '主要音', '주요 음'],
  '平均ズレ': ['Avg. offset', '平均偏差', '평균 어긋남'],
  'キー外': ['Out of key', '调外', '키 밖'],
  '提案': ['Suggestion', '建议', '제안'],
  'アプリの提案をそのまま反映': ["Apply the app's suggestions", '直接应用程序建议', '앱 제안을 그대로 반영'],
  'AIに渡す文章をコピー': ['Copy text for the AI', '复制给AI的文字', 'AI에 전달할 글 복사'],
  'AIの返事（修正JSON）をここに貼る': ["Paste the AI's reply (patch JSON) here", '在此粘贴AI的回复（修正JSON）', 'AI의 답변(수정 JSON)을 여기에 붙여넣기'],
  'AIの返事を反映する': ["Apply the AI's reply", '应用AI的回复', 'AI 답변 반영하기'],
  '補正は区間全体に一定でかかります。反映後は「聞き比べ」で確認し、気になる区間はスライダーで直せます。AIループの貼り付け欄に貼っても反映できます。': ['Correction applies evenly to the whole section. After applying, check by comparing takes and fine-tune with the sliders. You can also paste the reply into the AI Loop.', '修正会均匀作用于整个区间。应用后请在「试听比较」中确认，可用滑块微调。也可以粘贴到AI循环的输入栏中应用。', '보정은 구간 전체에 일정하게 적용됩니다. 반영 후 「비교 청취」로 확인하고, 신경 쓰이는 구간은 슬라이더로 고칠 수 있습니다. AI 루프 입력란에 붙여넣어도 반영됩니다.'],
  '声がほとんど検出できません（無音・息・ノイズ）': ['Almost no voice detected (silence / breath / noise)', '几乎检测不到人声（静音・呼吸・噪音）', '목소리가 거의 감지되지 않습니다 (무음・숨소리・노이즈)'],
  'テイクが見つかりません': ['Take not found', '找不到录音', '테이크를 찾을 수 없습니다'],
  '正解メロディ：': ['Reference melody: ', '参考旋律：', '정답 멜로디: '],
  'なし（キーの音に寄せる）': ['None (snap to key notes)', '无（靠近调内音）', '없음 (키의 음으로 맞춤)'],
  '原曲ボーカルの音源': ['Original vocal audio', '原曲人声音源', '원곡 보컬 음원'],
  'メロディのMIDI': ['Melody MIDI', '旋律MIDI', '멜로디 MIDI'],
  '外す': ['Remove', '移除', '해제'],
  'ずれ補正': ['Offset', '偏移修正', '어긋남 보정'],
  '読み込み中…': ['Loading…', '读取中…', '불러오는 중…'],
  '細かい補正': ['Fine edits', '细部修正', '세부 보정'],
  '歌った音程（補正前）': ['Sung pitch (before)', '演唱音高（修正前）', '부른 음정 (보정 전)'],
  '補正後': ['After correction', '修正后', '보정 후'],
  '正解メロディ': ['Reference melody', '参考旋律', '정답 멜로디'],
  '明るい行＝キーの音': ['Bright rows = notes in key', '亮行＝调内音', '밝은 줄 = 키의 음'],
  '補正なし': ['No correction', '不修正', '보정 없음'],
  '■ 止める': ['■ Stop', '■ 停止', '■ 정지'],
  '▶ くり返し再生': ['▶ Loop play', '▶ 循环播放', '▶ 반복 재생'],
  '伴奏も鳴らす': ['Play backing too', '同时播放伴奏', '반주도 재생'],
  'この値に決める': ['Use this value', '采用此值', '이 값으로 결정'],
  '◀': ['◀', '◀', '◀'],
  'AIに渡す文章をコピーしました。AIチャットに貼って送ってください': ['Copied the text for the AI. Paste it into your AI chat and send it.', '已复制给AI的文字。请粘贴到AI聊天中发送。', 'AI에 전달할 글을 복사했습니다. AI 채팅에 붙여넣어 보내세요.'],
  'コピーできませんでした。下の欄から手動でコピーしてください': ['Could not copy. Please copy it manually.', '无法复制。请手动复制。', '복사하지 못했습니다. 직접 복사해 주세요.'],
  // v6.18.41: 書き出し中の大きな進捗表示
  '🎬 動画を作成しています...': ['🎬 Creating your video...', '🎬 正在生成视频...', '🎬 동영상을 만드는 중...'],
  '🎞 アニメ画像を作成しています...': ['🎞 Creating your animated image...', '🎞 正在生成动图...', '🎞 애니메이션 이미지를 만드는 중...'],
  'このまま画面を閉じずにお待ちください。書き出しが終わると、自動で「シェア・保存」の画面に切り替わります！': ['Please keep this screen open. When the export finishes, the Share / Save screen opens automatically!', '请保持此画面不要关闭。导出完成后会自动切换到「分享・保存」画面！', '이 화면을 닫지 말고 기다려 주세요. 내보내기가 끝나면 자동으로 「공유・저장」 화면으로 바뀝니다!'],
  '映像と音声を合成しています...': ['Combining video and audio...', '正在合成视频和音频...', '영상과 음성을 합치는 중...'],
  '小さく表示': ['Minimize', '缩小显示', '작게 표시'],
  // v6.18.40: 削除モード
  '削除ON': ['Delete ON', '删除ON', '삭제 ON'],
  '削除OFF': ['Delete OFF', '删除OFF', '삭제 OFF'],
  '削除モードON（タップでOFF）': ['Delete mode ON (tap to turn off)', '删除模式ON（点按关闭）', '삭제 모드 ON (탭하여 끄기)'],
  '削除モードOFF（タップでON・削除ボタンが使えるようになります）': ['Delete mode OFF (tap to turn on and enable delete buttons)', '删除模式OFF（点按开启，删除按钮即可使用）', '삭제 모드 OFF (탭하여 켜면 삭제 버튼을 사용할 수 있습니다)'],
  'OFFにする': ['Turn off', '关闭', '끄기'],
  '削除モードON': ['Delete mode ON', '开启删除模式', '삭제 모드 ON'],
  '🔒 誤タップ防止のため削除はロック中です。削除モードをONにしてから押してください。': ['🔒 Deleting is locked to prevent accidental taps. Turn on delete mode, then tap again.', '🔒 为防止误触，删除已锁定。请开启删除模式后再点按。', '🔒 실수 방지를 위해 삭제가 잠겨 있습니다. 삭제 모드를 켠 뒤 다시 누르세요.'],
  '前のキーフレームへ': ['Previous keyframe', '上一个关键帧', '이전 키프레임으로'],
  '次のキーフレームへ': ['Next keyframe', '下一个关键帧', '다음 키프레임으로'],
  '選択中クリップのキーフレーム（現在位置の番号 / 総数）': ['Keyframes of the selected clip (number at playhead / total)', '所选片段的关键帧（当前位置序号 / 总数）', '선택한 클립의 키프레임 (현재 위치 번호 / 총수)'],
  '現在位置にキーフレームを打つ（既にあれば今の値で更新）': ['Add a keyframe at the playhead (updates it if one exists)', '在当前位置打关键帧（已存在则以当前值更新）', '현재 위치에 키프레임 찍기 (이미 있으면 현재 값으로 갱신)'],
  '現在位置のキーフレームを削除': ['Delete the keyframe at the playhead', '删除当前位置的关键帧', '현재 위치의 키프레임 삭제'],
  '複数選択(': ['Multi-Select (', '多选(', '다중 선택('],
  '1拍目盛': ['1-Beat Grid', '1拍刻度', '1박 눈금'],
  '1/16拍目盛': ['1/16-Beat Grid', '1/16拍刻度', '1/16박 눈금'],
  '1小節目盛': ['1-Bar Grid', '1小节刻度', '1마디 눈금'],
  'スポイト待機中 (#': ['Eyedropper Ready (#', '吸管待机中 (#', '스포이드 대기 중 (#'],
  ')：透明にしたい色をタップ': ['): Tap a color to make transparent', ')：点击要透明化的颜色', '): 투명하게 만들 색상을 탭하세요'],
  'プレビュー確認': ['Preview', '预览确认', '미리보기 확인'],
  '🎤 ボーカルOFF': ['🎤 Vocal OFF', '🎤 消除人声', '🎤 보컬 OFF'],
  '固定ページに紐付けられたプロジェクトZIPが設定されています。読み込みを実行すると、音源・画像・タイムラインが復元されます。': [
    'A project ZIP is linked to this page. Loading it will restore audio, images, and timeline.',
    '此页面已关联项目ZIP。执行加载后将恢复音源、图片和时间轴。',
    '이 페이지에 연결된 프로젝트 ZIP이 있습니다. 불러오기를 실행하면 음원·이미지·타임라인이 복원됩니다.',
  ],
  'iPhone Safariでは下の「共有」ボタン、または上の画像を長押しして「写真に追加」／「ファイルに保存」できます。': [
    'On iPhone Safari, tap Share below or long-press the image above to Save to Photos / Files.',
    '在 iPhone Safari 中，请点击下方“分享”，或长按上方图片选择“添加到照片”/“存储到文件”。',
    'iPhone Safari에서는 아래 공유 버튼을 누르거나 위 이미지를 길게 눌러 사진/파일에 저장할 수 있습니다.',
  ],

  // --- Inspector Tabs & Controls ---
  '時間・長さ': ['Time / Len', '时间/时长', '시간·길이'],
  '位置・KF': ['Pos / KF', '位置/关键帧', '위치·KF'],
  '繋ぎ・色調': ['FX / Color', '转场/调色', '전환·색조'],
  '入力先:': ['Target:', '输入轨:', '입력 대상:'],
  '一括差し替え': ['Batch Replace', '批量替换', '일괄 교체'],
  '切替タップ': ['Tap Switch', '点击切换', '전환 탭'],
  'ホールド発光': ['Hold Flash', '按住触发', '홀드 발광'],
  'タイムラインに追加': ['Add to Timeline', '添加到时间轴', '타임라인에 추가'],
  'タイムラインに配置': ['Place on Timeline', '放置到时间轴', '타임라인에 배치'],
  '選択中(': ['Selected (', '已选(', '선택 중('],
  'すべて (': ['All (', '全部 (', '전체 ('],
  'KF補間 (': ['KF Interp (', '关键帧插值 (', 'KF 보간 ('],
  '指定色の透明化 (': ['Color Key (', '指定色透明化 (', '지정색 투명화 ('],
  'グループ・一括前後移動 (': ['Group / Batch Shift (', '分组/批量平移 (', '그룹·일괄 이동 ('],
  'グループ整理': ['Manage Groups', '分组整理', '그룹 정리'],
  'グループ名:': ['Group Name:', '分组名:', '그룹명:'],
  '同刻一括選択': ['Select Same Time', '全选同时刻', '동시 일괄 선택'],
  '全文字Z最前面整理': ['Bring All Text Front', '全部文字置顶', '모든 텍스트 최전면 정리'],
  '全クリップ消去': ['Clear All Clips', '清空全部片段', '모든 클립 삭제'],
  '自動配置を実行': ['Run Auto-Fill', '执行自动排列', '자동 배치 실행'],
  'クイック自動音ハメ生成（': ['Quick Auto Beat-Sync (', '快速自动卡点生成（', '빠른 자동 비트 배치 ('],
  '図形・背景パターン追加（画像不要・': ['Add Procedural Shape (No Image · ', '添加图形/背景图案（无需图片·', '도형·배경 패턴 추가 (이미지 불필요·'],
  '図形・パターン設定（編集中）': ['Shape / Pattern Settings (Editing)', '图形/图案设置（编辑中）', '도형·패턴 설정 (편집 중)'],
  '既存クリップの素材まとめて差し替え（タイミング・KF・エフェクト維持）': [
    'Batch replace clip assets (keeps timing, KFs & FX)',
    '批量替换已有片段的素材（保留时间、关键帧与特效）',
    '기존 클립 에셋 일괄 교체 (타이밍·KF·효과 유지)',
  ],
  '差し替え元の素材（例: 猫）': ['Source Asset (e.g. Cat)', '替换源素材（例：猫）', '교체할 원본 에셋 (예: 고양이)'],
  '差し替え先の素材（例: 犬・10秒動画）': ['Target Asset (e.g. Dog / Video)', '目标素材（例：狗/10秒视频）', '교체 대상 에셋 (예: 강아지/10초 영상)'],
  '差し替え元を新ファイルで直接置換': ['Replace Source with New File', '用新文件直接替换源素材', '새 파일로 원본 직접 교체'],
  '件を一括差し替え': [' clips replaced', '项批量替换', '건 일괄 교체'],
  '既存を置換': ['Replace', '替换现有', '기존 교체'],
  '開始位置:': ['Start:', '开始位置:', '시작 위치:'],
  '長さ:': ['Length:', '时长:', '길이:'],
  '現在位置へ移動': ['Move to Now', '移至当前', '현재 위치로 이동'],
  '現在位置を開始に': ['Set Now as Start', '设为开始', '현재 위치를 시작으로'],
  '現在位置を終了に': ['Set Now as End', '设为结束', '현재 위치를 종료로'],
  '再生位置まで伸縮': ['Stretch to Playhead', '伸缩至播放头', '재생 위치까지 조절'],
  '◀ 前へずらす': ['◀ Shift Earlier', '◀ 提前', '◀ 앞으로 밀기'],
  '後ろへずらす ▶': ['Shift Later ▶', '延后 ▶', '뒤로 밀기 ▶'],
  '任意秒数シフト:': ['Custom Shift (s):', '自定义平移(秒):', '임의 초 이동:'],
  '位置/Z/傾きリセット': ['Reset Pos/Z/Skew', '重置位置/Z/倾斜', '위치/Z/기울기 초기화'],
  'KF削除': ['Del KF', '删关键帧', 'KF 삭제'],
  'Z-KF打刻': ['Add Z-KF', '打Z关键帧', 'Z-KF 찍기'],
  'Zプリセット:': ['Z Presets:', 'Z预设:', 'Z 프리셋:'],
  'Z位置 (優先度)': ['Z-Index (Order)', 'Z位置 (层级)', 'Z 위치 (우선순위)'],
  '最前面へ': ['Bring Front', '置顶', '맨 앞으로'],
  '最背面へ': ['Send Back', '置底', '맨 뒤로'],
  '↔ 左右反転': ['↔ Flip X', '↔ 水平翻转', '↔ 좌우 반전'],
  '↕ 上下反転': ['↕ Flip Y', '↕ 垂直翻转', '↕ 상하 반전'],
  '横倍率 (scaleX / 長体・平体)': ['Scale X (Stretch)', '横向缩放 (scaleX)', '가로 배율 (scaleX)'],
  '縦倍率 (scaleY / 長体・平体)': ['Scale Y (Stretch)', '纵向缩放 (scaleY)', '세로 배율 (scaleY)'],
  'クリッピングマスク': ['Clipping Mask', '裁剪蒙版', '클리핑 마스크'],
  '基準空間': ['Mask Space', '基准空间', '기준 공간'],
  '自分': ['Self', '自身', '자신'],
  '親固定': ['Parent Lock', '父级固定', '부모 고정'],
  '二等分角': ['Bisector', '二等分角', '이등분각'],
  '関節上カット': ['Joint Top Cut', '关节上方裁剪', '관절 상단 컷'],
  // v6.18.51: リグ組立スタジオの小窓プレビュー
  'タップで大きいプレビューへ戻る': ['Tap to go back to the large preview', '点击返回大预览', '탭하면 큰 미리보기로 돌아갑니다'],
  '小窓の大きさを切り替え': ['Change mini preview size', '切换小窗口大小', '작은 창 크기 전환'],
  '小窓を閉じる（上へ戻ると再表示）': ['Close mini preview (shows again when you scroll back up)', '关闭小窗口（回到上方时会再次显示）', '작은 창 닫기 (위로 돌아가면 다시 표시)'],
  // v6.18.50: 関節カット（親側 jointCut）の手動UI
  '関節カット（上腕・もも側）': ['Joint Cut (upper arm / thigh side)', '关节裁剪（上臂・大腿侧）', '관절 컷 (위팔·허벅지 쪽)'],
  '子パーツ': ['Child part', '子部件', '자식 파츠'],
  '重ね幅': ['Overlap', '重叠宽度', '겹침 폭'],
  '切り口ぼかし': ['Cut-edge feather', '切口羽化', '절단면 흐림'],
  '関節キャップ（ひじ外側の欠けを埋める）': ['Joint cap (fills the gap outside the elbow)', '关节帽（填补肘部外侧的缺口）', '관절 캡 (팔꿈치 바깥쪽 빈틈 메우기)'],
  'キャップの大きさ': ['Cap size', '关节帽大小', '캡 크기'],
  '子の二等分角マスク: あり': ['Child bisector mask: on', '子部件的二等分角遮罩：有', '자식 이등분각 마스크: 있음'],
  '子の二等分角マスク: なし（子パーツを選んで「関節上カット」を押してください）': [
    'Child bisector mask: none (select the child part and press "Joint Top Cut")',
    '子部件的二等分角遮罩：无（请选择子部件并按「关节上方裁剪」）',
    '자식 이등분각 마스크: 없음 (자식 파츠를 선택하고 「관절 상단 컷」을 누르세요)',
  ],
  'ONにすると、ひじ・ひざを曲げたときに、この絵の先が関節の外へはみ出さなくなります': [
    'When ON, the end of this part no longer sticks out past the joint when the elbow or knee bends',
    '开启后，弯曲肘部或膝盖时，此部件的末端不会伸出关节外',
    'ON으로 하면 팔꿈치·무릎을 굽힐 때 이 파츠 끝이 관절 밖으로 삐져나오지 않습니다',
  ],
  '角度°': ['Angle°', '角度°', '각도°'],
  '上%': ['Top%', '上%', '상%'],
  '下%': ['Bottom%', '下%', '하%'],
  '左%': ['Left%', '左%', '좌%'],
  '右%': ['Right%', '右%', '우%'],
  '反転': ['Invert', '反转', '반전'],
  '幅%': ['W%', '宽%', '폭%'],
  '高%': ['H%', '高%', '높이%'],
  '文字アニメーション': ['Text Animation', '文字动画', '텍스트 애니메이션'],
  'アニメ速度': ['Anim Speed', '动画速度', '애니 속도'],
  '文字サイズ': ['Font Size', '字号', '글자 크기'],
  '書体': ['Font', '字体', '서체'],
  '装飾スタイル': ['Style', '装饰样式', '장식 스타일'],
  '文字色:': ['Text Color:', '文字色:', '글자색:'],
  '強調/帯色:': ['Accent/Box:', '强调/底色:', '강조/배경색:'],
  '横書き': ['Horizontal', '横排', '가로쓰기'],
  '縦書き': ['Vertical', '竖排', '세로쓰기'],
  '横タイル': ['Tile X', '横向平铺', '가로 타일'],
  '縦タイル': ['Tile Y', '纵向平铺', '세로 타일'],
  '横流れ速度': ['Marquee Speed', '跑马灯速度', '가로 스크롤 속도'],
  '行交互反転': ['Alt Rows', '奇偶反向', '행 교차 반전'],
  '部分サイズ強弱:': ['Inline Size:', '局部字号:', '부분 크기 강약:'],
  '枠線太さ (strokeWidth / 0=標準)': ['Stroke Width (0=Auto)', '描边粗细 (0=默认)', '테두리 굵기 (0=기본)'],
  'エフェクトセット': ['Effect Set', '效果集', '효과 세트'],
  'なし（通常描画）': ['None (Normal)', '无（普通绘制）', '없음 (일반)'],
  '見つかりません': ['Not Found', '未找到', '찾을 수 없음'],
  'プロジェクト': ['Project', '项目', '프로젝트'],
  '組み込み': ['Built-in', '内置', '기본 제공'],
  'セットが見つからないため、セットなしで描画されます': ['Set not found; drawn without a set', '未找到效果集，将不应用效果绘制', '세트를 찾을 수 없어 세트 없이 그립니다'],
  'このクリップ種別に合わないエフェクトは飛ばされます:': ['Effects that do not apply to this clip kind are skipped:', '不适用于此剪辑类型的效果将被跳过:', '이 클립 종류에 맞지 않는 효과는 건너뜁니다:'],
  '名前付きの順序付きエフェクト列を1属性で適用します。プロジェクト定義は同名の組み込みより優先されます': ['Apply a named, ordered effect stack with one attribute. Project definitions override built-ins with the same name', '用一个属性应用具名的有序效果栈。项目定义优先于同名内置效果', '이름 있는 순서형 효과 스택을 속성 하나로 적용합니다. 프로젝트 정의가 같은 이름의 기본 제공보다 우선합니다'],
  'プロジェクト定義をJSONで編集': ['Edit Project Definitions as JSON', '以 JSON 编辑项目定义', '프로젝트 정의를 JSON으로 편집'],
  'プロジェクト定義を適用': ['Apply Project Definitions', '应用项目定义', '프로젝트 정의 적용'],
  '字間 (letterSpacing)': ['Letter Spacing', '字间距', '자간'],
  'エフェクトセット適用中はセット側の字間が優先されます。縁取り太さは上の枠線太さ（最大48px）です': ['While a set is applied, its letter spacing wins. Outline width is Stroke Width above (max 48px)', '应用效果集时以效果集的字间距为准。描边粗细见上方（最大48px）', '세트 적용 중에는 세트의 자간이 우선합니다. 테두리 굵기는 위 항목 (최대 48px)'],
  '自動折り返し幅 (maxWidth / 0=自動)': ['Wrap Width (0=Auto)', '自动换行宽 (0=自动)', '자동 줄바꿈 폭 (0=자동)'],
  '3D押し出しの厚み（側面色は下の「強調/帯色」を使用）': ['3D Extrude Depth (Uses Accent Color)', '3D立体厚度（侧面使用下方强调色）', '3D 입체 두께 (측면색은 아래 강조색 사용)'],
  'ゴシック太字': ['Bold Sans', '粗黑体', '고딕 굵게'],
  '丸ゴシック': ['Rounded', '圆体', '둥근 고딕'],
  '明朝シネマ': ['Cinema Serif', '电影宋体', '명조 시네마'],
  'デジタル等幅': ['Digital Mono', '数码等宽', '디지털 고정폭'],
  'ネオン発光': ['Neon Glow', '霓虹发光', '네온 발광'],
  '黒帯ボックス': ['Dark Banner', '黑底横幅', '검은 띠 박스'],
  'カラーバッジ': ['Color Badge', '彩色徽章', '컬러 배지'],
  '太縁取りのみ': ['Bold Outline', '粗描边', '굵은 외곽선'],
  'ドロップシャドウ': ['Drop Shadow', '投影', '드롭 섀도'],
  '完全フラット (無装飾)': ['Flat (Plain)', '纯平无装饰', '완전 플랫'],
  '立体押し出し 3D': ['3D Extrude', '3D立体字', '입체 3D'],
  '完全中抜き (線のみ)': ['Hollow (Outline Only)', '空心描边', '완전 속빈 글자'],
  '入口トランジション': ['Transition In', '入场转场', '입장 전환'],
  '演出:': ['Effect:', '转场:', '연출:'],
  '演出時間': ['Duration', '时长', '연출 시간'],
  '出口フェード': ['Fade Out', '淡出', '퇴장 페이드'],
  '合成モード': ['Blend Mode', '混合模式', '합성 모드'],
  'カラーフィルター（KF補間対応）': ['Color Filters (KF Interpolated)', '色彩滤镜（支持关键帧）', '컬러 필터 (KF 보간 지원)'],
  '明るさ': ['Brightness', '亮度', '밝기'],
  'コントラスト': ['Contrast', '对比度', '대비'],
  '彩度': ['Saturation', '饱和度', '채도'],
  '色相 / ぼかし': ['Hue / Blur', '色相 / 模糊', '색조 / 블러'],
  'RGB色収差 (ズレ)': ['RGB Split', 'RGB色散', 'RGB 색수차'],
  'グリッチ (横スライス)': ['Glitch (Slice)', '故障切片', '글리치 (가로 슬라이스)'],
  '波形歪み (うねり)': ['Wave Distort', '波浪扭曲', '파형 왜곡'],
  '波の周波数': ['Wave Freq', '波浪频率', '파형 주파수'],
  '単色シルエット化（KF補間対応）': ['Silhouette Tint (KF Supported)', '单色剪影化（支持关键帧）', '단색 실루엣화 (KF 보간 지원)'],
  'ピクセルフィルター（KF補間対応・iPhoneでも有効）': ['Pixel Filters (KF Interpolated, works on iPhone)', '像素滤镜（支持关键帧·iPhone可用）', '픽셀 필터 (KF 보간 지원·iPhone에서도 적용)'],
  'グレースケール': ['Grayscale', '灰度', '그레이스케일'],
  'セピア': ['Sepia', '棕褐色', '세피아'],
  '色反転': ['Invert', '反色', '색상 반전'],
  '色温度': ['Temperature', '色温', '색온도'],
  'ビネット（周辺減光）': ['Vignette', '暗角', '비네트 (주변 감광)'],
  'モザイク': ['Pixelate', '马赛克', '모자이크'],
  '発光（グロー）': ['Glow', '发光', '발광 (글로우)'],
  '階調（ポスタリゼーション）': ['Posterize', '色调分离', '포스터리제이션'],
  'フィルムグレイン': ['Film Grain', '胶片颗粒', '필름 그레인'],
  'すりガラス（背景ぼかし）': ['Frosted Glass (Backdrop Blur)', '磨砂玻璃（背景模糊）', '반투명 유리 (배경 블러)'],
  '背景のぼかし': ['Backdrop Blur', '背景模糊', '배경 블러'],
  '乳白ティント': ['Milky Tint', '乳白晕染', '유백색 틴트'],
  'クリップの背後に映っているものをぼかして、すりガラス風のパネルにします': ['Blurs whatever is behind the clip to make a frosted-glass panel', '将片段背后的内容模糊，做成磨砂玻璃面板', '클립 뒤에 비치는 것을 흐리게 해 반투명 유리 패널로 만듭니다'],
  '公式サンプル': ['Official Samples', '官方示例', '공식 샘플'],
  'バーミリオンハブの公式サンプルを開く（今の編集内容と置き換わります）': ['Open an official sample from the Vermilion Hub (replaces the current edit)', '打开 Vermilion Hub 的官方示例（将替换当前编辑内容）', 'Vermilion Hub의 공식 샘플 열기 (현재 편집 내용과 교체됩니다)'],
  '開いたサンプルの編集はこの端末に自動保存されます（ハブへは書き戻されません）': ['Edits to an opened sample are auto-saved on this device (never written back to the hub)', '打开的示例的编辑会自动保存到本设备（不会写回 Hub）', '연 샘플의 편집은 이 기기에 자동 저장됩니다 (허브로 되쓰지 않습니다)'],
  'ハブからサンプル一覧を取得しています…': ['Fetching the sample list from the hub…', '正在从 Hub 获取示例列表…', '허브에서 샘플 목록을 가져오는 중…'],
  'サンプル一覧を取得できませんでした': ['Could not fetch the sample list', '无法获取示例列表', '샘플 목록을 가져오지 못했습니다'],
  '再試行': ['Retry', '重试', '다시 시도'],
  'サンプルはまだ登録されていません': ['No samples are registered yet', '尚未注册示例', '아직 등록된 샘플이 없습니다'],
  'ハブの管理画面でプロジェクトに「公式サンプルとして公開」の印を付けると、ここに並びます': ['Flag a project as an official sample in the hub admin and it will appear here', '在 Hub 管理画面中为项目标记“作为官方示例公开”后，会显示在这里', '허브 관리 화면에서 프로젝트에 「공식 샘플로 공개」 표시를 하면 여기에 나타납니다'],
  '開く': ['Open', '打开', '열기'],
  '分割ZIPをまとめて開く': ['Open Split ZIPs Together', '合并打开分割ZIP', '분할 ZIP 한 번에 열기'],
  'AI共有用の時間分割パートを全部選ぶと、1つのプロジェクトとして開きます（今の編集内容と置き換わります）': ['Select all time-split parts from an AI-sharing split to open them as one project (replaces the current edit)', '选择AI共享用时间分割的全部片段后，作为一个项目打开（将替换当前编辑内容）', 'AI 공유용 시간 분할 파트를 모두 선택하면 하나의 프로젝트로 엽니다 (현재 편집 내용과 교체됩니다)'],
  '選ばれたファイルはそろっていません。このまま開くと、今の編集内容は連結結果と置き換わります。': ['The selected files are incomplete. Opening now replaces the current edit with the merged result.', '所选文件不完整。现在打开会将当前编辑内容替换为合并结果。', '선택한 파일이 모두 갖춰지지 않았습니다. 지금 열면 현재 편집 내용이 병합 결과로 교체됩니다.'],
  'パートが不足しています': ['Some parts are missing', '缺少部分片段', '파트가 부족합니다'],
  '開かないファイル': ['Files that will not be opened', '不会打开的文件', '열지 않는 파일'],
  '開くパート': ['Parts to open', '要打开的片段', '열 파트'],
  'ある分だけで開く': ['Open with what is available', '仅用现有部分打开', '있는 것만으로 열기'],
  'シルエット強度 (0%=元画像 / 100%=完全単色)': ['Silhouette Strength (0%=Orig / 100%=Solid)', '剪影强度 (0%=原图 / 100%=纯单色)', '실루엣 강도 (0%=원본 / 100%=완전 단색)'],
  '色調KF打刻': ['Add Color KF', '打调色关键帧', '색조 KF 찍기'],
  '不透明度 (透明度・KF補間対応)': ['Opacity (KF Interpolated)', '不透明度（支持关键帧）', '불투명도 (KF 보간 지원)'],
  '音圧バウンス連動': ['Audio Zoom React', '音压缩放联动', '음압 줌 연동'],
  '音圧フラッシュ連動': ['Audio Glow React', '音压发光联动', '음압 발광 연동'],
  '音圧グリッチ連動': ['Audio Glitch React', '音压故障联动', '음압 글리치 연동'],
  '音圧シェイク連動': ['Audio Shake React', '音压震动联动', '음압 흔들림 연동'],
  '色追加': ['Add Color', '添加颜色', '색상 추가'],
  '色誤差': ['Tolerance', '色容差', '색 오차'],
  '透明化強度': ['Key Strength', '透明强度', '투명화 강도'],
  'リセット': ['Reset', '重置', '초기화'],
  '全体収め': ['Contain', '完整适应', '전체 맞춤'],
  '画面一杯': ['Cover', '铺满画面', '화면 가득'],
  'ステージ背景カラー': ['Stage Background', '舞台背景色', '무대 배경 색상'],
  '書き出し設定 ＆ 指定範囲 / AI調整用出力': ['Export Settings & Range / AI Debug Output', '导出设置与指定范围 / AI审核输出', '내보내기 설정 & 범위 / AI 확인용 출력'],
  '容量・ビットレート制御': ['Size / Bitrate Control', '体积与码率控制', '용량·비트레이트 제어'],
  '目標サイズ(MB)': ['Target Size (MB)', '目标大小(MB)', '목표 크기(MB)'],
  '固定画質(Mbps)': ['Fixed Bitrate (Mbps)', '固定码率(Mbps)', '고정 화질(Mbps)'],
  '解像度: 自動(サイズ最適)': ['Res: Auto (Optimal)', '分辨率: 自动(最优)', '해상도: 자동(최적)'],
  'ZIP保存:WAV→AAC軽量化': ['ZIP Save: WAV→AAC', 'ZIP保存:WAV转AAC', 'ZIP 저장: WAV→AAC 경량화'],
  '静止画PNG': ['Snapshot PNG', '静帧PNG', '정지화면 PNG'],
  '書き出し小窓': ['Export Modal', '导出小窗', '내보내기 창'],
  'アニメーション画像書き出し': ['Export Animated Image', '导出动画图片', '애니메이션 이미지 내보내기'],
  '背景透過': ['Transparent BG', '透明背景', '배경 투명'],
  '通常: 12 FPS': ['Normal: 12 FPS', '普通: 12 FPS', '일반: 12 FPS'],
  '通常: 15 FPS': ['Normal: 15 FPS', '普通: 15 FPS', '일반: 15 FPS'],
  '通常: 24 FPS': ['Normal: 24 FPS', '普通: 24 FPS', '일반: 24 FPS'],
  '通常: 30 FPS (標準)': ['Normal: 30 FPS (Std)', '普通: 30 FPS (标准)', '일반: 30 FPS (표준)'],
  '通常: 60 FPS (滑らか)': ['Normal: 60 FPS (Smooth)', '普通: 60 FPS (流畅)', '일반: 60 FPS (부드러움)'],
  '軽量 2.5Mbps': ['Light 2.5Mbps', '轻量 2.5Mbps', '경량 2.5Mbps'],
  '標準 6.0Mbps': ['Standard 6.0Mbps', '标准 6.0Mbps', '표준 6.0Mbps'],
  '高画質 12.0Mbps': ['High 12.0Mbps', '高画质 12.0Mbps', '고화질 12.0Mbps'],
  '密度': ['Density', '密度', '밀도'],
  '密度:': ['Density:', '密度:', '밀도:'],
  '速度': ['Speed', '速度', '속도'],
  '速度:': ['Speed:', '速度:', '속도:'],
  '配置:': ['Fit:', '适配:', '배치:'],
  '配置先:': ['Lane:', '轨道:', '배치 대상:'],
  'ロック中': ['Locked', '已锁定', '잠금 중'],
  'クリップ音量（再生＆動画書き出し時にBGMへミックス）': ['Clip Volume (Mixed into BGM on play/export)', '片段音量（播放与导出时混入BGM）', '클립 볼륨 (재생 및 출력 시 BGM에 믹스)'],

  // --- Vocal Rec Studio & Vocal Mix Presets ---
  '🎤 歌って動画スタジオ': ['🎤 Vocal MV Studio', '🎤 录歌成片工作室', '🎤 노래 MV 스튜디오'],
  'ここから再生': ['Play from Here', '从这里播放', '여기서 재생'],
  '範囲を再生確認': ['Preview Section', '播放确认区间', '구간 재생 확인'],
  '停止': ['Stop', '停止', '정지'],
  '待機中': ['Standby', '待机中', '대기 중'],
  '🎤 歌の録音を開始': ['🎤 Start Vocal Recording', '🎤 开始录制人声', '🎤 보컬 녹음 시작'],
  '■ 録音を停止': ['■ Stop Recording', '■ 停止录音', '■ 녹음 정지'],
  '音声読込': ['Import Audio', '导入音频', '음성 불러오기'],
  '（伴奏の音漏れを防ぎ、歌声がクリアに録れます）。': [
    ' (Prevents BGM bleed for a clean vocal take).',
    '（可防止伴奏漏音，人声更清晰）。',
    ' (반주 새어나감을 막아 보컬이 깔끔하게 녹음됩니다).',
  ],
  'ワンタップ自動MIXプリセット（MIX知識不要）': ['1-Tap Auto MIX Presets (No MIX Skills Needed)', '一键自动混音预设（无需混音知识）', '원탭 자동 MIX 프리셋 (MIX 지식 불필요)'],
  '試聴中もリアルタイム変化': ['Live changes during preview', '试听时实时生效', '미리듣기 중 실시간 반영'],
  'カラオケ定番 (おすすめ)': ['Karaoke Classic (Rec.)', '卡拉OK经典 (推荐)', '노래방 정석 (추천)'],
  '低音ノイズ除去＋声量均一化＋抜け感UP＋心地よいエコー': [
    'Low-cut + leveler + vocal presence boost + warm echo',
    '低频降噪＋音量均衡＋通透感提升＋舒适混响',
    '저음 노이즈 제거 + 성량 균일화 + 선명도 UP + 기분 좋은 에코',
  ],
  'くっきりスタジオ': ['Crisp Studio', '清晰棚录', '선명한 스튜디오'],
  '芯のあるクリアな声に自動調整＋控えめルームリバーブ': [
    'Auto-balanced clear vocal + subtle room reverb',
    '自动调节清晰扎实人声＋克制房间混响',
    '단단하고 선명한 보컬 자동 보정 + 은은한 룸 리버브',
  ],
  'ライブ会場風': ['Live Hall', 'Live现场风', '라이브 공연장'],
  '広めのホールリバーブと温かみのある迫力サウンド': [
    'Spacious hall reverb with warm, powerful sound',
    '宽广厅堂混响与温暖饱满的现场质感',
    '넓은 홀 리버브와 따뜻하고 박력 있는 사운드',
  ],
  'ナチュラル (補正なし)': ['Natural (Raw)', '自然原声 (无修饰)', '내추럴 (보정 없음)'],
  'マイク録音そのままの音質（音量とタイミングだけ調整）': [
    'Raw microphone sound (volume & timing only)',
    '保留麦克风原始音质（仅调音量与延迟）',
    '마이크 녹음 원본 음질 (볼륨과 타이밍만 조절)',
  ],
  '録音済みボーカル (': ['Recorded Vocal (', '已录人声 (', '녹음된 보컬 ('],
  '▶ MIX試聴': ['▶ Preview MIX', '▶ 试听混音', '▶ MIX 미리듣기'],
  '▶ 範囲確認': ['▶ Check Range', '▶ 试听区间', '▶ 구간 확인'],
  'ダークシネマ': ['Dark Cinema', '暗黑影院', '다크 시네마'],
  'ネオンサイバー': ['Neon Cyber', '霓虹赛博', '네온 사이버'],
  'ウォームゴールド': ['Warm Gold', '暖金质感', '웜 골드'],
  'モノクロミニマル': ['Mono Minimal', '黑白极简', '모노크롬 미니멀'],
  'SNS / プロフィール': ['SNS / Profile', 'SNS / 个人简介', 'SNS / 프로필'],
  '見出し（小タイトル）': ['Heading (Subtitle)', '标题（小标题）', '제목 (소제목)'],
  'サブクレジット・一言紹介': ['Sub-credits / Short Bio', '副字幕 / 一句话简介', '서브 크레딧 / 한줄 소개'],
  '表示時間:': ['Duration:', '显示时长:', '표시 시간:'],
  '文字サイズ:': ['Font Size:', '字号:', '글자 크기:'],
  '文字数に合わせて秒数を自動調整': ['Auto-adjust duration to text length', '按字数自动调整显示秒数', '글자 수에 맞춰 초 자동 조절'],
  'スクロール確認': ['Preview Scroll', '预览滚动', '스크롤 확인'],
  'スクロール文章（エンドロール・プロフィール・解説など 最大20,000文字）': [
    'Scrolling Text (Credits, Bio, Notes — up to 20,000 chars)',
    '滚动长文（片尾字幕、简介、解说等，最多20,000字）',
    '스크롤 텍스트 (엔딩 크레딧·프로필·해설 등 최대 20,000자)',
  ],
  'リンクの自動QRコード化（URLを入れるとスマホで読み取れるQRコードを生成・最大2個）': [
    'Auto QR Code Links (Enter up to 2 URLs to generate scannable QR codes)',
    '链接自动生成二维码（输入URL自动生成手机可扫二维码，最多2个）',
    '링크 자동 QR코드 생성 (URL 입력 시 스마트폰용 QR코드 생성·최대 2개)',
  ],
  '書き出し内容の確認': ['Review Export Summary', '确认导出内容', '내보내기 내용 확인'],
  '書き出し完了:': ['Export Complete:', '导出完成:', '내보내기 완료:'],
  '伴奏ボーカルOFF:': ['BGM Vocal OFF:', '伴奏消人声:', '반주 보컬 OFF:'],
  '開始位置': ['Start Time', '开始位置', '시작 위치'],
  '終了位置': ['End Time', '结束位置', '종료 위치'],
  '[ 開始に設定': ['[ Set Start', '[ 设为开始', '[ 시작으로 설정'],
  '終了に設定 ]': ['Set End ]', '设为结束 ]', '종료로 설정 ]'],
  '助走再生:': ['Pre-roll:', '预走播放:', '예비 재생:'],
  '既存録音へ差し替え合成': ['Punch-in Over Existing', '覆盖合成到已有录音', '기존 녹음에 덮어쓰기 합성'],
  '切り出しフレーズから選択:': ['Pick Sliced Phrase:', '从切分乐句选择:', '분할 프레이즈에서 선택:'],

  // --- Pro MIX Studio ---
  'プロMIX保存・読込 (各種調整はJSON書き出し)': ['Pro MIX Save / Load (Settings exported as JSON)', '专业混音保存/加载（参数以JSON导出）', '프로 MIX 저장·불러오기 (설정은 JSON 출력)'],
  '調整JSON書出': ['Export Settings JSON', '导出调整JSON', '설정 JSON 출력'],
  '1. テイク＆簡易クリーニング (': ['1. Takes & Clean (', '1. 录音素材与简易清理 (', '1. 테이크 & 간편 클리닝 ('],
  '2. 切り出し＆タイミング使い回し (': ['2. Slice & Timing (', '2. 切分与时间轴复用 (', '2. 구간 분할 & 타이밍 재사용 ('],
  'ボーカルシーン素材（録音テイク一覧）': ['Vocal Takes (Recorded Clips)', '人声片段素材（录音列表）', '보컬 씬 소재 (녹음 테이크 목록)'],
  '🎤 新しく歌って追加': ['🎤 Record New Take', '🎤 新录一条人声', '🎤 새로 노래하여 추가'],
  'まだボーカルテイクが取り込まれていません。': ['No vocal takes imported yet.', '尚未导入任何人声录音。', '아직 가져온 보컬 테이크가 없습니다.'],
  '「歌って動画スタジオ」で録音した後に「＋ ボーカル素材として取込」を押すか、上のボタンから音声を追加してください。': [
    'Record in Vocal MV Studio and tap "+ Import as Vocal Take", or add an audio file above.',
    '请在“录歌成片工作室”录音后点击“+ 导入为人声素材”，或点击上方按钮添加音频。',
    '「노래 MV 스튜디오」에서 녹음 후 「+ 보컬 소재로 가져오기」를 누르거나 위 버튼으로 음성을 추가하세요.',
  ],
  '録音素材の簡易クリーニング（ノイズ・吹かれ・サ行軽減＆整音）': [
    'Quick Vocal Cleanup (Noise, Rumble, De-Ess & Level)',
    '录音素材简易清理（降噪·防喷·去齿音与音量均衡）',
    '녹음 소재 간편 클리닝 (노이즈·저음·치찰음 경감 & 정음)',
  ],
  'ノイズゲート（無音時の背景ノイズ除去）': ['Noise Gate (Remove Silence Background Noise)', '噪声门（去除静音背景噪音）', '노이즈 게이트 (무음 시 배경 노이즈 제거)'],
  'ローカット（吹かれ・空調の低音ノイズ除去）': ['Low Cut (Remove Pop / AC Rumble)', '低切滤波（去除喷麦与空调低频噪）', '로우컷 (파열음·공조 저음 노이즈 제거)'],
  'ディエッサー（サ行のキツい歯擦音軽減）': ['De-Esser (Soften Harsh S-Sounds)', '去齿音（减轻刺耳S音）', '디에서 (거친 치찰음 경감)'],
  '自動ノーマライズ（声量揃え）': ['Auto Normalize (Match Volume)', '自动标准化（统一音量）', '자동 노멀라이즈 (성량 맞춤)'],
  'テイク間の音量差を自動で均一化します': ['Automatically balances loudness across takes', '自动平衡不同录音之间的音量差', '테이크 간 볼륨 차이를 자동으로 균일화합니다'],
  '選択テイクにクリーニング適用': ['Apply Cleanup to Selected Take', '对选中录音应用清理', '선택 테이크에 클리닝 적용'],
  'テイクに一括クリーニング適用': [' takes batch cleanup', '条录音批量应用清理', '테이크 일괄 클리닝 적용'],
  '採用テイクを通し試聴': ['Preview Full Comp Mix', '通篇试听选用混音', '선택 테이크 전체 미리듣기'],
  '通し試聴を停止': ['Stop Full Preview', '停止通篇试听', '전체 미리듣기 정지'],
  '✨ クリーン済': ['✨ Cleaned', '✨ 已清理', '✨ 클리닝 완료'],
  'タイミング使い回し対応：': ['Reusable Timing:', '支持时间轴复用：', '타이밍 재사용 지원:'],
  'ここで設定した切り出しタイミングは': ['Slice timings set here are ', '此处设定的切分时间点将', '여기서 설정한 분할 타이밍은 '],
  'Take 1・Take 2・Take 3... 全テイクに自動で共通適用': ['automatically shared across Take 1, Take 2, Take 3...', '自动共通应用于 Take 1 / Take 2 / Take 3... 所有录音', 'Take 1·Take 2·Take 3... 모든 테이크에 자동 공통 적용'],
  '切り出しタイミングの保存・使い回しテンプレート': ['Save / Reuse Slice Timing Templates', '切分时间点保存与复用模板', '분할 타이밍 저장·재사용 템플릿'],
  'タイミングを保存': ['Save Timing', '保存时间点', '타이밍 저장'],
  '現在位置で切り出す': ['Split at Playhead', '在当前位置切分', '현재 위치에서 분할'],
  '切り出し区間一覧（再生＆境界の微調整）': ['Sliced Sections (Play & Fine-tune)', '切分区间列表（试听与边界微调）', '분할 구간 목록 (재생 & 경계 미세조정)'],
  '前と結合': ['Merge Prev', '与前合并', '이전과 병합'],
  '区間タイミング微調整': ['Fine-tune Section Timing', '区间时间微调', '구간 타이밍 미세조정'],
  '区間音量補正': ['Section Gain', '区间音量补偿', '구간 볼륨 보정'],
  'ピッチシフト（半音・尺維持）': ['Pitch Shift (Semitones, Keep Tempo)', '移调（半音·保持时长）', '피치 시프트 (반음·길이 유지)'],
  'ピッチ微調整（セント・音程ズレ補正）': ['Fine Pitch (Cents)', '音高微调（音分校正）', '피치 미세조정 (센트)'],
  '低い (-100c)': ['Lower (-100c)', '偏低 (-100c)', '낮게 (-100c)'],
  '高い (+100c)': ['Higher (+100c)', '偏高 (+100c)', '높게 (+100c)'],
  '0cに戻す': ['Reset 0c', '重置0c', '0c로 복원'],
  'ピッチ・補正を反映して試聴': ['Preview with Pitch & Gain', '应用移调与补偿试听', '피치·보정 반영 미리듣기'],
  '微調整時に自動で即試聴': ['Auto-preview on tweak', '微调时自动即时试听', '미세조정 시 자동 즉시 미리듣기'],
  'この区間の補正をリセット': ['Reset Section', '重置本区间補正', '이 구간 보정 초기화'],
  '🎛 ピッチ/音量補正': ['🎛 Pitch / Gain', '🎛 移调/音量', '🎛 피치/볼륨 보정'],
  '自動MIX反映': ['Apply Auto MIX', '应用自动混音', '자동 MIX 반영'],
  '先に「1. テイク＆簡易クリーニング」でボーカルテイクを追加してください。': [
    'Please add a vocal take in "1. Takes & Clean" first.',
    '请先在“1. 录音素材与简易清理”中添加人声录音。',
    '먼저 「1. 테이크 & 간편 클리닝」에서 보컬 테이크를 추가하세요.',
  ],
  '再生位置:': ['Playhead:', '播放位置:', '재생 위치:'],
  '開始:': ['Start:', '开始:', '시작:'],
  '終了:': ['End:', '结束:', '종료:'],
  '半音': ['st', '半音', '반음'],
  '等分': [' equal', '等分', '등분'],
  '全': ['All ', '全部', '전체 '],

  // --- v6.14.0: Direct Tap-to-Select, Preview Zoom & Top-Layer Modals ---
  '👆 タップ選択': ['👆 Tap Select', '👆 点击选择', '👆 탭 선택'],

  // --- v6.13.0: Native Fit Mode & Rig Auto-Fit Scale ---
  '原寸': ['Native', '原尺寸', '원본 크기'],
  '📐 画面フィット': ['📐 Auto-Fit', '📐 自动适配', '📐 화면 맞춤'],
  '📐 画面自動フィット': ['📐 Auto-Fit Stage', '📐 舞台自动适配', '📐 화면 자동 맞춤'],
  '🧩 子を原寸化': ['🧩 Native Parts', '🧩 子件原尺寸', '🧩 파츠 원본화'],
  '🧩 全パーツ原寸化': ['🧩 All Native Fit', '🧩 全部原尺寸', '🧩 전체 원본화'],
  '全体拡大率': ['Root Scale', '整体缩放', '전체 확대율'],
  '全体 Y 位置': ['Root Y', '整体 Y 位置', '전체 Y 위치'],

  // --- v6.12.0: Bone Skeleton Overlay & BPM Pose Auto-Loop ---
  '🦴 ボーン': ['🦴 Bones', '🦴 骨骼线', '🦴 본 표시'],
  '↺ ボーン姿勢リセット': ['↺ Reset Bones', '↺ 重置骨骼姿势', '↺ 본 자세 초기화'],
  '🔁 BPM自動ポーズループ:': ['🔁 BPM Pose Loop:', '🔁 BPM自动姿势循环:', '🔁 BPM 자동 포즈 루프:'],

  // --- v6.11.0: Bone Pose Presets & Collapsible Tree ---
  '+ 現在のポーズを保存': ['+ Save Pose', '+ 保存当前姿势', '+ 현재 포즈 저장'],
  '🕺 ポーズプリセット一括打刻（現在位置へ全ボーンKF同時打刻）': [
    '🕺 1-Tap Pose KF Stamp (Keyframe All Bones Here)',
    '🕺 一键姿势关键帧打点（在当前位置同步为全部骨骼打帧）',
    '🕺 포즈 프리셋 일괄 KF 찍기 (현재 위치에 전체 본 키프레임)',
  ],

  // --- v6.10.0: Multi-Level Rig Tree, Sub-Bones & PSD Folder-to-Bone ---
  '+ 子ボーン': ['+ Sub-Bone', '+ 子骨骼', '+ 자식 본'],
  '親ボーン:': ['Parent Bone:', '父骨骼:', '부모 본:'],
  'ボーン名:': ['Bone Name:', '骨骼名:', '본 이름:'],

  // --- v6.9.0: PSD Direct Import & Auto-Rig Conversion ---
  'PSD読込': ['Import PSD', '导入 PSD', 'PSD 불러오기'],
  'PSD解析中...': ['Parsing PSD...', '解析 PSD 中...', 'PSD 분석 중...'],

  // --- v6.8.0: Auto-Rig Setup Assistant & Quick Audio Bounce ---
  '⚡ 自動セットアップ': ['⚡ Auto-Setup', '⚡ 名称自动配置', '⚡ 이름 자동 세팅'],
  '🎵 音圧バウンス': ['🎵 Audio Bounce', '🎵 音压弹跳', '🎵 음압 바운스'],

  // --- v6.7.0: 2.5D Sway Test, Precision Nudge & Emotion Stamps ---
  '👁 瞬きテスト': ['👁 Blink Test', '👁 眨眼测试', '👁 깜빡임 테스트'],
  '■ 瞬き停止': ['■ Stop Blink', '■ 停止眨眼', '■ 깜빡임 정지'],
  '🧊 首振り2.5D': ['🧊 2.5D Sway', '🧊 2.5D 摇头', '🧊 2.5D 흔들기'],
  '■ 首振り停止': ['■ Stop Sway', '■ 停止摇头', '■ 흔들기 정지'],
  '✨ 感情スタンプ:': ['✨ Emotion Stamps:', '✨ 表情贴纸:', '✨ 감정 스탬프:'],
  '微調整:': ['Nudge:', '微调:', '미세조정:'],

  // --- v6.6.0: 2.5D Parallax Depth, Guide Grid & Rig Family Select ---
  '🔗 親子一括選択': ['🔗 Select Rig Family', '🔗 全选父子部件', '🔗 부모·자식 일괄 선택'],
  '🧊 2.5D 立体視差 (奥 -1.0 〜 手前 +1.0)': ['🧊 2.5D Parallax Depth (-1.0 Back ~ +1.0 Front)', '🧊 2.5D 立体视差 (后 -1.0 ~ 前 +1.0)', '🧊 2.5D 입체 시차 (뒤 -1.0 ~ 앞 +1.0)'],
  '⊞ ガイド': ['⊞ Grid', '⊞ 辅助线', '⊞ 가이드'],

  // --- v6.5.0: Auto-Eye Saccade, Blink/LipSync Tuning & Rig Set Duplicate ---
  '🎭 リグ一式複製': ['🎭 Clone Rig Set', '🎭 复制整套骨骼', '🎭 리그 일괄 복제'],
  '瞬き間隔:': ['Blink Interval:', '眨眼间隔:', '깜빡임 간격:'],
  '口パク感度:': ['LipSync Sens:', '口型灵敏度:', '립싱크 감도:'],
  '👀 瞳の自動視線 (キョロキョロ)': ['👀 Auto Eye Gaze (Saccade)', '👀 瞳孔自动视线移动', '👀 눈동자 자동 시선 이동'],
  '👀 瞳の自動視線': ['👀 Auto Eye Gaze', '👀 自动视线移动', '👀 자동 시선 이동'],
  '🎀 揺れモノ物理追従': ['🎀 Spring Physics', '🎀 物理惯性摇摆', '🎀 물리 추종 흔들림'],
  '視線可動幅:': ['Gaze Range:', '视线幅度:', '시선 이동폭:'],

  // --- v6.4.0: Spring Follow Physics, Mirror Duplicate & Sync Children Duration ---
  '🎀 揺れモノ物理追従 (髪・リボン)': ['🎀 Spring Physics Sway (Hair/Ribbon)', '🎀 物理惯性摇摆 (头发/丝带)', '🎀 흔들림 물리 추종 (머리카락·리본)'],
  '揺れ強さ:': ['Sway Power:', '摇摆强度:', '흔들림 강도:'],
  '↔ ミラー複製': ['↔ Mirror Copy', '↔ 镜像复制', '↔ 좌우 대칭 복제'],
  '📏 子パーツ尺を同期': ['📏 Sync Parts Len', '📏 同步子部件时长', '📏 자식 파츠 길이 동기화'],

  // --- v6.3.0: Rig Motion Presets & Expression Presets ---
  'BPM同期リグモーション (1タップKF生成)': ['BPM Rig Motion Presets (1-Tap KF)', 'BPM同步骨骼动作预设 (一键关键帧)', 'BPM 동기 리그 모션 프리셋 (원탭 KF)'],
  '🫁 呼吸': ['🫁 Breath', '🫁 呼吸', '🫁 호흡'],
  '🎵 ビート頷き': ['🎵 Beat Nod', '🎵 节拍点头', '🎵 비트 끄덕임'],
  '💃 リズム横揺れ': ['💃 Beat Sway', '💃 节奏摇摆', '💃 리듬 흔들림'],
  '☁ ふわふわ浮遊': ['☁ Float', '☁ 漂浮', '☁ 둥실 부유'],
  '😊 表情プリセット一括打刻（現在位置へ全パーツ同時切替）': [
    '😊 1-Tap Expression Stamp (Switch All Rig Parts Here)',
    '😊 一键表情打点（在当前位置同步切换全部部件）',
    '😊 표정 프리셋 일괄 찍기 (현재 위치에 전체 파츠 동시 전환)',
  ],
  '+ 現在の顔を保存': ['+ Save Face', '+ 保存当前表情', '+ 현재 얼굴 저장'],
  '表示画像:': ['Image:', '当前图片:', '표시 이미지:'],

  // --- v6.2.0: Pivot Anchor & Asset Group Swap Palette ---
  '回転軸 X (ピボット)': ['Pivot X', '旋转轴 X (锚点)', '회전축 X (피벗)'],
  '回転軸 Y (ピボット)': ['Pivot Y', '旋转轴 Y (锚点)', '회전축 Y (피벗)'],
  '差分画像切替 (1タップパレット＆打刻)': ['Asset Swaps (1-Tap Palette)', '差分图切换 (一键调色板)', '차분 이미지 전환 (원탭 팔레트)'],
  '全素材': ['All Assets', '全部素材', '전체 에셋'],

  // --- v6.1.0: Rig Assembly Studio (Fukuwarai) & Rig Pack ---
  'リグ組立': ['Rig Studio', '骨骼组装', '리그 조립'],
  'リグ組立スタジオ（福笑い）': ['Rig Assembly Studio', '角色骨骼组装工作室', '리그 조립 스튜디오'],
  'パーツをドラッグして顔を組み立て・Z順調整・キャラクターリグパック保存/読込': [
    'Drag parts to assemble faces, adjust Z-order, and save/load Character Rig Packs',
    '拖拽部件拼装五官、调整层级，支持角色骨骼包保存与加载',
    '파츠를 드래그해 얼굴을 조립하고 Z순서 조정 및 캐릭터 리그 팩 저장/불러오기',
  ],
  'リグパック読込': ['Load Rig Pack', '加载骨骼包', '리그 팩 불러오기'],
  'リグパック保存': ['Save Rig Pack', '保存骨骼包', '리그 팩 저장'],
  '親リグがありません': ['No Parent Rig yet', '暂无父骨骼', '부모 리그가 없습니다'],
  '瞬き・口パク 動作テスト': ['Blink & LipSync Test', '眨眼与口型动作测试', '깜빡임·립싱크 동작 테스트'],
  '👁 瞬きテスト再生': ['👁 Test Blink', '👁 测试眨眼', '👁 깜빡임 테스트'],
  '■ 瞬きテスト停止': ['■ Stop Test', '■ 停止测试', '■ 테스트 정지'],
  '👄 口パク音圧:': ['👄 LipSync Level:', '👄 口型音压:', '👄 립싱크 음압:'],
  'デッキから顔パーツを追加': ['Add Part from Deck', '从素材库添加部件', '덱에서 파츠 추가'],
  '+ パーツ追加': ['+ Add Part', '+ 添加部件', '+ 파츠 추가'],
  '相対 X': ['Rel X', '相对 X', '상대 X'],
  '相対 Y': ['Rel Y', '相对 Y', '상대 Y'],
  '👁 自動瞬き': ['👁 Auto-Blink', '👁 自动眨眼', '👁 자동 깜빡임'],
  '👄 音圧口パク': ['👄 Auto-LipSync', '👄 音压口型', '👄 음압 립싱크'],

  // --- v6.0.0: Parent Rig, Asset Swaps, Auto-Blink & Auto-LipSync ---
  '親子リグ階層 ＆ 差分切替 (v6.0)': ['Parent Rig & Asset Swaps (v6.0)', '父子骨骼层级与差分切换 (v6.0)', '부모 리그 계층 & 차분 전환 (v6.0)'],
  '+ 選択パーツの親リグ作成': ['+ Wrap in Parent Rig', '+ 为所选创建父骨骼', '+ 선택 파츠 부모 리그 생성'],
  '+ 新規親リグ作成': ['+ New Parent Rig', '+ 新建父骨骼', '+ 새 부모 리그 생성'],
  'リグ名:': ['Rig Name:', '骨骼名:', '리그 이름:'],
  '親クリップ (追従先):': ['Parent Clip:', '父级片段:', '부모 클립:'],
  'なし (ステージ基準)': ['None (Stage Root)', '无 (舞台基准)', '없음 (무대 기준)'],
  '差分画像切替 (タイムライン打刻)': ['Asset Swaps (Timeline)', '差分图切换 (时间轴打点)', '차분 이미지 전환 (타임라인)'],
  '+ 現在位置に打刻': ['+ Stamp Here', '+ 在当前打点', '+ 현재 위치에 찍기'],
  '👁 自動瞬き (Auto-Blink)': ['👁 Auto-Blink', '👁 自动眨眼 (Auto-Blink)', '👁 자동 깜빡임 (Auto-Blink)'],
  '半目 (省略可)': ['Half-Closed (Opt)', '半闭眼 (可选)', '반감은 눈 (선택)'],
  '閉じ目を選択': ['Select Closed Eye', '选择闭眼图', '감은 눈 선택'],
  '👄 音圧連動口パク (Auto-LipSync)': ['👄 Auto-LipSync (Audio)', '👄 音压自动口型 (LipSync)', '👄 음압 연동 립싱크 (LipSync)'],
  '半開き口 (省略可)': ['Half-Open Mouth (Opt)', '半张嘴 (可选)', '반열린 입 (선택)'],
  '開き口を選択': ['Select Open Mouth', '选择张嘴图', '열린 입 선택'],

  // --- Header & Global ---
  '仕様/履歴': ['Spec / Log', '规格/历史', '사양/이력'],
  '自動保存中...': ['Saving...', '自动保存中...', '자동 저장 중...'],
  // v6.20.25: ヘッダーのセッション記録（見張り）状態バッジ
  '記録中': ['Recording', '记录中', '기록 중'],
  '記録中: 読込中': ['Recording: loading', '记录中: 加载中', '기록 중: 불러오는 중'],
  '記録中: 反映済み': ['Recording: applied', '记录中: 已反映', '기록 중: 반영 완료'],
  '記録中: 安定': ['Recording: stable', '记录中: 稳定', '기록 중: 안정'],
  '記録中: 保存中': ['Recording: saving', '记录中: 保存中', '기록 중: 저장 중'],
  '記録中: 保存完了': ['Recording: saved', '记录中: 保存完成', '기록 중: 저장 완료'],
  '記録中: 保存失敗': ['Recording: save failed', '记录中: 保存失败', '기록 중: 저장 실패'],
  '記録中: 保存後 +80秒 完走': ['Recording: survived +80s after save (complete)', '记录中: 保存后 +80秒 完走', '기록 중: 저장 후 +80초 완주'],
  'セッション記録（見張り）の状態。保存後 +80秒 完走は、オートセーブ完了から80秒生き延びた証拠': ['Session watchdog status. "Survived +80s after save" proves the tab lived 80s past the completed auto-save', '会话记录（监视）的状态。保存后 +80秒 完走是自动保存完成后存活了80秒的证据', '세션 기록(감시) 상태. 저장 후 +80초 완주는 자동 저장 완료 후 80초 살아남았다는 증거'],
  // v7.0.2: センチネルバッジのタップで開く現セッション記録ビューア
  'セッション記録（現在のセッション）': ['Session record (current session)', '会话记录（当前会话）', '세션 기록(현재 세션)'],
  '現在のセッションの記録はありません（記録が無効か、まだ開始されていません）': ['There is no record for the current session (recording is off, or has not started yet)', '当前会话暂无记录（记录无效或尚未开始）', '현재 세션의 기록이 없습니다(기록이 꺼져 있거나 아직 시작되지 않음)'],
  // v7.0.3: 設定「センチネル常時表示」
  'センチネル常時表示': ['Sentinel always visible', '哨兵常驻显示', '센티넬 상시 표시'],
  'ONにすると、セッション記録（見張り）のバッジを常に表示します。OFFでは状態が変わったときだけ数秒表示します。この端末だけに記憶します': ['When ON, the session watchdog badge stays on screen at all times. When OFF, it appears for a few seconds only when its status changes. Remembered on this device only', '开启后，会话记录（监视）徽章将常驻显示。关闭时，仅在状态变化时显示几秒。仅保存在此设备', '켜면 세션 기록(감시) 배지가 항상 표시됩니다. 끄면 상태가 바뀔 때만 몇 초간 표시됩니다. 이 기기에만 저장됩니다'],
  '元に戻す (Ctrl+Z)': ['Undo (Ctrl+Z)', '撤销 (Ctrl+Z)', '실행 취소 (Ctrl+Z)'],
  'やり直し (Ctrl+Y)': ['Redo (Ctrl+Y)', '重做 (Ctrl+Y)', '다시 실행 (Ctrl+Y)'],
  '戻す': ['Undo', '撤销', '되돌리기'],
  '読込': ['Load', '加载', '불러오기'],
  '保存': ['Save', '保存', '저장'],
  '分割管理': ['Modular', '模块管理', '분할 관리'],
  'アセット管理': ['Assets', '素材管理', '에셋 관리'],
  '音ズレ調整': ['Timing', '节拍微调', '싱크 조정'],
  'タイミング調整': ['Timing Sync', '时间轴微调', '타이밍 조정'],
  '歌って動画': ['Vocal MV', '录歌成片', '노래 MV'],
  'プロMIX': ['Pro MIX', '专业混音', '프로 MIX'],
  'プロMIXスタジオ': ['Pro MIX Studio', '专业混音工作室', '프로 MIX 스튜디오'],
  'アニメ画像': ['Anim Img', '动图导出', '애니 이미지'],
  '動画出力': ['Export MP4', '导出视频', '영상 출력'],
  '動画書出': ['Export Video', '导出视频', '영상 내보내기'],
  'AIループ': ['AI Loop', 'AI循环', 'AI 루프'],
  'AIループ調整': ['AI Loop Editor', 'AI循环微调', 'AI 루프 조정'],
  'AIループ専用画面': ['AI Loop Mode', 'AI循环专用界面', 'AI 루프 전용 화면'],
  '小窓PV': ['Mini PV', '小窗预览', '미니 PV'],
  '全画面': ['Fullscreen', '全屏', '전체 화면'],
  '拡大確認': ['Expand', '放大预览', '확대 확인'],
  '閉じる': ['Close', '关闭', '닫기'],
  '✕ 閉じる': ['✕ Close', '✕ 关闭', '✕ 닫기'],
  'OK（閉じる）': ['OK (Close)', '确定（关闭）', '확인 (닫기)'],
  'キャンセル': ['Cancel', '取消', '취소'],
  '中止': ['Stop', '中止', '중지'],
  '書き出しを中止する': ['Cancel Export', '中止导出', '내보내기 중지'],
  'クリア': ['Clear', '清除', '지우기'],
  'コピー': ['Copy', '复制', '복사'],
  '貼付': ['Paste', '粘贴', '붙여넣기'],
  '削除': ['Delete', '删除', '삭제'],
  '複製': ['Duplicate', '复制', '복제'],
  '分割': ['Split', '分割', '분할'],
  '解除': ['Clear', '解除', '해제'],
  '全選択': ['Select All', '全选', '전체 선택'],
  '全解除': ['Deselect', '取消全选', '전체 해제'],
  '以降全選択': ['Select After', '全选之后', '이후 전체 선택'],
  'グループ化': ['Group', '编组', '그룹화'],
  '同刻一括': ['Same Time', '同时批量', '동시 일괄'],
  '作成': ['Create', '创建', '생성'],
  '編集': ['Edit', '编辑', '편집'],
  '共有': ['Share', '分享', '공유'],
  'ファイル保存': ['Save File', '保存文件', '파일 저장'],
  '共有シートで保存': ['Save via Share', '通过分享保存', '공유 시트로 저장'],
  '直接保存': ['Direct Save', '直接保存', '직접 저장'],
  'ログはまだありません': ['No logs yet', '暂无日志', '로그가 아직 없습니다'],
  'レンダリング準備中...': ['Preparing render...', '正在准备渲染...', '렌더링 준비 중...'],
  '書き出し完了': ['Export Complete', '导出完成', '내보내기 완료'],
  '書き出し中断': ['Export Cancelled', '导出已中断', '내보내기 중단'],
  '今すぐ復元': ['Restore Now', '立即恢复', '지금 복원'],
  '破棄': ['Discard', '丢弃', '삭제'],
  'あとで（キャンセル）': ['Later (Cancel)', '稍后（取消）', '나중에 (취소)'],
  'プロジェクトを読み込む': ['Load Project', '加载项目', '프로젝트 불러오기'],
  'このページのプロジェクトを読み込みますか？': ['Load the project for this page?', '要加载此页面的项目吗？', '이 페이지의 프로젝트를 불러올까요?'],
  '← WPへ戻る': ['← Back to WP', '← 返回 WP', '← WP로 돌아가기'],
  '画面タップでUI表示切替': ['Tap screen to toggle UI', '点击画面切换UI显示', '화면을 탭하여 UI 표시 전환'],
  '直前の状態に戻しました（Undo）': ['Reverted to previous state (Undo)', '已恢复到上一步状态（撤销）', '이전 상태로 되돌렸습니다 (실행 취소)'],

  // --- Transport & Timeline ---
  '再生 / 一時停止': ['Play / Pause', '播放 / 暂停', '재생 / 일시정지'],
  '先頭から再生': ['Play from Start', '从头播放', '처음부터 재생'],
  '▶ 本番再生': ['▶ Play Full', '▶ 完整播放', '▶ 전체 재생'],
  '▶ 本番(全層)再生': ['▶ Play All Layers', '▶ 完整(全层)播放', '▶ 전체 레이어 재생'],
  '▶ グループのみ再生': ['▶ Play Group Solo', '▶ 仅播放该组', '▶ 그룹만 재생'],
  '▶ 再生して確認': ['▶ Play & Check', '▶ 播放确认', '▶ 재생하여 확인'],
  '本番(全層)': ['Full (All)', '完整(全层)', '전체(모든 층)'],
  'グループのみ': ['Group Solo', '仅此组', '그룹만'],
  'シーンのみ': ['Scene Solo', '仅此场景', '씬만'],
  'ループ': ['Loop', '循环', '루프'],
  '区間ループ': ['Range Loop', '区间循环', '구간 루프'],
  'ループ再生': ['Loop Playback', '循环播放', '루프 재생'],
  '1/16吸着': ['1/16 Snap', '1/16吸附', '1/16 스냅'],
  '1拍目設定': ['Set Beat 1', '设第1拍', '1박자 설정'],
  'SNS枠': ['Safe Zone', '安全框', 'SNS 안전枠'],
  'ボーカルOFF': ['Vocal OFF', '消除人声', '보컬 OFF'],
  '頭出し': ['Cue Start', '定位开头', '처음으로'],
  '今へ': ['To Now', '到当前', '현재로'],
  'ロック': ['Lock', '锁定', '잠금'],
  '移動': ['Move', '移动', '이동'],
  '全体スライド': ['Slide All', '整体平移', '전체 슬라이드'],
  '左右伸び縮み': ['Trim L/R', '左右伸缩', '좌우 길이 조절'],
  '◀ 左伸縮': ['◀ Trim L', '◀ 左侧伸缩', '◀ 왼쪽 조절'],
  '右伸縮 ▶': ['Trim R ▶', '右侧伸缩 ▶', '오른쪽 조절 ▶'],
  '◀ 引く(-0.5s)': ['◀ -0.5s', '◀ 提前(-0.5s)', '◀ 당기기(-0.5s)'],
  '寄る(+0.5s) ▶': ['+0.5s ▶', '延后(+0.5s) ▶', '밀기(+0.5s) ▶'],
  '✥ 移動グリップ': ['✥ Drag Handle', '✥ 拖动手柄', '✥ 이동 핸들'],
  'レーン:': ['Lane:', '轨道:', '레인:'],
  '絞込:': ['Filter:', '筛选:', '필터:'],
  '配置先レーンがロックされています': ['Target lane is locked', '目标轨道已锁定', '대상 레인이 잠겨 있습니다'],
  'タイムライン上のクリップを選択してください': ['Select a clip on the timeline', '请在时间轴上选择一个片段', '타임라인에서 클립을 선택하세요'],

  // --- Deck / Add Media ---
  '音源': ['Audio', '音源', '음원'],
  'SE≤3s': ['SFX ≤3s', '音效≤3s', 'SE≤3s'],
  '画像': ['Image', '图片', '이미지'],
  '動画≤10s': ['Video ≤10s', '视频≤10s', '영상≤10s'],
  '+動画≤10s': ['+Video ≤10s', '+视频≤10s', '+영상≤10s'],
  '+SE音≤3s': ['+SFX ≤3s', '+音效≤3s', '+SE음≤3s'],
  '文字': ['Text', '文字', '텍스트'],
  '+文字': ['+Text', '+文字', '+텍스트'],
  '+画': ['+Img', '+图', '+이미지'],
  '+動': ['+Vid', '+视频', '+영상'],
  '+ パッド登録': ['+ Add to Pad', '+ 注册到面板', '+ 패드 등록'],
  '+大文字(1.4x)': ['+Big (1.4x)', '+大字(1.4x)', '+크게(1.4x)'],
  '+小文字(0.6x)': ['+Small (0.6x)', '+小字(0.6x)', '+작게(0.6x)'],
  '+ルビ': ['+Ruby', '+注音', '+루비'],

  // --- Inspector Tabs & Controls ---
  'パッド': ['Pads', '素材垫', '패드'],
  '変形・KF': ['Transform/KF', '变换/关键帧', '변형·KF'],
  '文字・図形': ['Text/Shape', '文字/图形', '텍스트·도형'],
  '色・透過': ['Color/Key', '调色/抠像', '색상·투명'],
  '音圧・切替': ['Audio/FX', '音压/转场', '음압·전환'],
  '生成・舞台': ['Stage/Out', '舞台/输出', '생성·무대'],
  'KF打刻': ['Add KF', '打关键帧', 'KF 찍기'],
  'X位置': ['Pos X', 'X 位置', 'X 위치'],
  'Y位置': ['Pos Y', 'Y 位置', 'Y 위치'],
  '拡大率': ['Scale', '缩放', '확대율'],
  '回転': ['Rotation', '旋转', '회전'],
  '不透明度': ['Opacity', '不透明度', '불투명도'],
  '傾きX (シアー横)': ['Skew X', '倾斜X (横向)', '기울기X (가로)'],
  '傾きY (シアー縦)': ['Skew Y', '倾斜Y (纵向)', '기울기Y (세로)'],
  '表示優先度 (Z-index)': ['Layer Order (Z-index)', '显示层级 (Z-index)', '표시 우선순위 (Z-index)'],
  '到達で切替': ['Step Switch', '到达切换', '도달 시 전환'],
  'リニア変化': ['Linear', '线性变化', '선형 변화'],
  '主色': ['Main Color', '主色', '주 색상'],
  '副色': ['Accent', '副色', '보조 색상'],
  '秒': ['s', '秒', '초'],
  '-1拍': ['-1 Beat', '-1拍', '-1박'],
  '+1拍': ['+1 Beat', '+1拍', '+1박'],
  '-1/4拍': ['-1/4 Beat', '-1/4拍', '-1/4박'],
  '+1/4拍': ['+1/4 Beat', '+1/4拍', '+1/4박'],
  '-1小節': ['-1 Bar', '-1小节', '-1마디'],
  '+1小節': ['+1 Bar', '+1小节', '+1마디'],
  '1/4拍': ['1/4 Beat', '1/4拍', '1/4박'],
  '1/2拍': ['1/2 Beat', '1/2拍', '1/2박'],
  '1拍': ['1 Beat', '1拍', '1박'],
  '2拍': ['2 Beats', '2拍', '2박'],
  '4拍': ['4 Beats', '4拍', '4박'],
  '1/2拍ごと（高速連打）': ['Every 1/2 beat (Fast)', '每1/2拍（高速连打）', '1/2박마다 (고속)'],
  '1拍ごと（4つ打ち）': ['Every 1 beat (4-on-floor)', '每1拍（四拍律动）', '1박마다 (4비트)'],
  '2拍ごと（標準）': ['Every 2 beats (Standard)', '每2拍（标准）', '2박마다 (표준)'],
  '4拍ごと（1小節）': ['Every 4 beats (1 bar)', '每4拍（1小节）', '4박마다 (1마디)'],
  'FX層 (200)': ['FX Layer (200)', '特效层 (200)', 'FX층 (200)'],

  // --- Renderer Labels (Text Anim, Shapes, Presets, Blend) ---
  'なし': ['None', '无', '없음'],
  'タイプライター': ['Typewriter', '打字机', '타자기'],
  '1文字ずつ弾む': ['Pop Chars', '逐字弹跳', '한 글자씩 통통'],
  'ウェーブ揺れ': ['Wave', '波浪摇摆', '웨이브 흔들림'],
  '全体バウンス': ['Bounce', '整体弹跳', '전체 바운스'],
  'ネオン点滅': ['Neon Blink', '霓虹闪烁', '네온 깜빡임'],
  'カラオケ色変化': ['Karaoke Fill', '卡拉OK变色', '노래방 색상 변화'],
  '字間収束': ['Tracking In', '字距收束', '자간 수렴'],
  '文字バラバラ整列': ['Char Scatter', '字符散开归位', '글자 흩어짐 정렬'],
  '文字ジッター揺らぎ': ['Char Jitter', '字符抖动', '글자 지터 흔들림'],
  'ランダム遅延出現': ['Random Delay', '随机延迟出现', '랜덤 지연 출현'],
  'Excl(反転)': ['Excl (Invert)', '排除(反色)', 'Excl(반전)'],
  '漆黒': ['Obsidian', '漆黑', '칠흑'],
  '深紅グラデ': ['Crimson Grad', '深红渐变', '심홍 그라데이션'],
  'サイバー藍': ['Cyber Blue', '赛博蓝', '사이버 블루'],
  'ネオン紫': ['Neon Violet', '霓虹紫', '네온 퍼플'],
  '純白': ['Pure White', '纯白', '순백'],
  '矩形・枠': ['Rect / Frame', '矩形/边框', '사각형·프레임'],
  '円・リング': ['Circle / Ring', '圆/圆环', '원·링'],
  '三角・V字': ['Triangle / V', '三角/V字', '삼각형·V자'],
  '斜線ストライプ': ['Diagonal Stripes', '斜线条纹', '사선 스트라이프'],
  'チェッカー柄': ['Checkerboard', '棋盘格', '체커보드'],
  '網点ドット': ['Halftone Dots', '网点波点', '하프톤 도트'],
  '集中線・放射': ['Speed Lines', '集中线/放射', '집중선·방사'],
  'HUDサイバー枠': ['Cyber HUD Frame', 'HUD赛博框', 'HUD 사이버 프레임'],
  '音圧波形リング': ['Audio Wave Ring', '音压波形环', '음압 파형 링'],

  // --- Export / Resolution / FPS ---
  'フル尺': ['Full Length', '全长', '전체 길이'],
  '指定範囲のみ': ['Sub-Range', '仅指定范围', '지정 범위만'],
  '指定範囲': ['Custom Range', '指定范围', '지정 범위'],
  '選択クリップ区間': ['Selected Clip', '选中片段区间', '선택 클립 구간'],
  '選択クリップ': ['Selected Clip', '选中片段', '선택 클립'],
  '開始(秒):': ['Start (s):', '开始(秒):', '시작(초):'],
  '〜 終了(秒):': ['~ End (s):', '~ 结束(秒):', '~ 종료(초):'],
  '〜 終了': ['~ End', '~ 结束', '~ 종료'],
  '現在位置→開始': ['Now → Start', '当前→开始', '현재 위치→시작'],
  '現在位置→終了': ['Now → End', '当前→结束', '현재 위치→종료'],
  '現在±15s': ['Now ±15s', '当前±15s', '현재±15s'],
  '現在から+30s': ['Now +30s', '当前+30s', '현재부터+30s'],
  '現在位置から5秒指定': ['5s from Now', '从当前起5秒', '현재 위치에서 5초 지정'],
  '自動高速 (WebCodecs)': ['Auto Fast (WebCodecs)', '自动高速 (WebCodecs)', '자동 고속 (WebCodecs)'],
  '互換リアルタイム': ['Compat Realtime', '兼容实时录制', '호환 실시간'],
  '互換リアルタイム録画': ['Compat Realtime Rec', '兼容实时录制', '호환 실시간 녹화'],
  '文字特化(背景省略)': ['Text Focus (No BG)', '文字特化(省背景)', '텍스트 특화(배경 생략)'],
  'AI用:文字特化(背景省略)': ['AI: Text Focus (No BG)', 'AI用:文字特化(省背景)', 'AI용:텍스트 특화(배경 생략)'],
  '目標10MB': ['Target 10MB', '目标10MB', '목표 10MB'],
  '目標25MB': ['Target 25MB', '目标25MB', '목표 25MB'],
  '目標50MB': ['Target 50MB', '目标50MB', '목표 50MB'],
  '目標100MB': ['Target 100MB', '目标100MB', '목표 100MB'],
  '固定6Mbps': ['Fixed 6Mbps', '固定6Mbps', '고정 6Mbps'],
  '固定12Mbps': ['Fixed 12Mbps', '固定12Mbps', '고정 12Mbps'],
  '180×320 (超軽量)': ['180×320 (Tiny)', '180×320 (超轻量)', '180×320 (초경량)'],
  '270×480 (軽量)': ['270×480 (Light)', '270×480 (轻量)', '270×480 (경량)'],
  '360×640 (標準・推奨)': ['360×640 (Recommended)', '360×640 (标准·推荐)', '360×640 (표준·추천)'],
  '360×640 (超軽量)': ['360×640 (Ultra Light)', '360×640 (超轻量)', '360×640 (초경량)'],
  '480×854 (高画質)': ['480×854 (High)', '480×854 (高画质)', '480×854 (고화질)'],
  '540×960 (軽量)': ['540×960 (Light)', '540×960 (轻量)', '540×960 (경량)'],
  '720×1280 (原寸HD)': ['720×1280 (Full HD)', '720×1280 (原尺寸HD)', '720×1280 (원본 HD)'],
  '5 FPS (コマ送り)': ['5 FPS (Step)', '5 FPS (逐帧)', '5 FPS (저속)'],
  '8 FPS (超軽量)': ['8 FPS (Tiny)', '8 FPS (超轻量)', '8 FPS (초경량)'],
  '10 FPS (軽量)': ['10 FPS (Light)', '10 FPS (轻量)', '10 FPS (경량)'],
  '12 FPS (推奨)': ['12 FPS (Rec.)', '12 FPS (推荐)', '12 FPS (추천)'],
  '15 FPS (滑らか)': ['15 FPS (Smooth)', '15 FPS (流畅)', '15 FPS (부드러움)'],
  '20 FPS (高滑らか)': ['20 FPS (Fluid)', '20 FPS (高流畅)', '20 FPS (매우 부드러움)'],
  '24 FPS (シネマ)': ['24 FPS (Cinema)', '24 FPS (电影感)', '24 FPS (시네마)'],
  '12fps (推奨)': ['12fps (Rec.)', '12fps (推荐)', '12fps (추천)'],
  '15fps (滑らか)': ['15fps (Smooth)', '15fps (流畅)', '15fps (부드러움)'],
  '24fps (高滑らか)': ['24fps (Fluid)', '24fps (高流畅)', '24fps (고부드러움)'],
  '画質: 高精細 720p (3.8Mbps・推奨)': ['Quality: HD 720p (3.8Mbps · Rec.)', '画质: 高清 720p (3.8Mbps·推荐)', '화질: 고화질 720p (3.8Mbps·추천)'],
  '画質: 最高画質 720p (6.5Mbps)': ['Quality: Ultra 720p (6.5Mbps)', '画质: 最高画质 720p (6.5Mbps)', '화질: 최고화질 720p (6.5Mbps)'],
  '画質: 標準 540p (1.8Mbps)': ['Quality: Medium 540p (1.8Mbps)', '画质: 标准 540p (1.8Mbps)', '화질: 표준 540p (1.8Mbps)'],
  '画質: 軽量 360p (750kbps)': ['Quality: Light 360p (750kbps)', '画质: 轻量 360p (750kbps)', '화질: 경량 360p (750kbps)'],

  // --- AI Loop Modal ---
  '✨シンプル': ['✨ Simple', '✨ 简洁模式', '✨ 심플'],
  '⚙アドバンス': ['⚙ Advanced', '⚙ 高级模式', '⚙ 고급'],
  '⚙ アドバンスへ': ['⚙ To Advanced', '⚙ 切换高级', '⚙ 고급으로'],
  '⚙ 細かい設定はアドバンスへ': ['⚙ Advanced settings', '⚙ 更多细项请进高级模式', '⚙ 세부 설정은 고급으로'],
  '① AIに説明文を送って始めよう': ['① Send Guide to AI to Start', '① 发送说明给AI开始协作', '① AI에게 설명문을 보내 시작하기'],
  'はじめてのAIに説明文をコピー': ['Copy Guide for New AI', '复制给新AI的入门说明', '처음 쓰는 AI용 설명문 복사'],
  'AI向け説明文をコピー': ['Copy AI Guide', '复制AI说明文', 'AI용 설명문 복사'],
  '.bhsコピー': ['Copy .bhs', '复制 .bhs', '.bhs 복사'],
  'AI用サンプルZIP保存': ['Save AI Sample ZIP', '保存AI示例ZIP', 'AI용 샘플 ZIP 저장'],
  '⬇ サンプルZIP保存': ['⬇ Save Sample ZIP', '⬇ 保存示例ZIP', '⬇ 샘플 ZIP 저장'],
  'AI確認用動画を書き出し': ['Export AI Review Video', '导出AI审核视频', 'AI 확인용 영상 내보내기'],
  'AIへ渡す定義データ（トークン削減）': ['Definition Data for AI (Low Token)', '传给AI的定义数据（省Token）', 'AI 전달용 정의 데이터 (토큰 절약)'],
  '全仕様コピー': ['Copy Full Spec', '复制全规格', '전체 사양 복사'],
  'project.json保存': ['Save project.json', '保存 project.json', 'project.json 저장'],
  'ZIP一式を保存': ['Save Full ZIP', '保存完整ZIP', '전체 ZIP 저장'],
  'AIの修正JSON / ZIPを即リロード＆自動書き出し': ['Hot-Reload AI JSON / ZIP & Auto Export', '即时加载AI修正JSON/ZIP并自动导出', 'AI 수정 JSON / ZIP 즉시 적용 및 자동 출력'],
  '.json / .zip読込': ['Load .json / .zip', '加载 .json / .zip', '.json / .zip 불러오기'],
  'JSONの定義を即リロード適用': ['Apply JSON Immediately', '立即应用JSON定义', 'JSON 정의 즉시 적용'],
  '✅ AIの返事を反映して次へ進む': ['✅ Apply AI Reply & Continue', '✅ 应用AI回复并继续', '✅ AI 답변 적용 후 다음으로'],
  '↺ やり直す (戻す)': ['↺ Undo', '↺ 撤销重来', '↺ 되돌리기'],
  'JSON(.txt)シェア': ['Share JSON (.txt)', '分享 JSON(.txt)', 'JSON(.txt) 공유'],
  '動画+JSON共有(試)': ['Share Video+JSON', '分享视频+JSON', '영상+JSON 공유'],
  'すべて': ['All', '全部', '전체'],
  '-- クリップグループを選択 --': ['-- Select Clip Group --', '-- 选择片段分组 --', '-- 클립 그룹 선택 --'],
  '-- シーングループを選択 --': ['-- Select Scene Group --', '-- 选择场景分组 --', '-- 씬 그룹 선택 --'],
  '選択時に開始/終了も自動セット': ['Auto-set start/end on select', '选择时自动设置起止时间', '선택 시 시작/종료 자동 설정'],
  '開始/終了へ反映': ['Apply to Range', '同步到起止时间', '시작/종료에 반영'],
  'この対象だけ小窓確認': ['Solo Mini Preview', '仅此项小窗预览', '이 대상만 미니 확인'],
  'ソロ確認解除': ['Exit Solo Preview', '取消单独预览', '솔로 확인 해제'],
  'AIからの返事（JSON / ZIP）をここに貼る': ['Paste AI Reply (JSON / ZIP) Here', '在此粘贴AI回复（JSON / ZIP）', 'AI 답변 (JSON / ZIP)을 여기에 붙여넣기'],

  // --- Animated Image Modal ---
  'アニメーション画像 書き出し': ['Export Animated Image', '导出动画图片', '애니메이션 이미지 내보내기'],
  '1. 出力形式': ['1. Output Format', '1. 输出格式', '1. 출력 형식'],
  '2. 書き出し範囲': ['2. Export Range', '2. 导出范围', '2. 내보내기 범위'],
  '解像度': ['Resolution', '分辨率', '해상도'],
  'フレームレート (FPS)': ['Frame Rate (FPS)', '帧率 (FPS)', '프레임 레이트 (FPS)'],
  '背景オプション': ['Background', '背景选项', '배경 옵션'],
  '背景を透過する': ['Transparent BG', '透明背景', '배경 투명화'],
  '無限ループ': ['Infinite Loop', '无限循环', '무한 루프'],
  '1回のみ再生': ['Play Once', '仅播放1次', '1회만 재생'],
  '3回ループ': ['Loop 3x', '循环3次', '3회 루프'],
  'GIF色数:': ['GIF Colors:', 'GIF色数:', 'GIF 색상 수:'],
  'ディザリング': ['Dithering', '抖动平滑', '디더링'],
  'WebP画質:': ['WebP Quality:', 'WebP画质:', 'WebP 화질:'],
  '全体設定へ戻す': ['Reset to Full', '恢复整体设置', '전체 설정으로 복원'],

  // --- Asset Manager & Modular Modal ---
  '✥ アセット選択': ['✥ Select Asset', '✥ 选择素材', '✥ 에셋 선택'],
  'アセット': ['Asset', '素材', '에셋'],
  '全グループ': ['All Groups', '全部分组', '전체 그룹'],
  '管理操作': ['Actions', '管理操作', '관리 작업'],
  '使用箇所だけ連続再生': ['Play Used Segments', '仅连续播放使用片段', '사용 구간만 연속 재생'],
  'メイン再生': ['Main Play', '主画面播放', '메인 재생'],
  'メイン画面で詳細編集': ['Edit on Main Stage', '在主画面详细编辑', '메인 화면에서 상세 편집'],
  '別ファイルで差し替え': ['Replace File', '替换为其他文件', '다른 파일로 교체'],
  '一括置換先:': ['Batch Replace:', '批量替换为:', '일괄 교체 대상:'],
  // v7.0.12: 使用箇所ごとの単独差し替え
  '差し替え': ['Swap', '替换', '교체'],
  'この箇所の置換先:': ['Replace This Spot With:', '此处替换为:', '이 구간 교체 대상:'],
  'この箇所だけ置換': ['Replace Only This Spot', '仅替换此处', '이 구간만 교체'],
  // v7.0.13: 単独差し替えの監査で見つかった日本語残り（title 属性）と、
  // 置換先が削除されていた場合の通知
  'この使用箇所だけ別の素材に差し替える': ['Swap only this usage to another asset', '仅将此处替换为其他素材', '이 구간만 다른 에셋으로 교체'],
  '置換先の素材が見つかりません。選び直してください': ['Replacement asset not found. Please choose again', '找不到替换目标素材，请重新选择', '교체 대상 에셋을 찾을 수 없습니다. 다시 선택해 주세요'],
  'このアセットのみ': ['This Asset Only', '仅此素材', '이 에셋만'],
  '所属アセットグループ（タップでON/OFF）:': ['Asset Groups (Tap to toggle):', '所属素材组（点击开关）:', '소속 에셋 그룹 (탭하여 ON/OFF):'],
  '条件に一致するアセットがありません': ['No matching assets found', '没有符合条件的素材', '조건에 일치하는 에셋이 없습니다'],
  'アセット選択小窓からアセットをタップしてください': ['Tap an asset from the selector panel', '请从素材选择窗点击一个素材', '에셋 선택 창에서 에셋을 탭하세요'],
  // --- v8.1.12 画像の中身の確認・未使用の判定 ---
  'このアセットは表情の切り替え（差分・まばたき・口パク）で使われています': ['This asset is used for expression changes (variants, blinking, lip sync)', '此素材用于表情切换（差分、眨眼、口型）', '이 에셋은 표정 전환(차분·깜빡임·립싱크)에 사용되고 있습니다'],
  '保存したファイルに、中身が消えた絵が入っています。前の保存ファイルは消さずに残してください。': ['The saved file contains images whose contents were lost. Please keep your previous save file.', '保存的文件中包含内容已丢失的图片。请保留之前的保存文件。', '저장한 파일에 내용이 사라진 이미지가 들어 있습니다. 이전 저장 파일을 지우지 말고 남겨 두세요.'],
  'このアセットは現在タイムライン上で使われていません（未使用）': ['This asset is not currently used on the timeline', '此素材当前未在时间轴上使用（未使用）', '이 에셋은 현재 타임라인에서 사용되지 않았습니다 (미사용)'],
  'このアセットはタイムラインでは使われていませんが、サムネイル作成で使われています': ['This asset is not used on the timeline, but it is used in thumbnail creation', '此素材未在时间轴上使用，但用于缩略图制作', '이 에셋은 타임라인에서는 사용되지 않지만 썸네일 제작에서 사용되고 있습니다'],
  'タイムラインとサムネイル作成のどちらでも使われていないアセットをまとめて削除': ['Delete all assets used neither on the timeline nor in thumbnail creation', '批量删除时间轴和缩略图制作中都未使用的素材', '타임라인과 썸네일 제작 모두에서 사용되지 않는 에셋을 일괄 삭제'],
  '分割セーブ / 分割ロード・アセットグループ管理': ['Modular Save / Load & Asset Groups', '模块分割保存/加载与素材组管理', '분할 저장 / 불러오기 및 에셋 그룹 관리'],
  '分割セーブ': ['Modular Save', '分割保存', '분할 저장'],
  '分割ロード / 入替': ['Modular Load', '分割加载/替换', '분할 불러오기 / 교체'],
  'グループ編集': ['Edit Groups', '分组编辑', '그룹 편집'],
  'シーングループ化': ['Create Scene', '创建场景组', '씬 그룹화'],
  'ソロ解除': ['Clear Solo', '取消单独', '솔로 해제'],
  'ZIP書出': ['Export ZIP', '导出ZIP', 'ZIP 내보내기'],
  '.json書出': ['Export .json', '导出.json', '.json 내보내기'],
  'AI確認書出': ['AI Export', 'AI审核导出', 'AI 확인 출력'],
  'AI確認': ['AI Check', 'AI审核', 'AI 확인'],
  'パックZIP書出': ['Export Pack ZIP', '导出素材包ZIP', '팩 ZIP 내보내기'],
  'パッチZIP': ['Patch ZIP', '补丁ZIP', '패치 ZIP'],
  'パック名:': ['Pack Name:', '素材包名:', '팩 이름:'],
  '画面端に最小化': ['Minimize to Edge', '最小化到边缘', '화면 가장자리로 최소화'],

  // --- Spec & History Modal ---
  'VERMILION STUDIO ガイド・更新履歴・AI全仕様': ['VERMILION STUDIO Guide · Changelog · AI Spec', 'VERMILION STUDIO 指南·更新历史·AI全规格', 'VERMILION STUDIO 가이드·업데이트 이력·AI 전체 사양'],
  'AI向け全仕様コピー': ['Copy AI Full Spec', '复制AI全规格', 'AI용 전체 사양 복사'],
  'AI向け全仕様をコピーする →': ['Copy AI Full Spec →', '复制AI全规格 →', 'AI용 전체 사양 복사하기 →'],
  '過去のバージョンアップ履歴を見る →': ['View Version History →', '查看历史更新记录 →', '과거 업데이트 이력 보기 →'],
  '次のバージョンまで初回ポップアップを表示しない': ['Do not show again until next version', '在下个版本前不再自动弹出', '다음 버전까지 시작 팝업 표시 안 함'],
  '現在の音源・素材ID一覧も付与': ['Include current audio & asset IDs', '附带当前音源和素材ID列表', '현재 음원·에셋 ID 목록도 포함'],
  '.md保存': ['Save .md', '保存 .md', '.md 저장'],
  'AIにそのまま貼り付けて使える全仕様プロンプト': ['Full spec prompt ready to paste into AI', '可直接粘贴给AI使用的全规格提示词', 'AI에 그대로 붙여넣어 쓰는 전체 사양 프롬프트'],

  // --- Vocal Rec & Pro MIX ---
  '1. 歌って録音＆自動MIX': ['1. Record & Auto MIX', '1. 演唱录音与自动混音', '1. 노래 녹음 & 자동 MIX'],
  '2. 最初・最後の情報 / QR / 長文': ['2. Intro / Outro / QR', '2. 片头/片尾信息与二维码', '2. 인트로·아웃트로 / QR'],
  '3. 動画に書き出し': ['3. Export Video', '3. 导出视频', '3. 영상 내보내기'],
  '3. 聞き比べ・採用＆ピッチシフト': ['3. Compare, Pick & Pitch', '3. 试听对比·选用与移调', '3. 비교 청취·채택 & 피치 시프트'],
  'フル録音 (最初から)': ['Full Rec (From Start)', '全程录音（从头）', '전체 녹음 (처음부터)'],
  '✂ 区間だけ録音': ['✂ Rec Section Only', '✂ 仅录区间', '✂ 구간만 녹음'],
  '全編試聴': ['Preview Full', '全程试听', '전체 미리듣기'],
  '動画を保存': ['Save Video', '保存视频', '영상 저장'],
  'マイク入力レベル': ['Mic Input Level', '麦克风输入电平', '마이크 입력 레벨'],
  'イヤホン装着をおすすめします': ['Headphones recommended', '建议佩戴耳机', '이어폰 착용을 권장합니다'],
  '3秒カウントダウン': ['3s Countdown', '3秒倒计时', '3초 카운트다운'],
  'まもなく録音開始...': ['Recording starting soon...', '即将开始录音...', '곧 녹음이 시작됩니다...'],
  '伴奏ボーカルOFF (カラオケ)': ['BGM Vocal OFF (Karaoke)', '伴奏消人声（卡拉OK）', '반주 보컬 OFF (노래방)'],
  '伴奏ボーカルOFF': ['BGM Vocal OFF', '伴奏消人声', '반주 보컬 OFF'],
  '伴奏付き': ['With BGM', '带伴奏', '반주 포함'],
  '声の大きさ (ボーカル音量)': ['Vocal Volume', '人声音量', '보컬 볼륨'],
  '伴奏の大きさ (BGM音量)': ['BGM Volume', '伴奏音量', '반주 볼륨'],
  'エコー / リバーブの深さ': ['Echo / Reverb Depth', '混响深度', '에코 / 리버브 깊이'],
  '声のタイミング補正 (マイク遅延ズレ修正)': ['Vocal Latency Compensation', '人声延迟校正', '보컬 타이밍 보정 (마이크 지연)'],
  '0msに戻す': ['Reset 0ms', '重置0ms', '0ms로 복원'],
  '← 声を早く (-300ms)': ['← Earlier (-300ms)', '← 人声提前 (-300ms)', '← 보컬 빠르게 (-300ms)'],
  '声を遅く (+300ms) →': ['Later (+300ms) →', '人声延后 (+300ms) →', '보컬 느리게 (+300ms) →'],
  '動画の最初 (イントロ)': ['Video Intro', '视频片头 (Intro)', '영상 시작 (인트로)'],
  '動画の最後 (アウトロ)': ['Video Outro', '视频片尾 (Outro)', '영상 끝 (아웃트로)'],
  '本編 (MV＋歌)': ['Main (MV + Vocal)', '正片（MV+演唱）', '본편 (MV+노래)'],
  '合計動画時間': ['Total Duration', '视频总时长', '총 영상 시간'],
  '歌った人の名前': ['Singer Name', '演唱者名称', '노래한 사람 이름'],
  'テーマ:': ['Theme:', '主题:', '테마:'],
  '■ 試聴停止': ['■ Stop Preview', '■ 停止试听', '■ 미리듣기 정지'],
  '+録音追加': ['+Add Take', '+新增录音', '+녹음 추가'],
  '+ 音声からテイク追加': ['+ Import Audio Take', '+ 从音频导入素材', '+ 오디오에서 테이크 추가'],
  'ZIP保存': ['Save ZIP', '保存ZIP', 'ZIP 저장'],
  'ZIP / JSON読込': ['Load ZIP / JSON', '加载 ZIP / JSON', 'ZIP / JSON 불러오기'],
  '✨ おすすめ値に戻す': ['✨ Reset Recommended', '✨ 恢复推荐值', '✨ 추천값으로 복원'],
  '原音に戻す': ['Reset Original', '恢复原声', '원음으로 복원'],
  '区間録音': ['Rec Section', '区间录音', '구간 녹음'],
  '区間録り直し': ['Re-record Section', '重录区间', '구간 재녹음'],
  '無音から自動切り出し': ['Auto-Split by Silence', '按静音自动切分', '무음 기준 자동 분할'],
  '分割をリセット': ['Reset Splits', '重置切分', '분할 초기화'],
  '採用ミックスを確定して動画書出へ反映': ['Apply Mix to Video Export', '确认混音并应用到视频导出', '선택 믹스 확정 및 영상 출력 반영'],
  '複数まとめて選べます。画像は長辺1280pxを超えると縮小されます。': ['You can choose several at once. Images longer than 1280px on the long side are scaled down.', '可一次选择多个。图片长边超过 1280px 会被缩小。', '여러 개를 한꺼번에 고를 수 있습니다. 이미지는 긴 변이 1280px를 넘으면 축소됩니다.'],
  '影を軽量': ['light shadows', '轻量阴影', '그림자 경량'],
  '影をCPUで': ['shadows on CPU', '阴影用 CPU', '그림자 CPU'],
  'ぼかしWebGL': ['WebGL blur', 'WebGL 模糊', 'WebGL 흐림'],
  'このブラウザはワーカーでの描画（OffscreenCanvas）に未対応': ['this browser does not support drawing in workers (OffscreenCanvas)', '此浏览器不支持在 Worker 中绘制（OffscreenCanvas）', '이 브라우저는 워커에서의 그리기(OffscreenCanvas)를 지원하지 않음'],
  'iPhone・iPadでは並列の方が遅いため使わない': ['not used on iPhone/iPad because parallel is slower there', 'iPhone・iPad 上并行反而更慢，因此不使用', 'iPhone・iPad에서는 병렬이 더 느려서 사용하지 않음'],
  '動画素材を使っている': ['the project uses video assets', '使用了视频素材', '동영상 소재를 사용 중'],
  '本編のフレームがない': ['no main-section frames', '没有正片帧', '본편 프레임이 없음'],
  '並列描画の確認が時間切れ': ['parallel rendering check timed out', '并行绘制确认超时', '병렬 렌더링 확인 시간 초과'],
  '影の作業をGPUで描いた場合と比べる': ['Compare with shadow work drawn on the GPU', '与用 GPU 绘制阴影处理的情况比较', '그림자 작업을 GPU로 그린 경우와 비교'],
  '影の作業をGPUで（比較）': ['Shadow work on GPU (comparison)', '阴影处理用 GPU（比较）', '그림자 작업을 GPU로 (비교)'],
  '影をGPUで': ['shadows on GPU', '阴影用 GPU', '그림자 GPU'],
  // --- v6.18.33: i18n catch-up for v6.17〜6.18 (settings, asset add, load/save menus, export progress, benchmark, debug) ---
  // --- v6.20.33: hover header menu handle ---
  'メニュー': ['Menu', '菜单', '메뉴'],
  'ヘッダーメニュー': ['Header menu', '顶部菜单', '헤더 메뉴'],
  // --- v6.20.35: playback blocked while a load / restore settles ---
  '読み込み中は再生できません': [
    'Playback is unavailable while loading',
    '加载中无法播放',
    '불러오는 중에는 재생할 수 없습니다',
  ],
  // --- v6.20.37: stills view held back while a load settles ---
  '読み込み中はサムネイル作成を開けません': [
    'Thumbnail creator is unavailable while loading',
    '加载中无法打开缩略图创建',
    '불러오는 중에는 썸네일 만들기를 열 수 없습니다',
  ],
  '読み込み中は書き出しできません': [
    'Export is unavailable while loading',
    '加载中无法导出',
    '불러오는 중에는 내보낼 수 없습니다',
  ],
  // --- v6.20.36: still image (thumbnail / wallpaper) creator ---
  'サムネイル作成': ['Create thumbnail', '创建缩略图', '썸네일 만들기'],
  // --- v6.20.39: references (bundled documents / images) ---
  'リファレンス': ['References', '参考资料', '레퍼런스'],
  '📚 リファレンス': ['📚 References', '📚 参考资料', '📚 레퍼런스'],
  'テキストを貼り付け': ['Paste text', '粘贴文本', '텍스트 붙여넣기'],
  'ファイル名（例: 歌詞メモ.md）': ['File name (e.g. lyrics.md)', '文件名（例：歌词备忘.md）', '파일 이름 (예: 가사메모.md)'],
  'ここにテキストを貼り付け': ['Paste text here', '在此粘贴文本', '여기에 텍스트를 붙여넣으세요'],
  'この内容で追加': ['Add this text', '添加此内容', '이 내용으로 추가'],
  'ファイルとして保存': ['Save as file', '保存为文件', '파일로 저장'],
  '画像': ['Image', '图片', '이미지'],
  '左の一覧からリファレンスを選んでください。': ['Select a reference from the list on the left.', '从左侧列表选择一个参考资料。', '왼쪽 목록에서 레퍼런스를 선택하세요.'],
  'まだリファレンスがありません。楽曲情報・歌詞メモ・キャラクターのリファレンスシート（Markdown / テキスト / 画像）をプロジェクトに同梱できます。同梱した資料はプロジェクトZIPとオートセーブに保存され、AI向けの仕様コピーにも一覧が載ります。': ['No references yet. You can bundle song info, lyric notes and character reference sheets (Markdown / text / images) into the project. Bundled items are saved in the project ZIP and auto-save, and are listed in the AI spec copy.', '还没有参考资料。可以将歌曲信息、歌词备忘、角色参考表（Markdown / 文本 / 图片）打包进项目。打包的资料会保存在项目ZIP和自动保存中，并列入AI规范副本。', '아직 레퍼런스가 없습니다. 곡 정보·가사 메모·캐릭터 레퍼런스 시트(Markdown / 텍스트 / 이미지)를 프로젝트에 함께 넣을 수 있습니다. 넣은 자료는 프로젝트 ZIP과 자동저장에 저장되고 AI용 사양 복사에도 목록이 실립니다.'],
  '編集欄で直して「保存」を押すと反映されます（プレビューは Markdown 簡易表示）': ['Edit in the editor and press "Save" to apply (preview is a simple Markdown view)', '在编辑框修改后按「保存」应用（预览为简易 Markdown 显示）', '편집란에서 고치고 「저장」을 누르면 반영됩니다 (미리보기는 Markdown 간이 표시)'],
  'テキストリファレンスを追加しました': ['Text reference added', '已添加文本参考资料', '텍스트 레퍼런스를 추가했습니다'],
  '貼り付けで追加できるのはテキスト（.md / .txt）だけです': ['Only text (.md / .txt) can be added by pasting', '粘贴只能添加文本（.md / .txt)', '붙여넣기로 추가할 수 있는 것은 텍스트(.md / .txt)뿐입니다'],
  'サイズ上限を超えています': ['Exceeds the size limit', '超过大小上限', '크기 상한을 초과했습니다'],
  'リファレンスの件数または総量が上限を超えたため、一部を読み込めませんでした': ['Some references could not be loaded because the count or total size limit was exceeded', '因参考资料件数或总量超过上限，部分未能加载', '레퍼런스 건수 또는 총량이 상한을 초과해 일부를 불러오지 못했습니다'],
  'リファレンスの件数または総量が上限を超えたため、一部を取り込めませんでした': ['Some references could not be imported because the count or total size limit was exceeded', '因参考资料件数或总量超过上限，部分未能导入', '레퍼런스 건수 또는 총량이 상한을 초과해 일부를 가져오지 못했습니다'],
  // --- v7.0.1: references load guard / invalid references field ---
  '読み込み中はリファレンスを開けません': [
    'References are unavailable while loading',
    '加载中无法打开参考资料',
    '불러오는 중에는 레퍼런스를 열 수 없습니다',
  ],
  'references が配列ではないため無視しました': [
    'Ignored "references" because it is not an array',
    '因 references 不是数组而忽略',
    'references가 배열이 아니어서 무시했습니다',
  ],
  'references が配列ではないため無視しました（既存のリファレンスを保持）': [
    'Ignored "references" because it is not an array (existing references kept)',
    '因 references 不是数组而忽略（保留现有参考资料）',
    'references가 배열이 아니어서 무시했습니다 (기존 레퍼런스 유지)',
  ],
  // --- v7.0.19: patch stills field guards ---
  'stills が配列ではないため無視しました（既存の静止画を保持）': [
    'Ignored "stills" because it is not an array (existing stills kept)',
    '因 stills 不是数组而忽略（保留现有静止画）',
    'stills가 배열이 아니어서 무시했습니다 (기존 정지 이미지 유지)',
  ],
  'stillsMode の値が不正なため、stills は全置換として扱いました': [
    'Invalid stillsMode value; "stills" was applied as a full replacement',
    'stillsMode 的值无效，已将 stills 作为整体替换处理',
    'stillsMode 값이 올바르지 않아 stills를 전체 교체로 처리했습니다',
  ],
  '🖼 サムネイル作成': ['🖼 Create thumbnail', '🖼 创建缩略图', '🖼 썸네일 만들기'],
  '＋ 新規': ['＋ New', '＋ 新建', '＋ 새로 만들기'],
  'まだ静止画がありません。「＋ 新規」から作れます。': ['No stills yet. Create one from "＋ New".', '还没有静止画。从「＋ 新建」创建。', '아직 정지 이미지가 없습니다. 「＋ 새로 만들기」에서 만들 수 있습니다.'],
  '静止画がありません。「＋ 新規」から作成してください。': ['No stills. Create one from "＋ New".', '没有静止画。从「＋ 新建」创建。', '정지 이미지가 없습니다. 「＋ 새로 만들기」에서 만드세요.'],
  '名前': ['Name', '名称', '이름'],
  'キャンバスサイズ': ['Canvas size', '画布尺寸', '캔버스 크기'],
  'YouTubeサムネイル': ['YouTube thumbnail', 'YouTube缩略图', 'YouTube 썸네일'],
  'X投稿': ['X post', 'X帖子', 'X 게시물'],
  '縦': ['Vertical', '竖版', '세로'],
  '正方形': ['Square', '正方形', '정사각형'],
  'PC壁紙': ['PC wallpaper', '电脑壁纸', 'PC 배경화면'],
  'スマホ壁紙': ['Phone wallpaper', '手机壁纸', '스마트폰 배경화면'],
  '適用': ['Apply', '应用', '적용'],
  '背景': ['Background', '背景', '배경'],
  '種類': ['Type', '类型', '종류'],
  '単色': ['Solid color', '纯色', '단색'],
  'グラデーション': ['Gradient', '渐变', '그라데이션'],
  '色': ['Color', '颜色', '색상'],
  '色2': ['Color 2', '颜色2', '색상 2'],
  '角度': ['Angle', '角度', '각도'],
  '画像を選ぶ': ['Choose image', '选择图片', '이미지 선택'],
  '未選択': ['Not selected', '未选择', '선택 안 됨'],
  '（素材が見つかりません）': ['(asset not found)', '（找不到素材）', '(소재를 찾을 수 없음)'],
  'レイヤーを追加': ['Add layer', '添加图层', '레이어 추가'],
  'コマ枠': ['Panel frame', '漫画框', '컷 프레임'],
  '図形': ['Shape', '图形', '도형'],
  '図形（矩形）': ['Shape (rectangle)', '图形（矩形）', '도형 (사각형)'],
  '図形（楕円）': ['Shape (ellipse)', '图形（椭圆）', '도형 (타원)'],
  'レイヤー（上が前面）': ['Layers (top = front)', '图层（上方在前）', '레이어 (위가 앞)'],
  'レイヤーがありません。上のボタンから追加できます。': ['No layers. Add from the buttons above.', '没有图层。用上方按钮添加。', '레이어가 없습니다. 위 버튼에서 추가하세요.'],
  '幅': ['Width', '宽度', '너비'],
  '高さ': ['Height', '高度', '높이'],
  '透明': ['Transparency', '透明度', '투명도'],
  '枠線': ['Border width', '边框宽度', '테두리 두께'],
  '枠色': ['Border color', '边框颜色', '테두리 색상'],
  '塗り': ['Fill', '填充', '채우기'],
  '拡大': ['Scale', '缩放', '확대'],
  '横位置': ['Pan X', '横向位置', '가로 위치'],
  '縦位置': ['Pan Y', '纵向位置', '세로 위치'],
  '大きさ': ['Size', '大小', '크기'],
  '太さ': ['Weight', '粗细', '굵기'],
  '行間': ['Line height', '行距', '줄 간격'],
  '縁取り': ['Outline', '描边', '외곽선'],
  '縁色': ['Outline color', '描边颜色', '외곽선 색상'],
  'なし': ['None', '无', '없음'],
  'ハンドルの拡縮で縦横比を固定': ['Lock aspect ratio when resizing with handles', '用手柄缩放时锁定纵横比', '핸들 크기 조절 시 비율 고정'],
  // v7.0.22: AI共有用の分割保存・全体カタログ・AIリクエスト・使用箇所動画
  'AI共有用に分割して保存…': ['Split and save for AI sharing…', '为 AI 共享分割保存…', 'AI 공유용으로 분할 저장…'],
  'AI共有用に分割して保存': ['Split and save for AI sharing', '为 AI 共享分割保存', 'AI 공유용으로 분할 저장'],
  '目標サイズ以下に時間区切り／素材区切りで自動分割（全体カタログ catalog.json 同梱）': ['Auto-split by time or by asset to fit a target size (whole-project catalog.json included)', '按时间或素材自动分割到目标大小以内（附带完整目录 catalog.json）', '목표 크기 이하로 시간별/소재별 자동 분할 (전체 카탈로그 catalog.json 포함)'],
  '時間区切り': ['By time', '按时间', '시간별'],
  '素材区切り': ['By asset', '按素材', '소재별'],
  '目標サイズ': ['Target size', '目标大小', '목표 크기'],
  'ベース名': ['Base name', '基础名称', '기본 이름'],
  '分け方': ['Split by', '分割方式', '나누는 방법'],
  '種別ごとに分ける': ['Group by kind', '按类型分组', '종류별로 나누기'],
  'サイズで詰める': ['Fill by size', '按大小填充', '크기로 채우기'],
  '生成予定のファイル': ['Files to be created', '将生成的文件', '생성 예정 파일'],
  '見積もりを計算中...': ['Estimating sizes...', '正在估算大小...', '크기 계산 중...'],
  '目標超過': ['Over target', '超出目标', '목표 초과'],
  '分割して保存': ['Split and save', '分割保存', '분할 저장'],
  'やめる': ['Cancel', '取消', '취소'],
  '時間区切りの各パートは単体で開けるプロジェクトZIPです。全パートを順に「続きを連結する…」で戻すと元のプロジェクトに戻ります。境界はクリップの切れ目を優先し、見積もりには安全マージン（目標の9割）を使います。': ['Each time part is a standalone project ZIP. Appending all parts in order with "Append continuation…" restores the original project. Boundaries prefer clip edges, and estimates use a safety margin (90% of the target).', '每个时间分段都是可单独打开的项目 ZIP。按顺序用「连接后续…」拼接全部段即可恢复原项目。边界优先取片段切点，估算使用安全余量（目标的 90%）。', '시간별 각 파트는 단독으로 열리는 프로젝트 ZIP입니다. 전 파트를 순서대로 「이어붙이기…」로 연결하면 원래 프로젝트로 돌아옵니다. 경계는 클립 경계를 우선하고, 견적에는 안전 마진(목표의 90%)을 사용합니다.'],
  '素材区切りの各パックは「素材パック取り込み」で読み込める素材パック形式です。': ['Each asset pack uses the asset-pack format that "Import asset pack" can read.', '每个素材包都是可用「导入素材包」读取的素材包格式。', '소재별 각 팩은 「소재 팩 가져오기」로 읽을 수 있는 소재 팩 형식입니다.'],
  'すべての分割物には、プロジェクト全体の目録（catalog.json）が入り、各素材に収録／未収録が付きます。素材が単体で目標より大きいパートは「目標超過」と表示され、そのまま保存されます。': ['Every split artifact includes a catalog of the whole project (catalog.json) flagging each asset as included or not. A part whose single asset already exceeds the target is marked "Over target" and saved as-is.', '每个分割产物都附带整个项目的目录（catalog.json），并为每个素材标注已收录／未收录。单个素材本身就超过目标的分段会标记为「超出目标」并原样保存。', '모든 분할 산출물에는 프로젝트 전체 목록(catalog.json)이 들어가고, 각 소재에 수록/미수록이 표시됩니다. 소재 하나만으로 목표를 넘는 파트는 「목표 초과」로 표시되고 그대로 저장됩니다.'],
  '使用箇所だけのAI確認用動画を書き出す': ['Export a usage-only AI review video', '导出仅使用片段的 AI 确认视频', '사용 구간만 이은 AI 확인용 동영상 내보내기'],
  '書き出し中は実行できません': ['Unavailable while exporting', '导出中不可用', '내보내는 중에는 실행할 수 없습니다'],
  '使用箇所がないため書き出せません': ['No usages to export', '没有使用片段，无法导出', '사용 구간이 없어 내보낼 수 없습니다'],
  '書き出す': ['Export', '导出', '내보내기'],
  'この素材が使われている箇所だけを時系列順に繋げた動画を書き出します（本編と同じ描画・音声ミックス）': ['Exports a video joining only the places this asset is used, in timeline order (same rendering and audio mix as the main export)', '将该素材被使用的地方按时间顺序拼接导出为视频（与正式导出的渲染和音频混音相同）', '이 소재가 사용된 구간만 시간 순서로 이어 붙인 동영상을 내보냅니다 (본편과 같은 렌더링·오디오 믹스)'],
  'AIリクエストの実行計画': ['AI request execution plan', 'AI 请求执行计划', 'AI 요청 실행 계획'],
  '計画を作成中...': ['Building the plan...', '正在制定计划...', '계획 작성 중...'],
  '実行する': ['Run it', '执行', '실행하기'],
  '生成中...': ['Generating...', '生成中...', '생성 중...'],
  '実行できる項目がありません': ['Nothing runnable in this request', '没有可执行的项目', '실행할 수 있는 항목이 없습니다'],
  '（タイムラインで未使用のため作れません）': ['(not used on the timeline, so it cannot be made)', '（未在时间线中使用，无法生成）', '(타임라인에서 사용되지 않아 만들 수 없습니다)'],
  'AIリクエストを読み込みました。下の実行計画を確認して「実行する」を押してください（読み込んだだけでは実行されません）': ['Loaded the AI request. Review the execution plan below and press "Run it" (loading alone never runs it).', '已读取 AI 请求。请确认下方的执行计划后按「执行」（仅读取不会执行）。', 'AI 요청을 불러왔습니다. 아래 실행 계획을 확인하고 「실행하기」를 누르세요 (불러오기만으로는 실행되지 않습니다).'],
  'AIリクエストを実行しました': ['Ran the AI request', '已执行 AI 请求', 'AI 요청을 실행했습니다'],
  'AIリクエストの実行に失敗しました': ['Failed to run the AI request', 'AI 请求执行失败', 'AI 요청 실행에 실패했습니다'],
  'AIリクエストの計画を作れませんでした': ['Could not build a plan for the AI request', '无法为 AI 请求制定计划', 'AI 요청 계획을 만들 수 없었습니다'],
  'この画面ではAIリクエストを実行できません': ['AI requests cannot be run from this screen', '此画面无法执行 AI 请求', '이 화면에서는 AI 요청을 실행할 수 없습니다'],
  '実行する計画がありません': ['There is no plan to run', '没有要执行的计划', '실행할 계획이 없습니다'],
  '対象の素材が見つかりませんでした': ['The target asset was not found', '未找到目标素材', '대상 소재를 찾을 수 없습니다'],
  'プロジェクトが読み込まれていません': ['No project is loaded', '未加载项目', '프로젝트가 로드되지 않았습니다'],
  '要求JSONの形式が正しくありません': ['The request JSON format is not valid', '请求 JSON 格式不正确', '요청 JSON 형식이 올바르지 않습니다'],
  '要求に pack（素材ID）も usageVideos（素材ID）も含まれていません': ['The request contains neither pack (asset IDs) nor usageVideos (asset IDs)', '请求中既没有 pack（素材 ID）也没有 usageVideos（素材 ID）', '요청에 pack(소재 ID)도 usageVideos(소재 ID)도 포함되어 있지 않습니다'],
  'これはAIリクエストJSON（vermilion-studio-asset-request）です。タイムラインへは適用されません。AIループ画面に貼り付ける／読み込むと、実行計画が表示されます。': ['This is an AI request JSON (vermilion-studio-asset-request). It is not applied to the timeline. Paste or load it in the AI Loop screen to see the execution plan.', '这是 AI 请求 JSON（vermilion-studio-asset-request）。它不会应用到时间线。在 AI 循环画面粘贴／读取即可看到执行计划。', '이것은 AI 요청 JSON(vermilion-studio-asset-request)입니다. 타임라인에 적용되지 않습니다. AI 루프 화면에 붙여넣기／불러오면 실행 계획이 표시됩니다.'],
  'AIリクエストJSONを読み取れませんでした。JSON部分だけを貼り付けるか、形式を確認してください': ['Could not read the AI request JSON. Paste only the JSON part, or check its format.', '无法读取 AI 请求 JSON。请只粘贴 JSON 部分，或检查其格式。', 'AI 요청 JSON을 읽을 수 없었습니다. JSON 부분만 붙여넣거나 형식을 확인하세요.'],
  '書き出す使用箇所の合計が短すぎます（0.1秒以上が必要です）': ['The total of the usage ranges is too short (at least 0.1 s is required)', '使用片段总时长过短（需要至少 0.1 秒）', '사용 구간 합계가 너무 짧습니다 (0.1초 이상 필요)'],
  '使用箇所だけの動画は高速方式（WebCodecs）でのみ書き出せます（書き出し方式を「自動」または「高速」にしてください）': ['Usage-only videos can only be exported with the fast engine (WebCodecs) — set the export engine to "Auto" or "Fast"', '仅使用片段的视频只能用高速方式（WebCodecs）导出（请将导出方式设为「自动」或「高速」）', '사용 구간만의 동영상은 고속 방식(WebCodecs)으로만 내보낼 수 있습니다 (내보내기 방식을 「자동」 또는 「고속」으로 설정하세요)'],
  '分割保存を準備中...': ['Preparing the split save...', '正在准备分割保存...', '분할 저장 준비 중...'],
  'AIリクエストを実行中...': ['Running the AI request...', '正在执行 AI 请求...', 'AI 요청 실행 중...'],
  '差分パックZIPを圧縮中...': ['Compressing the diff pack ZIP...', '正在压缩差异包 ZIP...', '차분 팩 ZIP 압축 중...'],
  '差分パックに入れる素材がありません': ['There are no assets to put in the diff pack', '没有要放入差异包的素材', '차분 팩에 넣을 소재가 없습니다'],
  '分割プランが空です': ['The split plan is empty', '分割计划为空', '분할 계획이 비어 있습니다'],
  '素材パックのプランが空です': ['The asset pack plan is empty', '素材包计划为空', '소재 팩 계획이 비어 있습니다'],
  // v7.0.19: サムネイル作成の文字レイヤー（自動折り返し・自動縮小）
  '幅で自動折り返し': ['Auto-wrap text to the layer width', '按图层宽度自动换行', '레이어 너비에 맞춰 자동 줄바꿈'],
  '収まるよう自動縮小': ['Auto-shrink text to fit the box', '自动缩小文字以适应框内', '상자에 맞게 자동 축소'],
  '収め方': ['Fit', '适配方式', '맞춤 방식'],
  '全体表示': ['Show whole image', '完整显示', '전체 표시'],
  '枠いっぱいに切り取り': ['Fill frame (crop)', '填满裁剪', '프레임 채우기 (자르기)'],
  '自由変形（引き伸ばし）': ['Stretch freely', '自由拉伸', '자유 변형 (늘리기)'],
  '素材を変更': ['Change asset', '更换素材', '소재 변경'],
  '中の画像を変更': ['Change inner image', '更换内部图片', '안쪽 이미지 변경'],
  '中に画像を入れる': ['Put an image inside', '放入图片', '안에 이미지 넣기'],
  '画像を外す': ['Remove image', '移除图片', '이미지 제거'],
  'フォント': ['Font', '字体', '폰트'],
  'ゴシック': ['Gothic', '黑体', '고딕'],
  '明朝': ['Mincho', '明朝体', '명조'],
  '丸ゴシック': ['Rounded gothic', '圆黑体', '둥근 고딕'],
  '等幅': ['Monospace', '等宽', '고정폭'],
  '揃え': ['Align', '对齐', '정렬'],
  '左揃え': ['Left', '左对齐', '왼쪽 정렬'],
  '中央揃え': ['Center', '居中', '가운데 정렬'],
  '右揃え': ['Right', '右对齐', '오른쪽 정렬'],
  '形': ['Shape', '形状', '모양'],
  '矩形': ['Rectangle', '矩形', '사각형'],
  '楕円': ['Ellipse', '椭圆', '타원'],
  '書き出し（設定解像度ぴったり）': ['Export (exact canvas size)', '导出（与设定分辨率一致）', '내보내기 (설정 해상도 그대로)'],
  'PNGで書き出し': ['Export as PNG', '导出 PNG', 'PNG로 내보내기'],
  'JPEGで書き出し': ['Export as JPEG', '导出 JPEG', 'JPEG로 내보내기'],
  'コマ枠に入れる画像': ['Image for the panel frame', '放入漫画框的图片', '컷 프레임에 넣을 이미지'],
  '背景の画像': ['Background image', '背景图片', '배경 이미지'],
  '画像レイヤーの素材': ['Asset for the image layer', '图片图层的素材', '이미지 레이어 소재'],
  '素材名で検索': ['Search by asset name', '按素材名搜索', '소재 이름으로 검색'],
  '使える画像素材がありません（音声素材は静止画に使えません）。': ['No usable image assets (audio assets cannot be used in stills).', '没有可用的图片素材（音频素材不能用于静止画）。', '사용할 수 있는 이미지 소재가 없습니다 (오디오 소재는 정지 이미지에 쓸 수 없습니다).'],
  'プロパティ（画像）': ['Properties (image)', '属性（图片）', '속성 (이미지)'],
  'プロパティ（コマ枠）': ['Properties (panel frame)', '属性（漫画框）', '속성 (컷 프레임)'],
  'プロパティ（文字）': ['Properties (text)', '属性（文字）', '속성 (텍스트)'],
  'プロパティ（図形）': ['Properties (shape)', '属性（图形）', '속성 (도형)'],
  '表示': ['Show', '显示', '표시'],
  '非表示': ['Hide', '隐藏', '숨기기'],
  '設定': ['Settings', '设置', '설정'],
  'このブラウザに保存されます': ['Saved in this browser', '保存在此浏览器中', '이 브라우저에 저장됩니다'],
  '全般': ['General', '常规', '일반'],
  '💬 Discordを開く': ['💬 Open Discord', '💬 打开 Discord', '💬 Discord 열기'],
  '訳の間違いや分かりにくい表現を Discord で受け付けています': ['Report mistranslations or unclear wording on Discord', '欢迎在 Discord 反馈翻译错误或难懂的表达', '번역 오류나 어색한 표현은 Discord에서 받고 있습니다'],
  '新バージョンのお知らせ': ['New version notice', '新版本通知', '새 버전 알림'],
  'アップデート後の初回起動時に「新機能」画面を自動で開く': ['Open the "What\'s New" screen automatically on first launch after an update', '更新后首次启动时自动打开“新功能”画面', '업데이트 후 처음 실행할 때 「새 기능」 화면을 자동으로 엽니다'],
  'デバッグモード': ['Debug mode', '调试模式', '디버그 모드'],
  'ONにすると、編集画面の上にデバッグバー（📋 貼って実行／ベンチマーク／コマンド）を出します。この端末だけに記憶します': ['When ON, a debug bar (📋 Paste & Run / Benchmark / Commands) appears above the editor. Remembered on this device only', '开启后，在编辑画面上方显示调试栏（📋 粘贴并执行／基准测试／命令）。仅保存在此设备', '켜면 편집 화면 위에 디버그 바(📋 붙여넣고 실행／벤치마크／명령)가 표시됩니다. 이 기기에만 저장됩니다'],
  'ヘッダーのボタン': ['Header buttons', '顶部按钮', '헤더 버튼'],
  '「読込 ▾」メニューと同じ機能のボタンです。ONにしたものだけヘッダーに並べます。OFFでもメニューからいつでも使えます。': ['These buttons do the same as items in the "Load ▾" menu. Only the ones turned ON appear in the header; all remain available from the menu.', '这些按钮与“读取 ▾”菜单中的功能相同。只有开启的按钮会显示在顶部；关闭后仍可从菜单使用。', '「불러오기 ▾」 메뉴와 같은 기능의 버튼입니다. 켠 것만 헤더에 표시되며, 꺼도 메뉴에서 언제든 쓸 수 있습니다.'],
  '「音源」は押すと差し替え前の注意を表示します。': ['"Audio" shows a warning before replacing the track.', '“音源”按下后会先显示替换前的注意事项。', '「음원」은 누르면 교체 전 주의사항을 표시합니다.'],
  '自動保存': ['Auto-save', '自动保存', '자동 저장'],
  '編集内容をブラウザ内（IndexedDB）に保存し、次に開いたときに復元できます。プロジェクトZIPの保存とは別です。': ['Saves your edits inside the browser (IndexedDB) so they can be restored next time. This is separate from saving a project ZIP.', '将编辑内容保存在浏览器内（IndexedDB），下次打开时可恢复。与保存项目 ZIP 是分开的。', '편집 내용을 브라우저(IndexedDB)에 저장해 다음에 열 때 복원할 수 있습니다. 프로젝트 ZIP 저장과는 별개입니다.'],
  '保存するタイミング': ['Save timing', '保存时机', '저장 시점'],
  '編集が止まってから保存するまでの秒数。大きなプロジェクトで操作が重いときは長めに': ['Seconds to wait after you stop editing before saving. Use a longer delay if large projects feel slow.', '停止编辑后到保存的秒数。大型项目操作卡顿时可设长一些', '편집을 멈춘 뒤 저장까지의 초. 큰 프로젝트에서 조작이 무거우면 길게'],
  '状態': ['Status', '状态', '상태'],
  '計測する': ['Measure', '测量', '측정'],
  '書き出し（このプロジェクト）': ['Export (this project)', '导出（此项目）', '내보내기 (이 프로젝트)'],
  '「保存 ▾」→「動画を書き出す」で使う設定です。プロジェクトZIPに保存されます。': ['Settings used by "Save ▾" → "Export video". Saved in the project ZIP.', '用于“保存 ▾”→“导出视频”的设置。会保存在项目 ZIP 中。', '「저장 ▾」→「동영상 내보내기」에 쓰는 설정입니다. 프로젝트 ZIP에 저장됩니다.'],
  'サイズ・画質': ['Size / quality', '大小・画质', '크기・화질'],
  '目標サイズは書き出し後のMP4がその容量に収まるよう画質を自動調整します': ['Target size automatically adjusts quality so the exported MP4 fits within that size', '目标大小会自动调整画质，使导出的 MP4 不超过该容量', '목표 크기는 내보낸 MP4가 그 용량에 들어가도록 화질을 자동 조정합니다'],
  'フレームレート': ['Frame rate', '帧率', '프레임 레이트'],
  '書き出しベンチマーク': ['Export benchmark', '导出基准测试', '내보내기 벤치마크'],
  'この端末で書き出しがどれくらい速いかを測ります。並列あり・なしを比べ、実時刻を焼き込んだ動画と最後にスコアを出します': ['Measures how fast exporting is on this device. Compares conditions, burns real-time stamps into the video and shows a score at the end', '测量此设备的导出速度。比较不同条件，在视频中烧录实时时间，并在最后显示分数', '이 기기에서 내보내기가 얼마나 빠른지 측정합니다. 조건을 비교하고, 실시간을 새긴 동영상과 마지막에 점수를 보여줍니다'],
  'プレビュー': ['Preview', '预览', '미리보기'],
  '編集画面のプレビューと小窓だけに効きます。書き出し・全画面の本番確認は常に720×1280・設定どおりのfpsです。': ['Affects only the editor preview and the mini window. Export and the full-screen final check always use 720×1280 at the configured fps.', '仅影响编辑画面的预览和小窗。导出与全屏正式确认始终为 720×1280 和设定的 fps。', '편집 화면 미리보기와 작은 창에만 적용됩니다. 내보내기와 전체 화면 최종 확인은 항상 720×1280, 설정된 fps입니다.'],
  '描画fpsの上限': ['Max drawing fps', '绘制帧率上限', '그리기 fps 상한'],
  '「自動」は画面のリフレッシュごと（120Hz画面では毎秒120回）。重いときは30や24にすると一定のテンポで動きます': ['"Auto" draws on every screen refresh (120 times/s on 120Hz screens). If it feels heavy, 30 or 24 keeps a steady pace', '“自动”为每次屏幕刷新（120Hz 屏幕每秒 120 次）。卡顿时设为 30 或 24 可保持稳定节奏', '「자동」은 화면 새로고침마다(120Hz 화면은 초당 120회). 무거우면 30이나 24로 하면 일정한 템포로 움직입니다'],
  '影': ['Shadows', '阴影', '그림자'],
  '「軽量」は影だけ半分の解像度で計算します（ぼかしがあるので見た目はほぼ同じ）。「OFF」は影を描きません': ['"Light" computes shadows at half resolution (looks almost the same thanks to the blur). "OFF" draws no shadows', '“轻量”仅以一半分辨率计算阴影（因有模糊，外观几乎相同）。“OFF”不绘制阴影', '「경량」은 그림자만 절반 해상도로 계산합니다(흐림 덕분에 거의 같아 보입니다). 「OFF」는 그림자를 그리지 않습니다'],
  '影の自動調整': ['Auto shadow quality', '阴影自动调整', '그림자 자동 조정'],
  '再生中に描画が追いつかないときだけ、その再生の間は影を「軽量」で描きます。止めると「本番どおり」に戻ります': ['Only when drawing can\'t keep up during playback, shadows are drawn as "Light" for that playback. Stopping returns to "Full".', '仅在播放时绘制跟不上时，该次播放期间以“轻量”绘制阴影。停止后恢复“正式”', '재생 중 그리기가 따라가지 못할 때만 그 재생 동안 그림자를 「경량」으로 그립니다. 멈추면 「본편 그대로」로 돌아갑니다'],
  '描画の解像度': ['Drawing resolution', '绘制分辨率', '그리기 해상도'],
  '「表示サイズ」は画面に映る大きさ×画面倍率で描くので、見た目はそのままで軽くなります': ['"Display size" draws at on-screen size × pixel ratio, so it looks the same but is lighter', '“显示尺寸”按屏幕显示大小 × 像素比绘制，外观不变但更轻', '「표시 크기」는 화면에 보이는 크기×화면 배율로 그려서 보기엔 그대로이면서 가벼워집니다'],
  '表示する': ['Show', '显示', '표시'],
  '表示しない': ['Hide', '不显示', '표시 안 함'],
  'まだ保存されていません': ['Not saved yet', '尚未保存', '아직 저장되지 않았습니다'],
  '自動': ['Auto', '自动', '자동'],
  '本番どおり': ['Full', '正式', '본편 그대로'],
  '軽量': ['Light', '轻量', '경량'],
  '表示サイズ': ['Display size', '显示尺寸', '표시 크기'],
  '素材追加': ['Add assets', '添加素材', '소재 추가'],
  '動画出力・GIF': ['Video / GIF export', '视频导出・GIF', '동영상 출력・GIF'],
  '素材を追加': ['Add assets', '添加素材', '소재 추가'],
  '画像・ショート動画・SE音声': ['Images, short videos, SE audio', '图片・短视频・音效', '이미지・짧은 동영상・효과음'],
  'ここにファイルをドロップ、またはタップして選択': ['Drop files here, or tap to choose', '将文件拖到这里，或点按选择', '여기에 파일을 끌어다 놓거나 탭해서 선택'],
  '全部に付ける': ['Apply to all', '全部应用', '전부 적용'],
  '元のファイル名に戻す': ['Reset to original file names', '恢复原文件名', '원래 파일 이름으로'],
  '重なりに連番を付ける': ['Number duplicates', '为重名加编号', '중복에 번호 붙이기'],
  '追加はできますが、差分パッチやAIでの指定は名前で照合するため、別の名前にしておくのがおすすめです。': ['You can still add them, but patches and AI references match by name, so unique names are recommended.', '仍可添加，但差分补丁和 AI 指定按名称匹配，建议使用不同名称。', '추가는 가능하지만 차분 패치나 AI 지정은 이름으로 대조하므로 다른 이름으로 하는 것을 권장합니다.'],
  '追加先のアセットグループ': ['Target asset group', '添加到的素材组', '추가할 에셋 그룹'],
  '選択してください': ['Please select', '请选择', '선택하세요'],
  '接頭辞（例: キャラA_）': ['Prefix (e.g. CharA_)', '前缀（例：角色A_）', '접두사 (예: 캐릭터A_)'],
  '素材の名前（保存時のファイル名にもなります）': ['Asset name (also used as the file name when saving)', '素材名称（也会作为保存时的文件名）', '소재 이름 (저장 시 파일 이름도 됩니다)'],
  '一覧から外す': ['Remove from list', '从列表移除', '목록에서 제외'],
  'グループ名（例: キャラA立ち絵）': ['Group name (e.g. CharA standing)', '组名（例：角色A立绘）', '그룹 이름 (예: 캐릭터A 스탠딩)'],
  '名前は保存時のファイル名にもなります': ['Names are also used as file names when saving', '名称也会作为保存时的文件名', '이름은 저장 시 파일 이름도 됩니다'],
  '動画': ['Video', '视频', '동영상'],
  '名前が空です': ['Name is empty', '名称为空', '이름이 비어 있습니다'],
  '既存の素材と同じ名前です': ['Same name as an existing asset', '与现有素材同名', '기존 소재와 같은 이름입니다'],
  '一覧内で名前が重なっています': ['Duplicate name in this list', '列表内名称重复', '목록 안에서 이름이 겹칩니다'],
  '既存のグループ': ['Existing group', '现有分组', '기존 그룹'],
  '新しいグループ': ['New group', '新分组', '새 그룹'],
  '追加中...': ['Adding...', '添加中...', '추가 중...'],
  '対応していない形式です': ['Unsupported format', '不支持的格式', '지원하지 않는 형식입니다'],
  '経過': ['Elapsed', '已用', '경과'],
  '⏸ 一時停止中：この画面に戻ると続きから再開します': ['⏸ Paused: return to this screen to resume where it left off', '⏸ 已暂停：回到此画面即可从中断处继续', '⏸ 일시정지 중: 이 화면으로 돌아오면 이어서 재개합니다'],
  '中止する': ['Cancel', '中止', '중지'],
  '準備・仕上げ中': ['Preparing / finishing', '准备・收尾中', '준비・마무리 중'],
  '残り時間を計算中…': ['Calculating time left…', '正在计算剩余时间…', '남은 시간 계산 중…'],
  '残り（目安）': ['Remaining (est.)', '剩余（估计）', '남음 (예상)'],
  '計算中…': ['Calculating…', '计算中…', '계산 중…'],
  '🧪 デバッグ': ['🧪 Debug', '🧪 调试', '🧪 디버그'],
  '🧪 デバッグコマンド': ['🧪 Debug commands', '🧪 调试命令', '🧪 디버그 명령'],
  'AIから受け取ったデバッグコマンド（JSON）を実行します。結果は「結果をコピー」か「共有」でAIに返してください。計測レシピ（ベンチマーク）を貼った場合はベンチマーク画面で計測します。': ['Runs debug commands (JSON) received from an AI. Send the result back with "Copy result" or "Share". A benchmark recipe is measured in the benchmark screen.', '执行从 AI 收到的调试命令（JSON）。请用“复制结果”或“分享”把结果发回 AI。粘贴基准测试配方时会在基准测试画面中测量。', 'AI에게 받은 디버그 명령(JSON)을 실행합니다. 결과는 「결과 복사」나 「공유」로 AI에 돌려주세요. 측정 레시피(벤치마크)를 붙이면 벤치마크 화면에서 측정합니다.'],
  'AIから受け取ったデバッグコマンド・差分パッチ（vermilion-studio-patch）・計測レシピ（ベンチマーク）のJSONを実行します。デバッグ結果は「結果をコピー」か「共有」でAIに返してください。': ['Runs debug commands, diff patches (vermilion-studio-patch), or benchmark recipes (JSON) received from an AI. Send debug results back with "Copy result" or "Share".', '执行从 AI 收到的调试命令、差异补丁（vermilion-studio-patch）或基准测试配方的 JSON。请用“复制结果”或“分享”将调试结果发回 AI。', 'AI에게 받은 디버그 명령・차분 패치(vermilion-studio-patch)・측정 레시피(벤치마크) JSON을 실행합니다. 디버그 결과는 「결과 복사」나 「공유」로 AI에 돌려주세요.'],
  'パッチ適用機能が利用できません': ['Patch apply is not available', '补丁应用功能不可用', '패치 적용 기능을 사용할 수 없습니다'],
  'パッチの適用に失敗しました': ['Failed to apply patch', '应用补丁失败', '패치 적용에 실패했습니다'],
  '📋 貼って実行': ['📋 Paste & Run', '📋 粘贴并执行', '📋 붙여넣고 실행'],
  'AI向けリファレンスをコピー': ['Copy AI reference', '复制 AI 参考文档', 'AI용 레퍼런스 복사'],
  '✅ 実行': ['✅ Run', '✅ 执行', '✅ 실행'],
  '完了': ['Done', '完成', '완료'],
  '結果をコピー': ['Copy result', '复制结果', '결과 복사'],
  'コマンド': ['Commands', '命令', '명령'],
  'ベンチマーク': ['Benchmark', '基准测试', '벤치마크'],
  'コピーできませんでした（結果の欄を長押しして選択してください）': ['Could not copy (long-press the result to select it)', '无法复制（请长按结果栏进行选择）', '복사하지 못했습니다(결과 칸을 길게 눌러 선택하세요)'],
  'この端末では共有シートが使えません。コピーしてください': ['The share sheet is not available on this device. Please copy instead', '此设备无法使用分享面板，请复制', '이 기기에서는 공유 시트를 쓸 수 없습니다. 복사하세요'],
  'クリップボードを読めませんでした。下の欄に貼り付けて「実行」を押してください': ['Could not read the clipboard. Paste into the box below and press "Run"', '无法读取剪贴板。请粘贴到下方栏中并点“执行”', '클립보드를 읽지 못했습니다. 아래 칸에 붙여넣고 「실행」을 누르세요'],
  'AI向けリファレンスをコピーしました。AIに貼って、調べたいことを伝えてください': ['AI reference copied. Paste it to your AI and say what you want to investigate', '已复制 AI 参考文档。请粘贴给 AI 并说明要调查的内容', 'AI용 레퍼런스를 복사했습니다. AI에 붙여넣고 조사하고 싶은 것을 알려주세요'],
  '結果をコピーしました': ['Result copied', '已复制结果', '결과를 복사했습니다'],
  '今のプロジェクトを実際に書き出して速さを測ります（書き出し設定は今のまま）。動画には実時刻・経過時間・速度が焼き込まれ、最後に結果カードが付きます。': ['Measures speed by actually exporting the current project (export settings unchanged). Real time, elapsed time and speed are burned into the video, with a result card at the end.', '实际导出当前项目来测量速度（导出设置不变）。视频中会烧录实时时间、已用时间和速度，最后附上结果卡片。', '현재 프로젝트를 실제로 내보내 속도를 측정합니다(내보내기 설정은 그대로). 동영상에 실시간・경과 시간・속도가 새겨지고 마지막에 결과 카드가 붙습니다.'],
  '測っている間はアプリを切り替えないでください（切り替えた時間は計測から除きます）。': ['Please do not switch apps while measuring (time spent switched away is excluded).', '测量期间请勿切换应用（切换出去的时间不计入）。', '측정 중에는 앱을 전환하지 마세요(전환한 시간은 측정에서 제외합니다).'],
  '🤖 AIから受け取った計測条件で測る': ['🤖 Measure with conditions from an AI', '🤖 按 AI 提供的条件测量', '🤖 AI에게 받은 조건으로 측정'],
  'AIが返した計測レシピ（JSON）をコピーして「貼って計測」を押すだけで、その条件で計測を始めます。終わったら「結果をテキストでコピー」か「まとめて共有」でAIに返してください。': ['Copy the measurement recipe (JSON) from the AI and press "Paste & Measure" to start with those conditions. When done, send the result back with "Copy results as text" or "Share all".', '复制 AI 返回的测量配方（JSON）并点“粘贴并测量”，即可按该条件开始测量。完成后请用“复制结果文本”或“一起分享”发回 AI。', 'AI가 돌려준 측정 레시피(JSON)를 복사하고 「붙여넣고 측정」을 누르면 그 조건으로 측정을 시작합니다. 끝나면 「결과를 텍스트로 복사」나 「모아서 공유」로 AI에 돌려주세요.'],
  '📋 貼って計測': ['📋 Paste & Measure', '📋 粘贴并测量', '📋 붙여넣고 측정'],
  'AI向けの説明をコピー': ['Copy guide for AI', '复制给 AI 的说明', 'AI용 설명 복사'],
  'ここに計測レシピ（JSON）を貼り付けてもOK': ['You can also paste a measurement recipe (JSON) here', '也可以把测量配方（JSON）粘贴到这里', '여기에 측정 레시피(JSON)를 붙여넣어도 됩니다'],
  '✅ この条件で計測': ['✅ Measure with these conditions', '✅ 按此条件测量', '✅ 이 조건으로 측정'],
  'または、自分で条件を選んで測る：': ['Or choose the conditions yourself:', '或者自己选择条件测量：', '또는 직접 조건을 골라 측정:'],
  '測る長さ': ['Length', '测量长度', '측정 길이'],
  '並列なしとも比べる': ['Also compare without parallel', '也与不并行比较', '병렬 없음과도 비교'],
  '（iPhone・iPadは並列を使わないので同じ結果になります）': ['(iPhone/iPad does not use parallel, so results will be the same)', '（iPhone・iPad 不使用并行，结果相同）', '(iPhone・iPad는 병렬을 쓰지 않으므로 같은 결과가 됩니다)'],
  '影の重さを測る（影を軽量・影なしでも書き出す）': ['Measure shadow cost (also export with light / no shadows)', '测量阴影负担（也以轻量・无阴影导出）', '그림자 부담 측정 (경량・그림자 없음으로도 내보내기)'],
  '影のぼかし方式を比べる（キャンバス重ね描き／WebGL）': ['Compare shadow blur methods (canvas layering / WebGL)', '比较阴影模糊方式（画布叠绘／WebGL）', '그림자 흐림 방식 비교 (캔버스 겹쳐 그리기／WebGL)'],
  '影の作業をCPUで描く（実験）': ['Draw shadow work on the CPU (experimental)', '用 CPU 绘制阴影处理（实验）', '그림자 작업을 CPU로 그리기 (실험)'],
  '結果': ['Results', '结果', '결과'],
  '計測できず': ['Not measured', '无法测量', '측정 불가'],
  '結果をテキストでコピー': ['Copy results as text', '复制结果文本', '결과를 텍스트로 복사'],
  'コピーしました': ['Copied', '已复制', '복사했습니다'],
  '動画と結果をまとめて共有': ['Share videos and results', '一起分享视频和结果', '동영상과 결과를 모아서 공유'],
  '計測中…': ['Measuring…', '测量中…', '측정 중…'],
  'もう一度測る': ['Measure again', '再测一次', '다시 측정'],
  '計測を始める': ['Start measuring', '开始测量', '측정 시작'],
  '標準': ['Standard', '标准', '표준'],
  '並列なし': ['No parallel', '不并行', '병렬 없음'],
  '影を軽量（半分の解像度）': ['Light shadows (half resolution)', '轻量阴影（一半分辨率）', '그림자 경량 (절반 해상도)'],
  '影なし': ['No shadows', '无阴影', '그림자 없음'],
  'ぼかしをWebGLで': ['Blur with WebGL', '用 WebGL 模糊', 'WebGL로 흐림'],
  '影の作業をCPUで（実験）': ['Shadow work on CPU (experimental)', '阴影处理用 CPU（实验）', '그림자 작업을 CPU로 (실험)'],
  '影の作業をCPU＋ぼかしWebGL（実験）': ['Shadow on CPU + WebGL blur (experimental)', '阴影 CPU＋WebGL 模糊（实验）', '그림자 CPU＋WebGL 흐림 (실험)'],
  '通常のfps': ['usual fps', '常规 fps', '평소 fps'],
  '書き出しを開始できませんでした（ほかの書き出し中の可能性があります）': ['Could not start exporting (another export may be running)', '无法开始导出（可能有其他导出正在进行）', '내보내기를 시작하지 못했습니다(다른 내보내기 중일 수 있습니다)'],
  '結果のテキストはコピーしました（動画だけ共有します）': ['Result text copied (sharing videos only)', '已复制结果文本（仅分享视频）', '결과 텍스트를 복사했습니다(동영상만 공유합니다)'],
  'この端末では共有シートが使えません。「保存」から保存してください': ['The share sheet is not available on this device. Use "Save" instead', '此设备无法使用分享面板，请用“保存”', '이 기기에서는 공유 시트를 쓸 수 없습니다. 「저장」으로 저장하세요'],
  'AI向けの説明をコピーしました。AIに貼って、計測レシピを作ってもらってください': ['Guide copied. Paste it to your AI and ask it to make a measurement recipe', '已复制说明。请粘贴给 AI 让它制作测量配方', '설명을 복사했습니다. AI에 붙여넣고 측정 레시피를 만들어 달라고 하세요'],
  'コピーできませんでした': ['Could not copy', '无法复制', '복사하지 못했습니다'],
  'クリップボードを読めませんでした。下の欄に貼り付けて「この条件で計測」を押してください': ['Could not read the clipboard. Paste into the box below and press "Measure with these conditions"', '无法读取剪贴板。请粘贴到下方栏中并点“按此条件测量”', '클립보드를 읽지 못했습니다. 아래 칸에 붙여넣고 「이 조건으로 측정」을 누르세요'],
  '書き出し範囲の先頭から': ['from the start of the export range', '从导出范围开头', '내보내기 범위 시작부터'],
  '曲の先頭から': ['from the start of the song', '从歌曲开头', '곡 처음부터'],
  'キャンバス標準': ['Canvas native', '画布标准', '캔버스 표준'],
  'キャンバス重ね描き': ['Canvas layering', '画布叠绘', '캔버스 겹쳐 그리기'],
  'ぼかし無し（非対応）': ['No blur (unsupported)', '无模糊（不支持）', '흐림 없음 (미지원)'],
  '並列なし（この端末では使わない）': ['No parallel (not used on this device)', '不并行（此设备不使用）', '병렬 없음 (이 기기에서는 사용 안 함)'],
  '並列描画の準備中...': ['Preparing parallel rendering...', '正在准备并行绘制...', '병렬 렌더링 준비 중...'],
  '並列描画の結果を確認中...': ['Verifying parallel rendering...', '正在确认并行绘制结果...', '병렬 렌더링 결과 확인 중...'],
  '不明なエラー': ['Unknown error', '未知错误', '알 수 없는 오류'],
  '設定（言語・自動保存・プレビュー）/ Settings': ['Settings (language, auto-save, preview)', '设置（语言・自动保存・预览）', '설정 (언어・자동 저장・미리보기)'],
  'プロジェクト・パッチ・素材・歌詞・音源などを読み込み': ['Load projects, patches, assets, lyrics, audio and more', '读取项目、补丁、素材、歌词、音源等', '프로젝트・패치・소재・가사・음원 등 불러오기'],
  'プロジェクトの保存・動画や画像の書き出し': ['Save the project, export videos and images', '保存项目・导出视频和图片', '프로젝트 저장・동영상과 이미지 내보내기'],
  '素材追加の専用画面（画像・ショート動画・SEをまとめて、名前を付けて追加）': ['Dedicated screen to add images, short videos and SE together, with names', '专用添加素材画面（图片・短视频・音效一起命名添加）', '소재 추가 전용 화면 (이미지・짧은 동영상・효과음을 한꺼번에, 이름을 붙여 추가)'],
  '音源の名前を変更': ['Rename audio', '更改音源名称', '음원 이름 변경'],
  '保存時の音源ファイル:': ['Audio file name when saving:', '保存时的音源文件:', '저장 시 음원 파일:'],
  '表示名・保存ファイル名・書き出しの既定ファイル名・AI向け仕様の音源名が変わります。音源の中身と配置は変わりません。': ['Changes the display name, saved file name, default export file name and the audio name in AI specs. The audio itself and the timing stay the same.', '会更改显示名、保存文件名、导出默认文件名以及给 AI 的规格中的音源名。音源内容与布局不变。', '표시 이름・저장 파일 이름・내보내기 기본 파일 이름・AI용 사양의 음원 이름이 바뀝니다. 음원 내용과 배치는 바뀌지 않습니다.'],
  '前の名前は記録されるので、前の名前で作った差分パッチもそのまま使えます。': ['Previous names are recorded, so patches made with the old name still work.', '会记录以前的名称，用旧名称制作的差分补丁仍可使用。', '이전 이름이 기록되므로 이전 이름으로 만든 차분 패치도 그대로 쓸 수 있습니다.'],
  '音源を差し替える前に': ['Before replacing the audio', '替换音源之前', '음원을 교체하기 전에'],
  '今の音源:': ['Current audio:', '当前音源:', '현재 음원:'],
  'クリップや歌詞は「曲の頭から何秒」で置かれているため、差し替えても配置は動きません。次のような場合はズレます。': ['Clips and lyrics are placed by "seconds from the start of the song", so they stay put when replacing. They will drift in cases like these:', '片段和歌词是按“从歌曲开头起的秒数”放置的，替换后位置不会移动。以下情况会出现偏差。', '클립과 가사는 「곡 처음부터 몇 초」로 놓여 있어 교체해도 배치는 움직이지 않습니다. 다음과 같은 경우 어긋납니다.'],
  '曲の長さ・テンポ・頭の無音が違う（ミックス違い、別バージョン、動画から抜き出した音声など）': ['Different length, tempo or leading silence (different mix, another version, audio extracted from a video, etc.)', '歌曲长度・节奏・开头静音不同（不同混音、其他版本、从视频提取的音频等）', '곡 길이・템포・앞쪽 무음이 다름 (다른 믹스, 다른 버전, 동영상에서 추출한 음성 등)'],
  '新しい曲のほうが短い（後ろのクリップは曲の長さを超えてしまいます）': ['The new song is shorter (later clips go past the end)', '新歌曲更短（后面的片段会超出歌曲长度）', '새 곡이 더 짧음 (뒤쪽 클립이 곡 길이를 넘어갑니다)'],
  'BPM と拍の基準（beatOffset）は自動では変わりません': ['BPM and the beat reference (beatOffset) do not change automatically', 'BPM 与节拍基准（beatOffset）不会自动改变', 'BPM과 박자 기준(beatOffset)은 자동으로 바뀌지 않습니다'],
  '以前の音源向けの差分パッチは、音源名と長さが違うと適用できません': ['Patches made for the previous audio cannot be applied if the name and length differ', '为以前音源制作的差分补丁，若音源名和长度不同则无法应用', '이전 음원용 차분 패치는 음원 이름과 길이가 다르면 적용할 수 없습니다'],
  '音源の差し替えは「元に戻す」では戻せません。ブラウザの自動保存も新しい音源で上書きされます。先にプロジェクトをZIP保存しておくと安全です。': ['Replacing audio cannot be undone, and the browser auto-save will be overwritten with the new audio. Save the project ZIP first to be safe.', '替换音源无法“撤销”，浏览器的自动保存也会被新音源覆盖。建议先保存项目 ZIP。', '음원 교체는 「되돌리기」로 되돌릴 수 없습니다. 브라우저 자동 저장도 새 음원으로 덮어씁니다. 먼저 프로젝트를 ZIP으로 저장해 두면 안전합니다.'],
  'これまでの名前:': ['Previous names:', '以前的名称:', '이전 이름:'],
  '配置はそのままなので、タイミングを確認してください。': ['Placement is unchanged, so please check the timing.', '布局保持不变，请确认时机。', '배치는 그대로이므로 타이밍을 확인하세요.'],
  'テキスト（1行=2小節）': ['Text (1 line = 2 bars)', '文本（1行=2小节）', '텍스트 (1줄=2마디)'],
  'プロジェクトを開く': ['Open project', '打开项目', '프로젝트 열기'],
  'プロジェクトZIP / project.json（今の編集内容と置き換わります）': ['Project ZIP / project.json (replaces the current edit)', '项目 ZIP / project.json（将替换当前编辑内容）', '프로젝트 ZIP / project.json (현재 편집 내용과 교체됩니다)'],
  '差分パッチを適用': ['Apply patch', '应用差分补丁', '차분 패치 적용'],
  'patch.json / パッチZIP / 素材パック / グループパッチ（今の編集に上書き）': ['patch.json / patch ZIP / asset pack / group patch (applied over the current edit)', 'patch.json / 补丁ZIP / 素材包 / 分组补丁（覆盖当前编辑）', 'patch.json / 패치 ZIP / 소재 팩 / 그룹 패치 (현재 편집에 덮어쓰기)'],
  'AIの修正JSONを貼り付け': ['Paste AI fix JSON', '粘贴 AI 修改 JSON', 'AI 수정 JSON 붙여넣기'],
  'AIループ画面を開いて、コピーしたJSONを貼り付けて反映': ['Open the AI Loop screen and paste the copied JSON to apply it', '打开 AI 循环画面，粘贴复制的 JSON 并应用', 'AI 루프 화면을 열고 복사한 JSON을 붙여넣어 반영'],
  '分割ファイル・グループ管理': ['Split files / groups', '分割文件・分组管理', '분할 파일・그룹 관리'],
  'グループ単位の分割ZIP・素材パックの一括入替': ['Split ZIPs per group, bulk-replace asset packs', '按分组分割 ZIP・批量替换素材包', '그룹 단위 분할 ZIP・소재 팩 일괄 교체'],
  '素材を追加…': ['Add assets…', '添加素材…', '소재 추가…'],
  '画像・動画・SEをまとめて、名前を付けて追加': ['Add images, videos and SE together, with names', '一起命名添加图片・视频・音效', '이미지・동영상・효과음을 한꺼번에 이름을 붙여 추가'],
  '画像をすぐ追加': ['Quick add image', '直接添加图片', '이미지 바로 추가'],
  '選んだファイルをそのままデッキへ': ['Adds the chosen files to the deck as-is', '将所选文件直接加入素材库', '고른 파일을 그대로 덱에'],
  '動画をすぐ追加（10秒まで）': ['Quick add video (up to 10s)', '直接添加视频（最长10秒）', '동영상 바로 추가 (10초까지)'],
  'SEをすぐ追加（3秒まで）': ['Quick add SE (up to 3s)', '直接添加音效（最长3秒）', '효과음 바로 추가 (3초까지)'],
  'PSDからリグを作成': ['Create rig from PSD', '从 PSD 创建骨架', 'PSD로 리그 만들기'],
  'レイヤー名と位置からパーツを自動で組み立て': ['Builds parts automatically from layer names and positions', '根据图层名称与位置自动组装部件', '레이어 이름과 위치로 파츠를 자동 조립'],
  'リグパックを読み込み': ['Load rig pack', '读取骨架包', '리그 팩 불러오기'],
  'rig_pack.json入りのZIP（キャラクターを丸ごと追加）': ['ZIP with rig_pack.json (adds a whole character)', '含 rig_pack.json 的 ZIP（整体添加角色）', 'rig_pack.json이 든 ZIP (캐릭터를 통째로 추가)'],
  '歌詞・字幕を読み込み': ['Load lyrics / subtitles', '读取歌词・字幕', '가사・자막 불러오기'],
  'LRC / SRT / VTT はタイムどおり、テキストは再生位置から1行=2小節でL3に配置': ['LRC / SRT / VTT follow their timestamps; plain text goes on L3 from the playhead at 1 line = 2 bars', 'LRC / SRT / VTT 按时间放置，文本从播放位置起以 1行=2小节 放在 L3', 'LRC / SRT / VTT는 시간대로, 텍스트는 재생 위치부터 1줄=2마디로 L3에 배치'],
  '音源の名前を変更…': ['Rename audio…', '更改音源名称…', '음원 이름 변경…'],
  '音源を連結する…': ['Chain audio files…', '连接音源…', '음원 연결…'],
  '続きを連結する…': ['Append a continuation…', '连接后续部分…', '이어지는 부분 연결…'],
  '別のプロジェクトZIPを今の末尾に連結（リレー共同制作。IDが重なれば相手側を自動で振り直し）': ['Appends another project ZIP at the end of this one (relay co-production; colliding IDs are re-minted on the incoming side)', '将另一个项目 ZIP 连接到当前项目末尾（接力合作。ID 冲突时自动为对方重新编号）', '다른 프로젝트 ZIP을 현재 프로젝트 끝에 연결 (릴레이 공동 제작. ID가 겹치면 상대측을 자동으로 재발급)'],
  '区間を切り出して保存…': ['Export a range as a project…', '将区间另存为项目…', '구간을 프로젝트로 내보내기…'],
  '指定した時間範囲だけを、単体で開けるプロジェクトZIPとして保存（リレー共同制作）': ['Saves just the chosen time range as a standalone project ZIP (relay co-production)', '将指定的时间范围保存为可单独打开的项目 ZIP（接力合作）', '지정한 시간 범위만 단독으로 열리는 프로젝트 ZIP으로 저장 (릴레이 공동 제작)'],
  '区間の切り出し': ['Export range', '区间导出', '구간 내보내기'],
  '開始（秒）': ['Start (sec)', '开始（秒）', '시작(초)'],
  '終了（秒）': ['End (sec)', '结束（秒）', '종료(초)'],
  '開始・終了の秒数を入力してください（長さ0.1秒以上）': ['Enter start and end seconds (at least 0.1s long)', '请输入开始・结束秒数（长度至少 0.1 秒）', '시작・종료 초를 입력하세요 (길이 0.1초 이상)'],
  '範囲内のクリップは開始が0秒になるようずれ、境界を跨ぐクリップは境界で切られます。素材は範囲で使うものとサムネイル作成で使うものだけ、メイン音源は範囲分だけが入ります。切り出したZIPは通常のプロジェクトとして単体で開け、続きは「読込」の「続きを連結する…」で元の末尾へ戻せます。': ['Clips in the range shift so the range starts at 0s; clips crossing a boundary are cut at the boundary. Only assets used in the range or in thumbnail creation, and only the ranged part of the main audio, are included. The exported ZIP opens as a normal project, and a continuation can be appended back via "Load" → "Append a continuation…"', '范围内的剪辑会平移使范围从 0 秒开始，跨越边界的剪辑在边界处切断。仅包含范围内和缩略图制作中使用的素材以及主音源的对应部分。导出的 ZIP 可作为普通项目单独打开，后续部分可通过“读取”的“连接后续部分…”接回原项目末尾', '범위 내 클립은 범위가 0초부터 시작하도록 이동하고, 경계를 넘는 클립은 경계에서 잘립니다. 범위와 썸네일 제작에서 사용하는 소재와 메인 음원의 해당 부분만 포함됩니다. 내보낸 ZIP은 일반 프로젝트로 단독으로 열 수 있고, 이어지는 부분은 「불러오기」의 「이어지는 부분 연결…」로 원래 끝에 다시 붙일 수 있습니다'],
  '切り出して保存': ['Export range', '导出区间', '구간 내보내기'],
  '切り出し範囲が正しくありません': ['Invalid export range', '导出范围不正确', '내보내기 범위가 올바르지 않습니다'],
  '区間を切り出してプロジェクトZIPを生成中...': ['Exporting the range as a project ZIP...', '正在将区间导出为项目 ZIP...', '구간을 프로젝트 ZIP으로 내보내는 중...'],
  '区間の切り出しを準備中...': ['Preparing the range export...', '正在准备区间导出...', '구간 내보내기 준비 중...'],
  '連結するプロジェクトZIPを読み込み中...': ['Loading the project ZIP to append...', '正在读取要连接的项目 ZIP...', '연결할 프로젝트 ZIP을 읽는 중...'],
  'プロジェクトZIPではないため連結できません': ['Not a project ZIP, so it cannot be appended', '不是项目 ZIP，无法连接', '프로젝트 ZIP이 아니어서 연결할 수 없습니다'],
  '音源の連結': ['Chain audio', '音源连接', '음원 연결'],
  'ファイルを追加': ['Add file', '添加文件', '파일 추가'],
  '音源を差し替え…': ['Replace audio…', '替换音源…', '음원 교체…'],
  '音源を読み込む': ['Load audio', '读取音源', '음원 불러오기'],
  '配置はそのまま残るため、タイミングがずれる可能性があります': ['Placement stays as-is, so timing may drift', '布局保持不变，时机可能会偏移', '배치가 그대로 남으므로 타이밍이 어긋날 수 있습니다'],
  'MP3 / M4A(AAC) 推奨。動画ファイルからも読み込めます': ['MP3 / M4A (AAC) recommended. Can also load from video files', '推荐 MP3 / M4A(AAC)。也可从视频文件读取', 'MP3 / M4A(AAC) 권장. 동영상 파일에서도 불러올 수 있습니다'],
  'プロジェクトをZIP保存': ['Save project as ZIP', '将项目保存为 ZIP', '프로젝트를 ZIP으로 저장'],
  '定義JSONと素材・音源をまとめて保存（あとで「読込」で開ける）': ['Saves the definition JSON with assets and audio (open later via "Load")', '将定义 JSON 与素材・音源一起保存（之后可用“读取”打开）', '정의 JSON과 소재・음원을 모아 저장 (나중에 「불러오기」로 열 수 있음)'],
  'project.json だけ保存': ['Save project.json only', '仅保存 project.json', 'project.json만 저장'],
  '素材・音源なしの軽い定義JSON（AIへの共有・差分確認向け）': ['Lightweight definition JSON without assets/audio (for sharing with AI / diffing)', '不含素材・音源的轻量定义 JSON（用于分享给 AI・对比差异）', '소재・음원 없는 가벼운 정의 JSON (AI 공유・차이 확인용)'],
  'グループごとに分割して保存': ['Save split by group', '按分组分割保存', '그룹별로 분할 저장'],
  'groups/ にグループ単位のJSONを分けたZIP': ['ZIP with per-group JSON in groups/', '在 groups/ 中按分组拆分 JSON 的 ZIP', 'groups/에 그룹 단위 JSON을 나눈 ZIP'],
  'ブラウザに今すぐ自動保存': ['Auto-save to browser now', '立即自动保存到浏览器', '지금 브라우저에 자동 저장'],
  '次に開いたときに復元できるよう、このブラウザ内に保存': ['Saves inside this browser so it can be restored next time', '保存在此浏览器内，以便下次打开时恢复', '다음에 열 때 복원할 수 있도록 이 브라우저에 저장'],
  'グループパッチ・素材パックを書き出す…': ['Export group patch / asset pack…', '导出分组补丁・素材包…', '그룹 패치・소재 팩 내보내기…'],
  '分割管理画面で、グループや素材を選んで書き出し': ['Choose groups or assets to export in the split manager', '在分割管理画面中选择分组或素材导出', '분할 관리 화면에서 그룹이나 소재를 골라 내보내기'],
  'リグパックを書き出す…': ['Export rig pack…', '导出骨架包…', '리그 팩 내보내기…'],
  'リグ組立画面で、キャラクターを丸ごとZIPに': ['Pack a whole character into a ZIP in the rig assembly screen', '在骨架组装画面中把角色整体打包为 ZIP', '리그 조립 화면에서 캐릭터를 통째로 ZIP으로'],
  '動画を書き出す（MP4）': ['Export video (MP4)', '导出视频（MP4）', '동영상 내보내기 (MP4)'],
  '解像度・fps・範囲・透過を選んでアニメーション画像に': ['Make an animated image with chosen resolution, fps, range and transparency', '选择分辨率・fps・范围・透明度导出为动画图片', '해상도・fps・범위・투명을 골라 애니메이션 이미지로'],
  '今の画面を画像で保存（PNG）': ['Save current frame as image (PNG)', '将当前画面保存为图片（PNG）', '현재 화면을 이미지로 저장 (PNG)'],
  'AI確認用の動画・プロンプト…': ['AI review video / prompts…', 'AI 审核视频・提示词…', 'AI 확인용 동영상・프롬프트…'],
  'AIループ画面（AI向け高速書き出し・仕様コピー）': ['AI Loop screen (fast export for AI, spec copy)', 'AI 循环画面（面向 AI 的快速导出・复制规格）', 'AI 루프 화면 (AI용 고속 내보내기・사양 복사)'],
  '音源を差し替え（注意を表示します）': ['Replace audio (shows a warning)', '替换音源（会显示注意事项）', '음원 교체 (주의사항을 표시합니다)'],
  '閉じる (Esc)': ['Close (Esc)', '关闭 (Esc)', '닫기 (Esc)'],
  '＋素材追加': ['＋Add assets', '＋添加素材', '＋소재 추가'],
  '素材追加の専用画面（まとめて・名前を付けて追加）': ['Dedicated add-assets screen (add several at once, with names)', '专用添加素材画面（批量・命名添加）', '소재 추가 전용 화면 (한꺼번에・이름을 붙여 추가)'],
  '🧍 リグ単位で前後を決める（パーツは相対で追従）': ['🧍 Order by rig (parts follow relatively)', '🧍 以骨架为单位决定前后（部件相对跟随）', '🧍 리그 단위로 앞뒤 결정 (파츠는 상대적으로 따라감)'],
  '音源をiPhoneでも読めるAAC (.m4a) に変換中...': ['Converting audio to AAC (.m4a) readable on iPhone...', '正在将音源转换为 iPhone 可读取的 AAC (.m4a)...', '음원을 iPhone에서도 읽을 수 있는 AAC (.m4a)로 변환 중...'],
  '目的:': ['Purpose:', '目的:', '목적:'],
  '範囲': ['Range', '范围', '범위'],
};

// Dynamic regex rules for numbers / variables
const PATTERN_RULES = [
  // --- v8.2.2 画面サイズの確認・解像度の選択肢 ---
  [
    /^読み込んだ元のファイルは (\d+)×(\d+) でした。$/,
    (m, l) =>
      l === 'en'
        ? `The original file you loaded was ${m[1]}×${m[2]}.`
        : l === 'zh'
          ? `读取时的原文件为 ${m[1]}×${m[2]}。`
          : `불러온 원본 파일은 ${m[1]}×${m[2]}이었습니다.`,
  ],
  [
    /^(横長|縦長|正方形) (\d+×\d+) (にする|のまま)$/,
    (m, l) => {
      const shape = {
        横長: ['landscape', '横屏', '가로'],
        縦長: ['portrait', '竖屏', '세로'],
        正方形: ['square', '方形', '정사각형'],
      }[m[1]];
      const keep = m[3] === 'のまま';
      if (l === 'en') return `${keep ? 'Keep' : 'Use'} ${shape[0]} ${m[2]}`;
      if (l === 'zh') return `${keep ? '保持' : '改为'}${shape[1]} ${m[2]}`;
      return `${shape[2]} ${m[2]}${keep ? ' 유지' : '로 변경'}`;
    },
  ],
  [
    /^(\d+×\d+) \((超軽量|軽量|標準・推奨|高画質|原寸HD|HD)\)$/,
    (m, l) => {
      const label = {
        超軽量: ['Ultra Light', '超轻量', '초경량'],
        軽量: ['Light', '轻量', '경량'],
        '標準・推奨': ['Standard', '标准・推荐', '표준·추천'],
        高画質: ['High Quality', '高画质', '고화질'],
        原寸HD: ['Full HD', '原尺寸HD', '원본 HD'],
        HD: ['HD', 'HD', 'HD'],
      }[m[2]];
      return `${m[1]} (${label[l === 'en' ? 0 : l === 'zh' ? 1 : 2]})`;
    },
  ],
  // --- v8.2.1 動画の読み込み状態 ---
  [/^読込中 (\d+)%$/, (m, l) => (l === 'en' ? `Loading ${m[1]}%` : l === 'zh' ? `读取中 ${m[1]}%` : `불러오는 중 ${m[1]}%`)],
  [/^動画を読み込み中 (\d+)%$/, (m, l) => (l === 'en' ? `Loading video ${m[1]}%` : l === 'zh' ? `正在读取视频 ${m[1]}%` : `동영상 불러오는 중 ${m[1]}%`)],
  [
    /^この端末では読めない動画の形式です（(.+)）。H\.264 の MP4 に変換すると使えます$/,
    (m, l) =>
      l === 'en'
        ? `This device cannot read this video format (${m[1]}). Convert it to an H.264 MP4 to use it`
        : l === 'zh'
        ? `此设备无法读取该视频格式（${m[1]}）。转换为 H.264 的 MP4 即可使用`
        : `이 기기에서 읽을 수 없는 동영상 형식입니다(${m[1]}). H.264 MP4로 변환하면 사용할 수 있습니다`,
  ],
  [
    /^動画「(.+)」: (.+)$/,
    (m, l) => {
      const why = translateText(m[2], l);
      return l === 'en' ? `Video "${m[1]}": ${why}` : l === 'zh' ? `视频“${m[1]}”：${why}` : `동영상 "${m[1]}": ${why}`;
    },
  ],
  // --- v8.1.21 比較キャンバスのシェア結果表示 ---
  [
    /^シェアはキャンセルされました（(.+)）。シートが出ずにこの表示になった場合は、ファイルが大きすぎる等で開けなかった可能性があります。ダウンロードも試してください$/,
    (m, l) =>
      l === 'en'
        ? `Sharing was cancelled (${m[1]}). If this appeared without the share sheet opening, the file may have been too large to share. Please also try downloading`
        : l === 'zh'
          ? `分享已取消（${m[1]}）。如果没有出现分享面板就显示此消息，可能是文件过大无法打开。也请尝试下载`
          : `공유가 취소되었습니다（${m[1]}）. 시트가 나타나지 않고 이 표시가 나왔다면 파일이 너무 커서 열지 못했을 수 있습니다. 다운로드도 시도해 주세요`,
  ],
  [
    /^シェアできませんでした（(.+): (.+)）。ダウンロードボタンから保存してください$/,
    (m, l) =>
      l === 'en'
        ? `Could not share (${m[1]}: ${m[2]}). Please save it with the Download button`
        : l === 'zh'
          ? `无法分享（${m[1]}: ${m[2]}）。请通过下载按钮保存`
          : `공유하지 못했습니다（${m[1]}: ${m[2]}）. 다운로드 버튼으로 저장해 주세요`,
  ],
  // --- v8.4.0 しなるボーン ---
  [
    /^しなりのキー @ ([\d.]+)s$/,
    (m, l) => (l === 'en' ? `Bend key @ ${m[1]}s` : l === 'zh' ? `弯曲关键帧 @ ${m[1]}s` : `휨 키 @ ${m[1]}s`),
  ],
  // --- v8.2.0 この色に染める ---
  [
    /^似た色のパーツ (\d+) 個も同じ色に染めました$/,
    (m, l) => (l === 'en' ? `Also dyed ${m[1]} part(s) with similar colors` : l === 'zh' ? `已将 ${m[1]} 个相近颜色的部件染成同样的颜色` : `비슷한 색의 파츠 ${m[1]}개도 같은 색으로 염색했습니다`),
  ],
  // --- v8.1.13 切り替えを変形でつなぐ ---
  [
    /^子パーツ (\d+) 個も一緒に動きます$/,
    (m, l) => (l === 'en' ? `${m[1]} child part(s) move together` : l === 'zh' ? `${m[1]} 个子部件会一起动` : `하위 파츠 ${m[1]}개도 함께 움직입니다`),
  ],
  [
    /^いまの切替: ([\s\S]*)$/,
    (m, l) => (l === 'en' ? `Current swap: ${m[1]}` : l === 'zh' ? `当前切换: ${m[1]}` : `현재 전환: ${m[1]}`),
  ],
  // --- v8.1.12 画像の中身の確認 ---
  [
    /^消えていた絵 (\d+) 点を入れ直しました$/,
    (m, l) =>
      l === 'en' ? `Restored ${m[1]} image(s) that had gone blank` : l === 'zh' ? `已恢复 ${m[1]} 张消失的图片` : `사라졌던 이미지 ${m[1]}점을 복구했습니다`,
  ],
  [
    /^絵 (\d+) 点の中身が消えています$/,
    (m, l) =>
      l === 'en' ? `${m[1]} image(s) have lost their contents` : l === 'zh' ? `有 ${m[1]} 张图片的内容已丢失` : `이미지 ${m[1]}점의 내용이 사라졌습니다`,
  ],
  [
    /^このファイルの絵は (\d+) 点が空です$/,
    (m, l) =>
      l === 'en' ? `${m[1]} image(s) in this file are empty` : l === 'zh' ? `此文件中有 ${m[1]} 张图片是空的` : `이 파일의 이미지 ${m[1]}점이 비어 있습니다`,
  ],
  // --- Split save / catalog / AI request / usage video (v7.0.22) ---
  [
    /^(.+)（実体が無い素材(\d+)点は未収録として記録）$/,
    (m, l) =>
      l === 'en'
        ? `${translateText(m[1], l)} (${m[2]} asset(s) with no data recorded as not included)`
        : l === 'zh'
          ? `${translateText(m[1], l)}（${m[2]} 个无实体素材已记录为未收录）`
          : `${translateText(m[1], l)} (실체가 없는 소재 ${m[2]}점은 미수록으로 기록)`,
  ],
  [
    /^分割保存エラー: (.+)（(\d+)パートはダウンロード済み）$/,
    (m, l) =>
      l === 'en'
        ? `Split save error: ${translateText(m[1], l)} (${m[2]} part(s) already downloaded)`
        : l === 'zh'
          ? `分割保存错误: ${translateText(m[1], l)}（已下载 ${m[2]} 段）`
          : `분할 저장 오류: ${translateText(m[1], l)} (${m[2]}개 파트는 다운로드 완료)`,
  ],
  [
    /^AI共有用の分割保存を生成中\.\.\. \(目標 (\d+)MB\)$/,
    (m, l) =>
      l === 'en'
        ? `Generating the split save for AI sharing... (target ${m[1]}MB)`
        : l === 'zh'
          ? `正在生成为 AI 共享的分割保存...（目标 ${m[1]}MB）`
          : `AI 공유용 분할 저장 생성 중... (목표 ${m[1]}MB)`,
  ],
  [
    /^分割保存しました（(\d+)パート \/ 各パートに全体カタログ catalog\.json 同梱）$/,
    (m, l) =>
      l === 'en'
        ? `Split save complete (${m[1]} parts, each with the whole-project catalog.json)`
        : l === 'zh'
          ? `分割保存完成（共 ${m[1]} 段，每段附带完整目录 catalog.json）`
          : `분할 저장 완료 (${m[1]}개 파트, 각 파트에 전체 카탈로그 catalog.json 포함)`,
  ],
  [
    /^分割保存しました（(\d+)パート）。ただし (.+) は最小構成でも目標 (\d+)MB を超えました$/,
    (m, l) =>
      l === 'en'
        ? `Split save complete (${m[1]} parts). However, ${m[2]} exceeds the ${m[3]}MB target even at its minimum contents`
        : l === 'zh'
          ? `分割保存完成（共 ${m[1]} 段）。但 ${m[2]} 即使是最小构成也超过了 ${m[3]}MB 目标`
          : `분할 저장 완료 (${m[1]}개 파트). 단, ${m[2]}는 최소 구성으로도 목표 ${m[3]}MB를 초과했습니다`,
  ],
  [
    /^素材パックを分割保存しました（(\d+)パック \/ 各パックに全体カタログ catalog\.json 同梱）$/,
    (m, l) =>
      l === 'en'
        ? `Asset packs saved (${m[1]} packs, each with the whole-project catalog.json)`
        : l === 'zh'
          ? `素材包分割保存完成（共 ${m[1]} 包，每包附带完整目录 catalog.json）`
          : `소재 팩 분할 저장 완료 (${m[1]}개 팩, 각 팩에 전체 카탈로그 catalog.json 포함)`,
  ],
  [
    /^素材パックを分割保存しました（(\d+)パック）。ただし (.+) は単体素材が大きいため目標 (\d+)MB を超えました$/,
    (m, l) =>
      l === 'en'
        ? `Asset packs saved (${m[1]} packs). However, ${m[2]} exceeds the ${m[3]}MB target because a single asset is larger than the target`
        : l === 'zh'
          ? `素材包分割保存完成（共 ${m[1]} 包）。但 ${m[2]} 因单个素材过大而超过了 ${m[3]}MB 目标`
          : `소재 팩 분할 저장 완료 (${m[1]}개 팩). 단, ${m[2]}는 소재 하나가 커서 목표 ${m[3]}MB를 초과했습니다`,
  ],
  [
    /^分割保存エラー: (.+)$/,
    (m, l) =>
      l === 'en' ? `Split save error: ${translateText(m[1], l)}` : l === 'zh' ? `分割保存错误: ${translateText(m[1], l)}` : `분할 저장 오류: ${translateText(m[1], l)}`,
  ],
  [
    /^AIリクエスト実行エラー: (.+)$/,
    (m, l) =>
      l === 'en' ? `AI request error: ${translateText(m[1], l)}` : l === 'zh' ? `AI 请求执行错误: ${translateText(m[1], l)}` : `AI 요청 실행 오류: ${translateText(m[1], l)}`,
  ],
  [
    /^AIリクエストの形式エラー: (.+)$/,
    (m, l) =>
      l === 'en' ? `AI request format error: ${translateText(m[1], l)}` : l === 'zh' ? `AI 请求格式错误: ${translateText(m[1], l)}` : `AI 요청 형식 오류: ${translateText(m[1], l)}`,
  ],
  [
    /^AIリクエスト実行が完了しました（生成 (\d+)件・注意 (\d+)件）$/,
    (m, l) =>
      l === 'en'
        ? `AI request completed (${m[1]} created, ${m[2]} note(s))`
        : l === 'zh'
          ? `AI 请求执行完成（生成 ${m[1]} 项・注意 ${m[2]} 项）`
          : `AI 요청 실행 완료 (생성 ${m[1]}건・주의 ${m[2]}건)`,
  ],
  [
    /^「(.+)」はタイムライン上で使われていないため、使用箇所動画を作れません$/,
    (m, l) =>
      l === 'en'
        ? `"${m[1]}" is not used on the timeline, so a usage video cannot be made`
        : l === 'zh'
          ? `「${m[1]}」未在时间线中使用，无法生成使用片段视频`
          : `「${m[1]}」은(는) 타임라인에서 사용되지 않아 사용 구간 동영상을 만들 수 없습니다`,
  ],
  [
    /^使用箇所だけのAI確認用動画を書き出しました \((.+) \| (\d+)区間・合計 ([\d.]+)秒）$/,
    (m, l) =>
      l === 'en'
        ? `Exported the usage-only AI review video (${m[1]} | ${m[2]} ranges, ${m[3]} s total)`
        : l === 'zh'
          ? `已导出仅使用片段的 AI 确认视频（${m[1]} | ${m[2]} 段・共 ${m[3]} 秒）`
          : `사용 구간만 이은 AI 확인용 동영상을 내보냈습니다 (${m[1]} | ${m[2]}개 구간・합계 ${m[3]}초)`,
  ],
  [
    /^([\d.]+)〜([\d.]+)秒 \/ クリップ(\d+)件・素材(\d+)点$/,
    (m, l) =>
      l === 'en'
        ? `${m[1]}–${m[2]} s / ${m[3]} clips, ${m[4]} assets`
        : l === 'zh'
          ? `${m[1]}〜${m[2]} 秒 / ${m[3]} 个片段・${m[4]} 个素材`
          : `${m[1]}〜${m[2]}초 / 클립 ${m[3]}건・소재 ${m[4]}점`,
  ],
  [
    /^(動画|音声|画像|混合) \/ 素材(\d+)点$/,
    (m, l) => {
      const kind =
        l === 'en'
          ? { '動画': 'Video', '音声': 'Audio', '画像': 'Image', '混合': 'Mixed' }[m[1]]
          : l === 'zh'
            ? { '動画': '视频', '音声': '音频', '画像': '图像', '混合': '混合' }[m[1]]
            : { '動画': '동영상', '音声': '오디오', '画像': '이미지', '混合': '혼합' }[m[1]];
      return l === 'en' ? `${kind} / ${m[2]} assets` : l === 'zh' ? `${kind} / ${m[2]} 个素材` : `${kind} / 소재 ${m[2]}점`;
    },
  ],
  [
    /^約([\d.]+MB)$/,
    (m, l) => (l === 'en' ? `~${m[1]}` : l === 'zh' ? `约${m[1]}` : `약 ${m[1]}`),
  ],
  [
    /^使用箇所 (\d+)件（重なりをまとめて (\d+)区間）・合計 ([\d.]+)秒を、本編と同じ見た目・音声ミックスで繋げて書き出します。$/,
    (m, l) =>
      l === 'en'
        ? `Exports ${m[1]} usage(s) (merged into ${m[2]} range(s)), ${m[3]} s in total, joined with the same visuals and audio mix as the main export.`
        : l === 'zh'
          ? `将 ${m[1]} 处使用片段（重叠合并为 ${m[2]} 段）共 ${m[3]} 秒，以与正式导出相同的画面和音频混音拼接导出。`
          : `사용 구간 ${m[1]}건(겹침을 합쳐 ${m[2]}개 구간) 합계 ${m[3]}초를 본편과 같은 화면·오디오 믹스로 이어 붙여 내보냅니다.`,
  ],
  [
    /^差分パック: (.+)（素材 (\d+)点(?: \/ 指定区間の使用クリップ (\d+)件)? \/ 約([\d.]+MB)）$/,
    (m, l) =>
      l === 'en'
        ? `Diff pack: ${m[1]} (${m[2]} assets${m[3] ? ` / ${m[3]} clips in the requested ranges` : ''} / ~${m[4]})`
        : l === 'zh'
          ? `差异包: ${m[1]}（${m[2]} 个素材${m[3] ? ` / 指定区段内的使用片段 ${m[3]} 个` : ''} / 约${m[4]}）`
          : `차분 팩: ${m[1]}(소재 ${m[2]}점${m[3] ? ` / 지정 구간 사용 클립 ${m[3]}건` : ''} / 약 ${m[4]})`,
  ],
  [
    /^見つからない素材ID: (.+)$/,
    (m, l) =>
      l === 'en' ? `Asset IDs not found: ${m[1]}` : l === 'zh' ? `未找到的素材 ID: ${m[1]}` : `찾을 수 없는 소재 ID: ${m[1]}`,
  ],
  [
    /^使用箇所動画: (.+)\.mp4（「(.+)」使用箇所 (\d+)件・(\d+)区間・合計 ([\d.]+)秒 \/ 約([\d.]+MB)）$/,
    (m, l) =>
      l === 'en'
        ? `Usage video: ${m[1]}.mp4 ("${m[2]}" used ${m[3]} time(s) in ${m[4]} range(s), ${m[5]} s total / ~${m[6]})`
        : l === 'zh'
          ? `使用片段视频: ${m[1]}.mp4（「${m[2]}」使用 ${m[3]} 处・${m[4]} 段・共 ${m[5]} 秒 / 约${m[6]}）`
          : `사용 구간 동영상: ${m[1]}.mp4(「${m[2]}」 사용 ${m[3]}건・${m[4]}개 구간・합계 ${m[5]}초 / 약 ${m[6]})`,
  ],
  [
    /^使用箇所動画: 素材ID (.+) は見つかりません$/,
    (m, l) =>
      l === 'en'
        ? `Usage video: asset ID ${m[1]} was not found`
        : l === 'zh'
          ? `使用片段视频: 未找到素材 ID ${m[1]}`
          : `사용 구간 동영상: 소재 ID ${m[1]}을(를) 찾을 수 없습니다`,
  ],
  [
    /^(.+) は素材IDの配列で指定してください$/,
    (m, l) =>
      l === 'en'
        ? `Specify ${m[1]} as an array of asset IDs`
        : l === 'zh'
          ? `请将 ${m[1]} 指定为素材 ID 数组`
          : `${m[1]}은(는) 소재 ID 배열로 지정하세요`,
  ],
  [
    /^(.+) に有効な素材IDがありません$/,
    (m, l) =>
      l === 'en'
        ? `${m[1]} contains no valid asset IDs`
        : l === 'zh'
          ? `${m[1]} 中没有有效的素材 ID`
          : `${m[1]}에 유효한 소재 ID가 없습니다`,
  ],
  [
    /^使用箇所だけの動画は高速方式（WebCodecs）でのみ書き出せます：(.+)$/,
    (m, l) =>
      l === 'en'
        ? `Usage-only videos can only be exported with the fast engine (WebCodecs): ${translateText(m[1], l)}`
        : l === 'zh'
          ? `仅使用片段的视频只能用高速方式（WebCodecs）导出：${translateText(m[1], l)}`
          : `사용 구간만의 동영상은 고속 방식(WebCodecs)으로만 내보낼 수 있습니다: ${translateText(m[1], l)}`,
  ],
  [
    /^パート (\d+)\/(\d+): (.+)$/,
    (m, l) =>
      l === 'en' ? `Part ${m[1]}/${m[2]}: ${translateText(m[3], l)}` : l === 'zh' ? `第 ${m[1]}/${m[2]} 段: ${translateText(m[3], l)}` : `파트 ${m[1]}/${m[2]}: ${translateText(m[3], l)}`,
  ],
  [
    /^パック (\d+)\/(\d+): (.+)$/,
    (m, l) =>
      l === 'en' ? `Pack ${m[1]}/${m[2]}: ${translateText(m[3], l)}` : l === 'zh' ? `第 ${m[1]}/${m[2]} 包: ${translateText(m[3], l)}` : `팩 ${m[1]}/${m[2]}: ${translateText(m[3], l)}`,
  ],
  // --- Patch stillsMode merge skip warning (v7.0.19) ---
  [
    /^stillsMode: "merge" — IDが重なる静止画 (\d+) 件は既存を優先して追加しませんでした$/,
    (m, l) =>
      l === 'en'
        ? `stillsMode: "merge" — ${m[1]} still(s) with duplicate IDs were skipped in favor of the existing ones`
        : l === 'zh'
          ? `stillsMode: "merge" — ${m[1]} 个 ID 重复的静止画已优先保留现有项而未添加`
          : `stillsMode: "merge" — ID가 겹치는 정지 이미지 ${m[1]}건은 기존 항목을 우선해 추가하지 않았습니다`,
  ],
  // --- Asset manager: single-usage swap notice (v7.0.12) ---
  [
    /^使用箇所 #(\d+) を「(.+)」に差し替えました$/,
    (m, l) =>
      l === 'en'
        ? `Replaced usage #${m[1]} with "${m[2]}"`
        : l === 'zh'
          ? `已将使用处 #${m[1]} 替换为「${m[2]}」`
          : `사용 구간 #${m[1]}을(를) 「${m[2]}」로 교체했습니다`,
  ],
  // --- Export video pre-extraction progress (v7.0.11) ---
  [
    /^動画素材を展開中 \((\d+)\/(\d+)件\)\.\.\.$/,
    (m, l) =>
      l === 'en'
        ? `Extracting video assets (${m[1]}/${m[2]})...`
        : l === 'zh'
          ? `正在展开视频素材 (${m[1]}/${m[2]})...`
          : `동영상 소재 전개 중 (${m[1]}/${m[2]})...`,
  ],
  // --- Project range slice / append (v6.20.30) ---
  [
    /^全体 ([\d.]+)秒$/,
    (m, l) => (l === 'en' ? `Total ${m[1]}s` : l === 'zh' ? `总长 ${m[1]}秒` : `전체 ${m[1]}초`),
  ],
  [
    /^切り出す長さ: ([\d.]+)秒$/,
    (m, l) => (l === 'en' ? `Range length: ${m[1]}s` : l === 'zh' ? `导出长度: ${m[1]}秒` : `내보낼 길이: ${m[1]}초`),
  ],
  [
    /^区間を切り出して保存しました \((.+) \| ([\d.]+)秒〜([\d.]+)秒 \/ クリップ(\d+)件・素材(\d+)点\)$/,
    (m, l) =>
      l === 'en'
        ? `Exported the range (${m[1]} | ${m[2]}s-${m[3]}s / ${m[4]} clips, ${m[5]} assets)`
        : l === 'zh'
          ? `已将区间另存为项目 (${m[1]} | ${m[2]}秒〜${m[3]}秒 / ${m[4]} 个剪辑・${m[5]} 个素材)`
          : `구간을 프로젝트로 저장했습니다 (${m[1]} | ${m[2]}초~${m[3]}초 / 클립 ${m[4]}개・소재 ${m[5]}개)`,
  ],
  [
    /^続きを連結しました \((.+)\): クリップ(\d+)件・素材(\d+)点(?:・サムネイル(\d+)件)?(?:・リファレンス(\d+)件)?を追加（合計 ([\d.]+)秒）(?:。IDの重なり (\d+)件は相手側を振り直しました)?(?:。リファレンス上限（50件・全体32MB）のため(\d+)件は連結できませんでした)?$/,
    (m, l) => {
      const stillsPart = m[4]
        ? l === 'en'
          ? ` and ${m[4]} thumbnails`
          : l === 'zh'
            ? `・${m[4]} 个缩略图`
            : `・썸네일 ${m[4]}개`
        : '';
      const refsPart = m[5]
        ? l === 'en'
          ? ` and ${m[5]} references`
          : l === 'zh'
            ? `・${m[5]} 个参考资料`
            : `・레퍼런스 ${m[5]}개`
        : '';
      let out =
        l === 'en'
          ? `Appended the continuation (${m[1]}): added ${m[2]} clips, ${m[3]} assets${stillsPart}${refsPart} (total ${m[6]}s)`
          : l === 'zh'
            ? `已连接后续部分 (${m[1]})：新增 ${m[2]} 个剪辑・${m[3]} 个素材${stillsPart}${refsPart}（总长 ${m[6]}秒）`
            : `이어지는 부분을 연결했습니다 (${m[1]}): 클립 ${m[2]}개・소재 ${m[3]}개${stillsPart}${refsPart} 추가 (합계 ${m[6]}초)`;
      if (m[7]) {
        out +=
          l === 'en'
            ? `. ${m[7]} colliding IDs were re-minted on the incoming side`
            : l === 'zh'
              ? `。${m[7]} 个重复 ID 已为对方重新编号`
              : `. 겹친 ID ${m[7]}건은 상대측에서 재발급했습니다`;
      }
      if (m[8]) {
        out +=
          l === 'en'
            ? `. ${m[8]} references could not be appended due to the reference limit (50 items, 32MB total)`
            : l === 'zh'
              ? `。因参考资料上限（50件・总计32MB），${m[8]} 个未能连接`
              : `. 레퍼런스 상한(50개·전체 32MB) 때문에 ${m[8]}개는 연결하지 못했습니다`;
      }
      return out;
    },
  ],
  [
    /^切り出し範囲が正しくありません（開始 (.+)秒 〜 終了 (.+)秒 \/ 全体 ([\d.]+)秒）$/,
    (m, l) =>
      l === 'en'
        ? `Invalid export range (start ${m[1]}s - end ${m[2]}s / total ${m[3]}s)`
        : l === 'zh'
          ? `导出范围不正确（开始 ${m[1]}秒 〜 结束 ${m[2]}秒 / 总长 ${m[3]}秒）`
          : `내보내기 범위가 올바르지 않습니다 (시작 ${m[1]}초 ~ 종료 ${m[2]}초 / 전체 ${m[3]}초)`,
  ],
  [
    /^連結エラー: (.+)$/,
    (m, l) => {
      const detail =
        m[1] === 'プロジェクトZIPではないため連結できません'
          ? l === 'en'
            ? 'Not a project ZIP, so it cannot be appended'
            : l === 'zh'
              ? '不是项目 ZIP，无法连接'
              : '프로젝트 ZIP이 아니어서 연결할 수 없습니다'
          : m[1];
      return l === 'en' ? `Append error: ${detail}` : l === 'zh' ? `连接错误: ${detail}` : `연결 오류: ${detail}`;
    },
  ],
  [
    /^区間の切り出しエラー: (.+)$/,
    (m, l) => (l === 'en' ? `Range export error: ${m[1]}` : l === 'zh' ? `区间导出错误: ${m[1]}` : `구간 내보내기 오류: ${m[1]}`),
  ],
  [
    /^続きを連結中\.\.\. \((.+)\)$/,
    (m, l) => (l === 'en' ? `Appending the continuation... (${m[1]})` : l === 'zh' ? `正在连接后续部分... (${m[1]})` : `이어지는 부분을 연결하는 중... (${m[1]})`),
  ],
  // --- Load log version lines (v6.20.9) ---
  [
    /^落ちたときのバージョン: (.+)$/,
    (m, l) => (l === 'en' ? `Version when it stopped: ${m[1]}` : l === 'zh' ? `停止时的版本: ${m[1]}` : `멈췄을 때의 버전: ${m[1]}`),
  ],
  [
    /^現在のバージョン: (.+)$/,
    (m, l) => (l === 'en' ? `Current version: ${m[1]}` : l === 'zh' ? `当前版本: ${m[1]}` : `현재 버전: ${m[1]}`),
  ],
  // v7.0.2: 現セッション記録ビューアのバージョン行
  [
    /^バージョン: (.+)$/,
    (m, l) => (l === 'en' ? `Version: ${m[1]}` : l === 'zh' ? `版本: ${m[1]}` : `버전: ${m[1]}`),
  ],
  [
    /^\[読込\] バージョン: (.+)（落ちたとき） \/ 現在: (.+)$/,
    (m, l) => (l === 'en' ? `[Load] Version: ${m[1]} (when it stopped) / Current: ${m[2]}` : l === 'zh' ? `[加载] 版本: ${m[1]}（停止时） / 当前: ${m[2]}` : `[불러오기] 버전: ${m[1]} (멈췄을 때) / 현재: ${m[2]}`),
  ],
  // --- Session watchdog popup rows (v6.20.13) ---
  [
    /^最後の節目: (.+)$/,
    (m, l) => (l === 'en' ? `Last milestone: ${m[1]}` : l === 'zh' ? `最后的节点: ${m[1]}` : `마지막 지점: ${m[1]}`),
  ],
  [
    /^最終生存時刻: (.+)$/,
    (m, l) => (l === 'en' ? `Last alive: ${m[1]}` : l === 'zh' ? `最后存活时间: ${m[1]}` : `마지막 생존 시각: ${m[1]}`),
  ],
  [
    /^気になる所を耳で確認（(\d+)）$/,
    (m, l) => (l === 'en' ? `Check doubtful spots by ear (${m[1]})` : l === 'zh' ? `用耳朵确认可疑处（${m[1]}）` : `신경 쓰이는 곳 귀로 확인 (${m[1]})`),
  ],
  [
    /^決定済み: (.+)$/,
    (m, l) => (l === 'en' ? `Decided: ${m[1]}` : l === 'zh' ? `已决定: ${m[1]}` : `결정됨: ${m[1]}`),
  ],
  [
    /^(\S+) を (.+) に決めました$/,
    (m, l) => (l === 'en' ? `Set ${m[1]} to ${m[2]}` : l === 'zh' ? `已将 ${m[1]} 定为 ${m[2]}` : `${m[1]}을(를) ${m[2]}로 결정했습니다`),
  ],
  [
    /^正解メロディを読み込みました（(\d+)音）。もう一度「分析する」を押してください$/,
    (m, l) => (l === 'en' ? `Loaded the reference melody (${m[1]} notes). Press "Analyze" again.` : l === 'zh' ? `已读取参考旋律（${m[1]}个音）。请再按一次「分析」。` : `정답 멜로디를 불러왔습니다 (${m[1]}음). 다시 「분석하기」를 누르세요.`),
  ],
  [
    /^アプリの提案値を(\d+)区間に反映しました（細かい補正 (\d+)か所）。聞き比べて確認してください$/,
    (m, l) => (l === 'en' ? `Applied suggestions to ${m[1]} sections (${m[2]} fine edits). Please check by listening.` : l === 'zh' ? `已将建议值应用到${m[1]}个区间（细部修正${m[2]}处）。请试听确认。` : `제안값을 ${m[1]}구간에 반영했습니다 (세부 보정 ${m[2]}곳). 들어 보고 확인하세요.`),
  ],
  [
    /^音階分析が完了しました（推定キー: (.+) \/ (\d+)区間）$/,
    (m, l) => (l === 'en' ? `Pitch analysis complete (key: ${m[1]} / ${m[2]} sections)` : l === 'zh' ? `音阶分析完成（推测调性: ${m[1]} / ${m[2]}个区间）` : `음계 분석 완료 (추정 키: ${m[1]} / ${m[2]}구간)`),
  ],
  [
    /^アプリの提案値を(\d+)区間に反映しました（聞き比べて確認してください）$/,
    (m, l) => (l === 'en' ? `Applied suggestions to ${m[1]} sections (please check by listening)` : l === 'zh' ? `已将建议值应用到${m[1]}个区间（请试听确认）` : `제안값을 ${m[1]}구간에 반영했습니다 (들어 보고 확인하세요)`),
  ],
  [
    /^🗑 削除モードON（あと(\d+)秒で自動OFF）$/,
    (m, l) => (l === 'en' ? `🗑 Delete mode ON (auto off in ${m[1]}s)` : l === 'zh' ? `🗑 删除模式ON（${m[1]}秒后自动关闭）` : `🗑 삭제 모드 ON (${m[1]}초 후 자동 OFF)`),
  ],
  [
    /^画像（(.+)）・動画（(.+)、先頭(\d+)秒まで）・SE音声（(.+)、先頭(\d+)秒まで）。$/,
    (m, l) => (l === 'en' ? `Images (${m[1]}), videos (${m[2]}, first ${m[3]}s), SE audio (${m[4]}, first ${m[5]}s).` : l === 'zh' ? `图片（${m[1]}）・视频（${m[2]}，前 ${m[3]} 秒）・音效（${m[4]}，前 ${m[5]} 秒）。` : `이미지 (${m[1]})・동영상 (${m[2]}, 앞 ${m[3]}초까지)・효과음 (${m[4]}, 앞 ${m[5]}초까지).`),
  ],
  [
    /^対応していない形式のため外しました: (.+)$/,
    (m, l) => (l === 'en' ? `Removed unsupported files: ${m[1]}` : l === 'zh' ? `因格式不支持已移除: ${m[1]}` : `지원하지 않는 형식이라 제외했습니다: ${m[1]}`),
  ],
  [
    /^読み込めなかったもの（一覧に残しています）: (.+)$/,
    (m, l) => (l === 'en' ? `Could not load (kept in the list): ${m[1]}` : l === 'zh' ? `无法读取（保留在列表中）: ${m[1]}` : `불러오지 못한 것 (목록에 남겨 둠): ${m[1]}`),
  ],
  [
    /^読み込み中 (\d+)\/(\d+) ?(.*)$/,
    (m, l) => (l === 'en' ? `Loading ${m[1]}/${m[2]} ${m[3]}` : l === 'zh' ? `读取中 ${m[1]}/${m[2]} ${m[3]}` : `불러오는 중 ${m[1]}/${m[2]} ${m[3]}`),
  ],
  [
    /^これまでの名前: (.+)$/,
    (m, l) => (l === 'en' ? `Previous names: ${m[1]}` : l === 'zh' ? `以前的名称: ${m[1]}` : `이전 이름: ${m[1]}`),
  ],
  [
    /^([\d.]+) f\/s ／ (\d+)f を ([\d.]+)秒 ／ (\d+)×(\d+)$/,
    (m, l) => (l === 'en' ? `${m[1]} f/s / ${m[2]}f in ${m[3]}s / ${m[4]}×${m[5]}` : l === 'zh' ? `${m[1]} f/s ／ ${m[2]}帧用 ${m[3]}秒 ／ ${m[4]}×${m[5]}` : `${m[1]} f/s ／ ${m[2]}f를 ${m[3]}초 ／ ${m[4]}×${m[5]}`),
  ],
  [
    /^(並列なし|並列×\d+|並列なし（この端末では使わない）)((?:・[^・]+)+)$/,
    (m, l) => m[0].split('・').map((p) => translateText(p, l)).join(l === 'en' ? ' · ' : '・'),
  ],
  [
    /^並列描画を使えませんでした：(.+)$/,
    (m, l) => (l === 'en' ? `Parallel rendering not used: ${translateText(m[1], l)}` : l === 'zh' ? `未使用并行绘制：${translateText(m[1], l)}` : `병렬 렌더링을 쓰지 못했습니다: ${translateText(m[1], l)}`),
  ],
  [
    /^途中で並列描画をやめました：(.+)$/,
    (m, l) => (l === 'en' ? `Stopped parallel rendering midway: ${m[1]}` : l === 'zh' ? `中途停止了并行绘制：${m[1]}` : `도중에 병렬 렌더링을 멈췄습니다: ${m[1]}`),
  ],
  // --- v6.18.33: dynamic texts added in v6.17〜6.18 ---
  [
    /^(\d+)秒後$/,
    (m, l) => (l === 'en' ? `after ${m[1]}s` : l === 'zh' ? `${m[1]}秒后` : `${m[1]}초 후`),
  ],
  [
    /^目標(\d+)MB$/,
    (m, l) => (l === 'en' ? `Target ${m[1]}MB` : l === 'zh' ? `目标${m[1]}MB` : `목표 ${m[1]}MB`),
  ],
  [
    /^フレーム (\d+) \/ (\d+)$/,
    (m, l) => (l === 'en' ? `Frame ${m[1]} / ${m[2]}` : l === 'zh' ? `帧 ${m[1]} / ${m[2]}` : `프레임 ${m[1]} / ${m[2]}`),
  ],
  [
    /^(\d+)\/(\d+)フレーム$/,
    (m, l) => (l === 'en' ? `${m[1]}/${m[2]} frames` : l === 'zh' ? `${m[1]}/${m[2]}帧` : `${m[1]}/${m[2]}프레임`),
  ],
  [
    /^残り 約(.+)$/,
    (m, l) => (l === 'en' ? `About ${m[1]} left` : l === 'zh' ? `剩余约 ${m[1]}` : `남은 시간 약 ${m[1]}`),
  ],
  [
    /^中断から(\d+)回 再開しました（続きから書き出し中）$/,
    (m, l) => (l === 'en' ? `Resumed ${m[1]} time(s) after interruption (continuing)` : l === 'zh' ? `中断后已恢复 ${m[1]} 次（继续导出中）` : `중단 후 ${m[1]}회 재개했습니다 (이어서 내보내는 중)`),
  ],
  [
    /^前回の途中保存（(\d+)フレーム）の続きから書き出しています$/,
    (m, l) => (l === 'en' ? `Continuing from the previous partial save (${m[1]} frames)` : l === 'zh' ? `正在从上次中途保存（${m[1]}帧）继续导出` : `이전 중간 저장(${m[1]}프레임)에 이어서 내보내는 중`),
  ],
  [
    /^追加する素材 (\d+)点$/,
    (m, l) => (l === 'en' ? `Assets to add: ${m[1]}` : l === 'zh' ? `待添加素材 ${m[1]} 个` : `추가할 소재 ${m[1]}개`),
  ],
  [
    /^名前が重なっている素材が (\d+) 点あります。$/,
    (m, l) => (l === 'en' ? `${m[1]} asset(s) have duplicate names.` : l === 'zh' ? `有 ${m[1]} 个素材名称重复。` : `이름이 겹치는 소재가 ${m[1]}개 있습니다.`),
  ],
  [
    /^元のファイル: (.+)（(\d+)KB）$/,
    (m, l) => (l === 'en' ? `Original file: ${m[1]} (${m[2]}KB)` : l === 'zh' ? `原文件: ${m[1]}（${m[2]}KB）` : `원본 파일: ${m[1]} (${m[2]}KB)`),
  ],
  [
    /^(\d+)点を追加しました（(\d+)点は先頭(\d+)秒に自動トリム）。$/,
    (m, l) => (l === 'en' ? `Added ${m[1]} (${m[2]} trimmed to the first ${m[3]}s).` : l === 'zh' ? `已添加 ${m[1]} 个（其中 ${m[2]} 个自动裁剪为前 ${m[3]} 秒）。` : `${m[1]}개를 추가했습니다 (${m[2]}개는 앞 ${m[3]}초로 자동 트림).`),
  ],
  [
    /^(\d+)点を追加しました。$/,
    (m, l) => (l === 'en' ? `Added ${m[1]}.` : l === 'zh' ? `已添加 ${m[1]} 个。` : `${m[1]}개를 추가했습니다.`),
  ],
  [
    /^(\d+)点を追加$/,
    (m, l) => (l === 'en' ? `Add ${m[1]}` : l === 'zh' ? `添加 ${m[1]} 个` : `${m[1]}개 추가`),
  ],
  [
    /^範囲 ([\d.]+)s〜([\d.]+)s（(書き出し範囲の先頭から|曲の先頭から)）／ (\S+)fps ／ 固定6Mbps$/,
    (m, l) => (l === 'en' ? `Range ${m[1]}s–${m[2]}s (${m[3]==='曲の先頭から'?'from the start of the song':'from the start of the export range'}) / ${m[4]}fps / fixed 6Mbps` : l === 'zh' ? `范围 ${m[1]}s〜${m[2]}s（${m[3]==='曲の先頭から'?'从歌曲开头':'从导出范围开头'}）／ ${m[4]}fps ／ 固定6Mbps` : `범위 ${m[1]}s〜${m[2]}s (${m[3]==='曲の先頭から'?'곡 처음부터':'내보내기 범위 시작부터'}) ／ ${m[4]}fps ／ 고정 6Mbps`),
  ],
  [
    /^端末: (.+?) \/ (.+?) \/ CPUコア (\S+)( \/ メモリ約(\S+)GB)?$/,
    (m, l) => (l === 'en' ? `Device: ${m[1]} / ${m[2]} / CPU cores ${m[3]}${m[5]?` / ~${m[5]}GB RAM`:''}` : l === 'zh' ? `设备: ${m[1]} / ${m[2]} / CPU核心 ${m[3]}${m[5]?` / 内存约${m[5]}GB`:''}` : `기기: ${m[1]} / ${m[2]} / CPU 코어 ${m[3]}${m[5]?` / 메모리 약 ${m[5]}GB`:''}`),
  ],
  [
    /^標準＋チェックした項目の回数だけ書き出します（(\d+)回）$/,
    (m, l) => (l === 'en' ? `Exports standard + one run per checked item (${m[1]} runs)` : l === 'zh' ? `导出标准＋每个勾选项各一次（共 ${m[1]} 次）` : `표준＋체크한 항목 수만큼 내보냅니다 (${m[1]}회)`),
  ],
  [
    /^標準の([\d.]+)倍$/,
    (m, l) => (l === 'en' ? `${m[1]}× standard` : l === 'zh' ? `标准的 ${m[1]} 倍` : `표준의 ${m[1]}배`),
  ],
  [
    /^SCORE (\d+)$/,
    (m, l) => (l === 'en' ? `SCORE ${m[1]}` : l === 'zh' ? `SCORE ${m[1]}` : `SCORE ${m[1]}`),
  ],
  [
    /^1フレーム: 描画 (\d+)ms（影 (\d+)ms・本体 (\d+)ms・背景\/文字 (\d+)ms）／ VideoFrame (\d+)ms ／ 圧縮待ち (\d+)ms$/,
    (m, l) => (l === 'en' ? `Per frame: draw ${m[1]}ms (shadows ${m[2]}ms, bodies ${m[3]}ms, bg/text ${m[4]}ms) / VideoFrame ${m[5]}ms / encoder wait ${m[6]}ms` : l === 'zh' ? `每帧: 绘制 ${m[1]}ms（阴影 ${m[2]}ms・本体 ${m[3]}ms・背景/文字 ${m[4]}ms）／ VideoFrame ${m[5]}ms ／ 压缩等待 ${m[6]}ms` : `1프레임: 그리기 ${m[1]}ms (그림자 ${m[2]}ms・본체 ${m[3]}ms・배경/문자 ${m[4]}ms) ／ VideoFrame ${m[5]}ms ／ 압축 대기 ${m[6]}ms`),
  ],
  [
    /^エンコード: (\S+?)(（失敗: (.+)）)?$/,
    (m, l) => (l === 'en' ? `Encoding: ${m[1]}${m[3]?` (failed: ${m[3]})`:''}` : l === 'zh' ? `编码: ${m[1]}${m[3]?`（失败: ${m[3]}）`:''}` : `인코딩: ${m[1]}${m[3]?` (실패: ${m[3]})`:''}`),
  ],
  [
    /^共有（画像(\d+)枚つき）$/,
    (m, l) => (l === 'en' ? `Share (with ${m[1]} image(s))` : l === 'zh' ? `分享（附 ${m[1]} 张图片）` : `공유 (이미지 ${m[1]}장 포함)`),
  ],
  [
    /^(\d+)\/(\d+): (\S+) を実行中…$/,
    (m, l) => (l === 'en' ? `${m[1]}/${m[2]}: running ${m[3]}…` : l === 'zh' ? `${m[1]}/${m[2]}: 正在执行 ${m[3]}…` : `${m[1]}/${m[2]}: ${m[3]} 실행 중…`),
  ],
  [
    /^今: (.+)$/,
    (m, l) => (l === 'en' ? `Now: ${m[1]}` : l === 'zh' ? `当前: ${m[1]}` : `현재: ${m[1]}`),
  ],
  [
    /^長さ ([\d.]+)秒 ／ 今の名前: (.+)$/,
    (m, l) => (l === 'en' ? `Length ${m[1]}s / current name: ${m[2]}` : l === 'zh' ? `长度 ${m[1]}秒 ／ 当前名称: ${m[2]}` : `길이 ${m[1]}초 ／ 현재 이름: ${m[2]}`),
  ],
  [
    /^再生位置 ([\d.]+)秒 のフレームを720×1280で$/,
    (m, l) => (l === 'en' ? `Frame at ${m[1]}s, 720×1280` : l === 'zh' ? `播放位置 ${m[1]}秒 的帧，720×1280` : `재생 위치 ${m[1]}초 프레임을 720×1280으로`),
  ],
  [
    /^自動保存\s+(.+)$/,
    (m, l) => (l === 'en' ? `Saved ${m[1]}` : l === 'zh' ? `自动保存 ${m[1]}` : `자동저장 ${m[1]}`),
  ],
  [
    // v6.20.25: センチネルバッジの保存後チェックポイント（+80秒 完走は EXACT_DICT 側）
    /^記録中: 保存後 \+(\d+)秒$/,
    (m, l) => (l === 'en' ? `Recording: +${m[1]}s after save` : l === 'zh' ? `记录中: 保存后 +${m[1]}秒` : `기록 중: 저장 후 +${m[1]}초`),
  ],
  [
    /^アセット管理\((\d+)\)$/,
    (m, l) => (l === 'en' ? `Assets (${m[1]})` : l === 'zh' ? `素材管理(${m[1]})` : `에셋 관리(${m[1]})`),
  ],
  [
    // v6.20.36: サムネイル作成ボタン（静止画の件数つき）
    /^サムネイル作成\((\d+)\)$/,
    (m, l) => (l === 'en' ? `Create thumbnail (${m[1]})` : l === 'zh' ? `创建缩略图(${m[1]})` : `썸네일 만들기(${m[1]})`),
  ],
  [
    // v6.20.39: リファレンスボタン（件数つき）
    /^リファレンス\((\d+)\)$/,
    (m, l) => (l === 'en' ? `References (${m[1]})` : l === 'zh' ? `参考资料(${m[1]})` : `레퍼런스(${m[1]})`),
  ],
  [
    // v6.20.39: リファレンスの件数・合計サイズ表示
    /^(\d+)件 \/ 合計 (.+)（上限 (\d+)件・(.+)）$/,
    (m, l) => (l === 'en' ? `${m[1]} items / ${m[2]} total (max ${m[3]} items, ${m[4]})` : l === 'zh' ? `${m[1]}件 / 合计 ${m[2]}（上限 ${m[3]}件·${m[4]}）` : `${m[1]}개 / 합계 ${m[2]} (상한 ${m[3]}개·${m[4]})`),
  ],
  [
    // v6.20.39: 一覧の種別・拡張子・サイズ表示
    /^(テキスト|画像) \(\.(\w+)\) ・ (.+)$/,
    (m, l) => {
      const kind = m[1] === 'テキスト' ? (l === 'en' ? 'Text' : l === 'zh' ? '文本' : '텍스트') : l === 'en' ? 'Image' : l === 'zh' ? '图片' : '이미지';
      return `${kind} (.${m[2]}) · ${m[3]}`;
    },
  ],
  [
    /^(\d+)件のリファレンスを追加しました$/,
    (m, l) => (l === 'en' ? `Added ${m[1]} reference(s)` : l === 'zh' ? `已添加 ${m[1]} 个参考资料` : `레퍼런스 ${m[1]}개를 추가했습니다`),
  ],
  [
    /^リファレンスは最大(\d+)件までです$/,
    (m, l) => (l === 'en' ? `At most ${m[1]} references` : l === 'zh' ? `参考资料最多 ${m[1]} 个` : `레퍼런스는 최대 ${m[1]}개까지입니다`),
  ],
  [
    /^テキストは1件(.+)までです$/,
    (m, l) => (l === 'en' ? `Text is limited to ${m[1]} each` : l === 'zh' ? `每个文本最多 ${m[1]}` : `텍스트는 1개당 ${m[1]}까지입니다`),
  ],
  [
    /^画像は1件(.+)までです$/,
    (m, l) => (l === 'en' ? `Images are limited to ${m[1]} each` : l === 'zh' ? `每张图片最多 ${m[1]}` : `이미지는 1개당 ${m[1]}까지입니다`),
  ],
  [
    /^リファレンス全体で(.+)までです$/,
    (m, l) => (l === 'en' ? `References total at most ${m[1]}` : l === 'zh' ? `参考资料总计最多 ${m[1]}` : `레퍼런스 전체 ${m[1]}까지입니다`),
  ],
  [
    /^(.+): 対応していない形式です（\.md \/ \.txt \/ \.png \/ \.jpg \/ \.webp \/ \.gif）$/,
    (m, l) => (l === 'en' ? `${m[1]}: unsupported format (.md / .txt / .png / .jpg / .webp / .gif)` : l === 'zh' ? `${m[1]}: 不支持的格式（.md / .txt / .png / .jpg / .webp / .gif）` : `${m[1]}: 지원하지 않는 형식입니다 (.md / .txt / .png / .jpg / .webp / .gif)`),
  ],
  [
    /^(.+): サイズ上限を超えています$/,
    (m, l) => (l === 'en' ? `${m[1]}: exceeds the size limit` : l === 'zh' ? `${m[1]}: 超过大小上限` : `${m[1]}: 크기 상한을 초과했습니다`),
  ],
  [
    /^リファレンス "(.+)" のファイル \((.+)\) がZIP内に見つかりません$/,
    (m, l) => (l === 'en' ? `Reference "${m[1]}" file (${m[2]}) not found in the ZIP` : l === 'zh' ? `参考资料 "${m[1]}" 的文件（${m[2]}）在ZIP中未找到` : `레퍼런스 "${m[1]}" 파일 (${m[2]})을 ZIP에서 찾을 수 없습니다`),
  ],
  [
    /^リファレンス "(.+)" はサイズ上限を超えているため読み込めませんでした$/,
    (m, l) => (l === 'en' ? `Reference "${m[1]}" exceeds the size limit and was not loaded` : l === 'zh' ? `参考资料 "${m[1]}" 超过大小上限，未能加载` : `레퍼런스 "${m[1]}"이(가) 크기 상한을 초과해 불러오지 못했습니다`),
  ],
  [
    /^リファレンス "(.+)" の読み込みに失敗しました: (.+)$/,
    (m, l) => (l === 'en' ? `Failed to load reference "${m[1]}": ${m[2]}` : l === 'zh' ? `参考资料 "${m[1]}" 加载失败：${m[2]}` : `레퍼런스 "${m[1]}"을(를) 불러오지 못했습니다: ${m[2]}`),
  ],
  [
    /^テキストリファレンス "(.+)" の内容が無いため取り込めませんでした$/,
    (m, l) => (l === 'en' ? `Text reference "${m[1]}" has no content and was not imported` : l === 'zh' ? `文本参考资料 "${m[1]}" 没有内容，未能导入` : `텍스트 레퍼런스 "${m[1]}"에 내용이 없어 가져오지 못했습니다`),
  ],
  [
    /^テキストリファレンス "(.+)" はサイズ上限を超えているため取り込めませんでした$/,
    (m, l) => (l === 'en' ? `Text reference "${m[1]}" exceeds the size limit and was not imported` : l === 'zh' ? `文本参考资料 "${m[1]}" 超过大小上限，未能导入` : `텍스트 레퍼런스 "${m[1]}"이(가) 크기 상한을 초과해 가져오지 못했습니다`),
  ],
  [
    /^画像リファレンス "(.+)" の実ファイルが無いため取り込めませんでした（画像はパッチZIPまたはプロジェクトZIPで同梱してください）$/,
    (m, l) => (l === 'en' ? `Image reference "${m[1]}" has no file bytes and was not imported (bundle images in a patch ZIP or project ZIP)` : l === 'zh' ? `图片参考资料 "${m[1]}" 没有文件实体，未能导入（图片请打包在补丁ZIP或项目ZIP中）` : `이미지 레퍼런스 "${m[1]}"에 파일이 없어 가져오지 못했습니다 (이미지는 패치 ZIP 또는 프로젝트 ZIP에 넣어 주세요)`),
  ],
  [
    /^画像リファレンス "(.+)" はサイズ上限を超えているため取り込めませんでした$/,
    (m, l) => (l === 'en' ? `Image reference "${m[1]}" exceeds the size limit and was not imported` : l === 'zh' ? `图片参考资料 "${m[1]}" 超过大小上限，未能导入` : `이미지 레퍼런스 "${m[1]}"이(가) 크기 상한을 초과해 가져오지 못했습니다`),
  ],
  [
    // v7.0.1: 対応外形式のリファレンス警告（読込／パッチ）
    /^リファレンス "(.+)" は対応していない形式のため読み込めませんでした$/,
    (m, l) => (l === 'en' ? `Reference "${m[1]}" has an unsupported format and was not loaded` : l === 'zh' ? `参考资料 "${m[1]}" 格式不受支持，未能加载` : `레퍼런스 "${m[1]}"은(는) 지원하지 않는 형식이어서 불러오지 못했습니다`),
  ],
  [
    /^リファレンス "(.+)" は対応していない形式のため取り込めませんでした$/,
    (m, l) => (l === 'en' ? `Reference "${m[1]}" has an unsupported format and was not imported` : l === 'zh' ? `参考资料 "${m[1]}" 格式不受支持，未能导入` : `레퍼런스 "${m[1]}"은(는) 지원하지 않는 형식이어서 가져오지 못했습니다`),
  ],
  [
    // v7.0.1: 上限超過でドラフトを保持したときの警告
    /^テキストは1件(.+)までです（編集内容は保持しています）$/,
    (m, l) => (l === 'en' ? `Text is limited to ${m[1]} each (your edits are kept)` : l === 'zh' ? `每个文本最多 ${m[1]}（编辑内容已保留）` : `텍스트는 1개당 ${m[1]}까지입니다 (편집 내용은 유지하고 있습니다)`),
  ],
  [
    /^リファレンス全体で(.+)までです（編集内容は保持しています）$/,
    (m, l) => (l === 'en' ? `References total at most ${m[1]} (your edits are kept)` : l === 'zh' ? `参考资料总计最多 ${m[1]}（编辑内容已保留）` : `레퍼런스 전체 ${m[1]}까지입니다 (편집 내용은 유지하고 있습니다)`),
  ],
  [
    /^静止画 (\d+)件$/,
    (m, l) => (l === 'en' ? `Stills: ${m[1]}` : l === 'zh' ? `静止画 ${m[1]} 张` : `정지 이미지 ${m[1]}개`),
  ],
  [
    /^(\d+)×(\d+) \/ レイヤー(\d+)件$/,
    (m, l) => (l === 'en' ? `${m[1]}×${m[2]} / ${m[3]} layers` : l === 'zh' ? `${m[1]}×${m[2]} / ${m[3]} 个图层` : `${m[1]}×${m[2]} / 레이어 ${m[3]}개`),
  ],
  [
    /^サイズ変更ではレイヤーは比率で追従します（(\d+)〜(\d+)px）。$/,
    (m, l) => (l === 'en' ? `On resize, layers scale proportionally (${m[1]}–${m[2]}px).` : l === 'zh' ? `调整尺寸时图层按比例跟随（${m[1]}〜${m[2]}px）。` : `크기를 바꾸면 레이어가 비율에 따라 따라갑니다 (${m[1]}~${m[2]}px).`),
  ],
  [
    /^書き出しました（(\d+)×(\d+)）$/,
    (m, l) => (l === 'en' ? `Exported (${m[1]}×${m[2]})` : l === 'zh' ? `已导出（${m[1]}×${m[2]}）` : `내보냈습니다 (${m[1]}×${m[2]})`),
  ],
  [
    /^(\d+)件$/,
    (m, l) => (l === 'en' ? `${m[1]} items` : l === 'zh' ? `${m[1]}件` : `${m[1]}개`),
  ],
  [
    /^クリップグループ\s*\((\d+)\)$/,
    (m, l) => (l === 'en' ? `Clip Groups (${m[1]})` : l === 'zh' ? `片段分组 (${m[1]})` : `클립 그룹 (${m[1]})`),
  ],
  [
    /^シーングループ\s*\((\d+)\)$/,
    (m, l) => (l === 'en' ? `Scene Groups (${m[1]})` : l === 'zh' ? `场景分组 (${m[1]})` : `씬 그룹 (${m[1]})`),
  ],
  [
    /^書き出し中\.\.\.\s*(\d+%)$/,
    (m, l) => (l === 'en' ? `Exporting... ${m[1]}` : l === 'zh' ? `导出中... ${m[1]}` : `내보내는 중... ${m[1]}`),
  ],
  [
    /^([\d.]+)秒間$/,
    (m, l) => (l === 'en' ? `${m[1]}s` : l === 'zh' ? `${m[1]}秒` : `${m[1]}초`),
  ],
  [
    /^範囲先頭\s*\(([\d.]+s)\)\s*から再生$/,
    (m, l) => (l === 'en' ? `Play from ${m[1]}` : l === 'zh' ? `从区间开头 (${m[1]}) 播放` : `범위 시작 (${m[1]})부터 재생`),
  ],
  [
    /^ロック解除レーンのみ抽出\s*\((\d+)件\)$/,
    (m, l) =>
      l === 'en'
        ? `Unlocked lanes only (${m[1]})`
        : l === 'zh'
        ? `仅提取未锁定轨道 (${m[1]}项)`
        : `잠금 해제 레인만 추출 (${m[1]}건)`,
  ],
  [
    /^AI依頼プロンプト＋対象範囲JSONをコピー\s*\((\d+)件\)$/,
    (m, l) =>
      l === 'en'
        ? `Copy AI Prompt + Range JSON (${m[1]})`
        : l === 'zh'
        ? `复制AI提示词＋范围JSON (${m[1]}项)`
        : `AI 요청 프롬프트+범위 JSON 복사 (${m[1]}건)`,
  ],
  [
    /^ログ\((\d+)\)$/,
    (m, l) => (l === 'en' ? `Logs (${m[1]})` : l === 'zh' ? `日志(${m[1]})` : `로그(${m[1]})`),
  ],
  [
    /^デバッグログ\s*\((\d+)件\)\s*—\s*(.+)$/,
    (m, l) =>
      l === 'en'
        ? `Debug Logs (${m[1]}) — ${m[2]}`
        : l === 'zh'
        ? `调试日志 (${m[1]}条) — ${m[2]}`
        : `디버그 로그 (${m[1]}건) — ${m[2]}`,
  ],
  [
    /^(.+)\s*\/\s*推定約([\d.]+)MB$/,
    (m, l) =>
      l === 'en'
        ? `${m[1]} / Est. ~${m[2]}MB`
        : l === 'zh'
        ? `${m[1]} / 预计约${m[2]}MB`
        : `${m[1]} / 예상 약 ${m[2]}MB`,
  ],
  [
    /^(\d+)テイク\s*\/\s*(\d+)区間$/,
    (m, l) =>
      l === 'en'
        ? `${m[1]} takes / ${m[2]} slices`
        : l === 'zh'
        ? `${m[1]}条录音 / ${m[2]}区间`
        : `${m[1]}테이크 / ${m[2]}구간`,
  ],
  [
    /^(\d+)クリップ\s*\/\s*素材(\d+)点$/,
    (m, l) =>
      l === 'en'
        ? `${m[1]} clips / ${m[2]} assets`
        : l === 'zh'
        ? `${m[1]}片段 / ${m[2]}素材`
        : `${m[1]}클립 / 에셋 ${m[2]}개`,
  ],
  [
    /^複数選択\((\d+)\)$/,
    (m, l) =>
      l === 'en'
        ? `Multi (${m[1]})`
        : l === 'zh'
        ? `多选(${m[1]})`
        : `다중 선택(${m[1]})`,
  ],
  [
    /^図形:([a-zA-Z0-9_-]+)$/,
    (m, l) =>
      l === 'en'
        ? `Shape:${m[1]}`
        : l === 'zh'
        ? `图形:${m[1]}`
        : `도형:${m[1]}`,
  ],
  [
    /^前回の自動保存データを復元しました\s*\(([\d.]+)秒\s*\|\s*素材(\d+)点\s*\/\s*クリップ(\d+)個\)$/,
    (m, l) =>
      l === 'en'
        ? `Restored auto-save (${m[1]}s | ${m[2]} assets / ${m[3]} clips)`
        : l === 'zh'
        ? `已恢复上次自动保存 (${m[1]}秒 | ${m[2]}个素材 / ${m[3]}个片段)`
        : `이전 자동 저장 복원 완료 (${m[1]}초 | 에셋 ${m[2]}개 / 클립 ${m[3]}개)`,
  ],
];

// Safe multi-word phrase replacements (avoids breaking unmatched sentences into half-translated hybrids)
const PHRASE_DICT = [
  // v7.0.36: MP3変換の完了／失敗通知（ファイル名や秒数が混ざる動的文面）
  ['音源をMP3に変換しました: ', 'Converted the audio to MP3: ', '已将音源转换为MP3: ', '음원을 MP3로 변환했습니다: '],
  ['MP3への変換に失敗しました: ', 'MP3 conversion failed: ', 'MP3转换失败: ', 'MP3 변환에 실패했습니다: '],
  ['保存するまでは保存済みのデータは変わりません。', 'Your saved data does not change until you save.', '在保存之前，已保存的数据不会改变。', '저장하기 전까지는 저장된 데이터가 바뀌지 않습니다.'],
  // v6.18.49: 差分パッチの警告（キーフレームのあるクリップを transform だけで動かそうとした）
  ['クリップ "', 'Clip "', '片段 "', '클립 "'],
  ['はキーフレームがあるため transform の x/y/scale/rotation だけでは見た目が変わりません（keyframesEdit で一括変更してください）', ' has keyframes, so transform x/y/scale/rotation alone will not change how it looks (use keyframesEdit to change all keyframes)', ' 有关键帧，仅修改 transform 的 x/y/scale/rotation 不会改变外观（请用 keyframesEdit 批量修改）', '은(는) 키프레임이 있어 transform의 x/y/scale/rotation만으로는 보이는 모습이 바뀌지 않습니다 (keyframesEdit로 일괄 변경하세요)'],
  ['初見のAIへ渡すスターターキット:','Starter kit for new AI:', '给新AI的入门套件:', '처음 쓰는 AI용 스타터 키트:'],
  ['有効にする対象グループ・シーン:', 'Active target groups / scenes:', '启用的目标分组/场景:', '활성화할 대상 그룹·씬:'],
  ['フル尺 をAI確認用書き出し', 'Export Full AI Review Video', '导出全长AI审核视频', '전체 길이 AI 확인용 출력'],
  ['をAI確認用書き出し', 'Export AI Review Video', '导出AI审核视频', 'AI 확인용 내보내기'],
  ['前回の自動保存データが見つかりました。編集中のプロジェクトを復元できます。', 'Previous auto-save found. You can restore your project.', '发现上次自动保存的数据，可恢复编辑中的项目。', '이전 자동 저장 데이터가 발견되었습니다. 편집 중이던 프로젝트를 복원할 수 있습니다.'],
  ['音源未読込', 'No audio loaded', '未加载音源', '음원 미불러옴'],
  ['推定約', 'Est. ~', '预计约', '예상 약 '],
  ['書き出し中...', 'Exporting...', '导出中...', '내보내는 중...'],
  ['読込中', 'Loading', '加载中', '불러오는 중'],
  ['斜めワイプ', 'Diagonal Wipe', '斜向擦除', '대각선 와이프'],
  ['円形アイリス', 'Circle Iris', '圆形光圈', '원형 아이리스'],
  ['ドットワイプ', 'Dot Wipe', '网点擦除', '도트 와이프'],
  ['コマ落とし（ポスタリゼーション・タイム）', 'Posterize Time', '抽帧（定格动画）', '포스터라이즈 타임'],
  ['拍連動（BPM同期）', 'Beat Sync (BPM)', '节拍联动（BPM同步）', '박자 연동 (BPM 동기화)'],
  ['ハードシャドウ（ぼかしなしのオフセット影）', 'Hard Shadow (offset, no blur)', '硬阴影（无模糊偏移）', '하드 섀도우 (블러 없는 오프셋)'],
  ['影のずれ X', 'Shadow Offset X', '阴影偏移 X', '그림자 오프셋 X'],
  ['影のずれ Y', 'Shadow Offset Y', '阴影偏移 Y', '그림자 오프셋 Y'],
  ['影の色:', 'Shadow Color:', '阴影颜色:', '그림자 색상:'],
  ['ずれが両方0でオフになります', 'Turns off when both offsets are 0', '两个偏移都为0时关闭', '두 오프셋이 모두 0이면 꺼집니다'],
  ['動きと入り演出を階段状に止めて、コマ落としの質感にします', 'Quantizes motion and entrances into steps for a posterize-time feel', '让运动和入场呈阶梯状停顿，营造抽帧质感', '움직임과 등장을 계단식으로 멈춰 포스터라이즈 질감을 냅니다'],
  ['プロジェクトのBPMと拍オフセットに同期してクリップを揺らします', 'Moves the clip in sync with the project BPM and beat offset', '与项目的BPM和节拍偏移同步晃动剪辑', '프로젝트의 BPM과 박자 오프셋에 맞춰 클립을 흔듭니다'],
  ['バウンス', 'Bounce', '弹跳', '바운스'],
  ['パルス', 'Pulse', '脉冲', '펄스'],
  ['スピン', 'Spin', '旋转', '스핀'],
  ['跳ね幅 (px)', 'Bounce Height (px)', '弹跳幅度 (px)', '튀는 높이 (px)'],
  ['拡縮量 (%)', 'Scale Amount (%)', '缩放量 (%)', '확대·축소량 (%)'],
  ['回転量 (度/拍)', 'Rotation (deg/beat)', '旋转量 (度/拍)', '회전량 (도/박)'],
  ['周期（拍）', 'Period (beats)', '周期（拍）', '주기 (박)'],
  ['保存名の例:', 'Save name example:', '保存名示例：', '저장 이름 예:'],
  ['（分割パートは ', ' (split parts look like ', '（分割部分为 ', ' (분할 파트는 '],
  [' の形）', ')', ' 的形式）', ' 형태)'],
  ['（ベースを設定するとこの名前の先頭が変わります）', ' (set a base to change the start of this name)', '（设置前缀后此名称的开头会改变）', ' (베이스를 설정하면 이 이름의 앞부분이 바뀝니다)'],
];

const HAS_JP_RE = /[\u3040-\u30ff\u4e00-\u9fff]/;

function localeIdx(loc) {
  if (loc === 'en') return 0;
  if (loc === 'zh') return 1;
  if (loc === 'ko') return 2;
  return -1;
}

export function translateText(rawText, loc = currentLocale) {
  if (!rawText || typeof rawText !== 'string') return rawText;
  const idx = localeIdx(loc);
  if (idx < 0) return rawText;
  if (!HAS_JP_RE.test(rawText)) return rawText;

  const leading = rawText.match(/^\s*/)?.[0] || '';
  const trailing = rawText.match(/\s*$/)?.[0] || '';
  const core = rawText.trim();
  if (!core) return rawText;

  // 1. Exact dictionary match (allow empty string '' to intentionally drop counters in EN)
  const exact = EXACT_DICT[core];
  if (exact && typeof exact[idx] === 'string') {
    return `${leading}${exact[idx]}${trailing}`;
  }

  // 2. Pattern rules
  for (let i = 0; i < PATTERN_RULES.length; i++) {
    const [re, fn] = PATTERN_RULES[i];
    const m = core.match(re);
    if (m) {
      return `${leading}${fn(m, loc)}${trailing}`;
    }
  }

  // 3. Phrase replacement fallback
  let out = core;
  let changed = false;
  for (let i = 0; i < PHRASE_DICT.length; i++) {
    const entry = PHRASE_DICT[i];
    const jp = entry[0];
    if (out.includes(jp)) {
      out = out.split(jp).join(entry[idx + 1]);
      changed = true;
    }
  }
  return changed ? `${leading}${out}${trailing}` : rawText;
}

export function t(jaText, loc = currentLocale) {
  return translateText(jaText, loc);
}

// ==============================================================================
// DOM Auto-Translator (preserves originals in WeakMap; safe with React updates)
// ==============================================================================
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE']);
const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label'];

function shouldSkipElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.hasAttribute && el.hasAttribute('data-no-i18n')) return true;
  return false;
}

export function installAutoDomTranslator(rootEl) {
  if (typeof window === 'undefined' || !rootEl) return () => {};

  const textOrigMap = new WeakMap();
  const textLastAppliedMap = new WeakMap();
  const attrOrigMap = new WeakMap();
  const attrLastAppliedMap = new WeakMap();

  let scheduled = false;

  const processTextNode = (node, loc) => {
    const parent = node.parentElement;
    if (!parent || shouldSkipElement(parent)) return;
    if (parent.closest && parent.closest('[data-no-i18n], code, pre, textarea')) return;

    const curVal = node.nodeValue || '';
    const lastApplied = textLastAppliedMap.get(node);
    let orig = textOrigMap.get(node);

    // If React or code updated the text node to something new, refresh the stored original
    if (orig === undefined || (lastApplied !== undefined && curVal !== lastApplied)) {
      orig = curVal;
      textOrigMap.set(node, orig);
    }

    if (loc === 'ja') {
      if (curVal !== orig) {
        node.nodeValue = orig;
      }
      textLastAppliedMap.set(node, orig);
      return;
    }

    const translated = translateText(orig, loc);
    if (curVal !== translated) {
      node.nodeValue = translated;
    }
    textLastAppliedMap.set(node, translated);
  };

  const processElementAttrs = (el, loc) => {
    if (!el || el.nodeType !== 1 || shouldSkipElement(el)) return;
    let origAttrs = attrOrigMap.get(el);
    let lastAttrs = attrLastAppliedMap.get(el);
    if (!origAttrs) {
      origAttrs = {};
      attrOrigMap.set(el, origAttrs);
    }
    if (!lastAttrs) {
      lastAttrs = {};
      attrLastAppliedMap.set(el, lastAttrs);
    }

    for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
      const attr = TRANSLATABLE_ATTRS[i];
      if (!el.hasAttribute(attr)) continue;
      const curVal = el.getAttribute(attr) || '';
      if (origAttrs[attr] === undefined || (lastAttrs[attr] !== undefined && curVal !== lastAttrs[attr])) {
        origAttrs[attr] = curVal;
      }
      const orig = origAttrs[attr];
      const nextVal = loc === 'ja' ? orig : translateText(orig, loc);
      if (curVal !== nextVal) {
        el.setAttribute(attr, nextVal);
      }
      lastAttrs[attr] = nextVal;
    }
  };

  const translateSubtree = (target, loc) => {
    if (!target) return;
    if (target.nodeType === 3) {
      processTextNode(target, loc);
      return;
    }
    if (target.nodeType !== 1) return;
    if (shouldSkipElement(target)) return;

    processElementAttrs(target, loc);

    const walker = document.createTreeWalker(
      target,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(n) {
          if (n.nodeType === 1 && shouldSkipElement(n)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 3) {
        processTextNode(node, loc);
      } else if (node.nodeType === 1) {
        processElementAttrs(node, loc);
      }
      node = walker.nextNode();
    }
  };

  // v6.16.0: 変化したノードだけを翻訳する（以前は変化のたびに画面全体を走査していた）。
  // 日本語表示中は元の文字がそのまま正しいので監視自体を止め、言語切替時にだけ全体を走査する。
  const pendingNodes = new Set();
  const pendingAttrEls = new Set();
  let observing = false;
  let observer = null;

  const isInsideSkipped = (node) => {
    const el = node.nodeType === 1 ? node.parentElement : node.parentElement;
    if (!el || !el.closest) return false;
    return Boolean(el.closest('[data-no-i18n], code, pre, textarea, script, style, noscript'));
  };

  const runFullPass = () => {
    scheduled = false;
    pendingNodes.clear();
    pendingAttrEls.clear();
    translateSubtree(rootEl, getLocale());
    if (observer) observer.takeRecords();
  };

  const runIncrementalPass = () => {
    scheduled = false;
    const loc = getLocale();
    if (loc === 'ja') {
      pendingNodes.clear();
      pendingAttrEls.clear();
      return;
    }
    const nodes = Array.from(pendingNodes);
    const attrEls = Array.from(pendingAttrEls);
    pendingNodes.clear();
    pendingAttrEls.clear();
    for (const n of nodes) {
      if (!n.isConnected || !rootEl.contains(n)) continue;
      if (isInsideSkipped(n)) continue;
      translateSubtree(n, loc);
    }
    for (const el of attrEls) {
      if (!el.isConnected || !rootEl.contains(el)) continue;
      if (isInsideSkipped(el)) continue;
      processElementAttrs(el, loc);
    }
    // 自分で書き換えた分の通知は捨てる（無限ループ防止）
    if (observer) observer.takeRecords();
  };

  const schedulePass = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(runIncrementalPass);
  };

  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach((n) => pendingNodes.add(n));
      } else if (r.type === 'characterData') {
        pendingNodes.add(r.target);
      } else if (r.type === 'attributes') {
        pendingAttrEls.add(r.target);
      }
    }
    if (pendingNodes.size || pendingAttrEls.size) schedulePass();
  });

  const syncObserving = () => {
    const want = getLocale() !== 'ja';
    if (want && !observing) {
      observer.observe(rootEl, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: TRANSLATABLE_ATTRS,
      });
      observing = true;
    } else if (!want && observing) {
      observer.disconnect();
      observing = false;
      pendingNodes.clear();
      pendingAttrEls.clear();
    }
  };

  const unsub = subscribeLocale(() => {
    runFullPass();
    syncObserving();
  });

  // Initial pass
  runFullPass();
  syncObserving();

  return () => {
    observer.disconnect();
    unsub();
  };
}
