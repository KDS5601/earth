// Keep links and the first request readable without JavaScript.
const byId = (id) => document.getElementById(id);
const choices = byId('choices');
const copy = byId('copy-request');
const status = byId('copy-status');
const promptBox = byId('prompt');
choices.hidden = copy.hidden = false;

for (const button of choices.querySelectorAll('button')) {
  button.addEventListener('click', () => {
    for (const option of choices.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
      byId(option.getAttribute('aria-controls')).hidden = option !== button;
    }
    byId('submission').hidden = !byId('lookup').hidden;
    status.textContent = '';
  });
}

copy.addEventListener('click', async () => {
  const visible = promptBox.querySelectorAll('div:not([hidden]) > :is(p, a)');
  const request = Array.from(visible, (part) => part.textContent.trim()).join('\n\n');
  try {
    await navigator.clipboard.writeText(request);
    status.textContent = '영문 요청과 자료 주소를 복사했습니다.';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(promptBox);
    status.textContent = '선택된 요청과 주소를 직접 복사해 주세요.';
  }
});

// Use the same source classes and thresholds as the globe (globe/surface.js).
// Sample each class before scaling, since averaging adjacent labels invents evidence.
const evidence = byId('evidence');
const canvas = byId('coverage');
const scene = byId('scene');
const sceneStatus = byId('scene-status');
let ready = false;

async function renderCoverage() {
  const mask = new Image();
  mask.src = './previews/shibati/slope-evidence.webp';
  await Promise.all([scene.decode(), mask.decode()]);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  ctx.drawImage(scene, 0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(mask, 0, 0, width, height);
  const classes = ctx.getImageData(0, 0, width, height).data;
  const pixels = image.data;
  const palette = [[130, 135, 150], [255, 186, 69], [120, 191, 255], [36, 232, 186]];
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const support = classes[i] / 255;
    const key = support > .82 ? 3 : support > .44 ? 2 : support > .13 ? 1 : 0;
    const light = .44 + .82 * (.21 * pixels[i] + .72 * pixels[i + 1] + .07 * pixels[i + 2]) / 255;
    for (let c = 0; c < 3; c++) pixels[i + c] = palette[key][c] * light;
  }
  ctx.putImageData(image, 0, 0);
  ready = true;
}

if (canvas.getContext && scene.decode) {
  evidence.hidden = false;
  evidence.addEventListener('click', async () => {
    const enable = evidence.getAttribute('aria-pressed') !== 'true';
    if (enable && !ready) {
      evidence.disabled = true;
      sceneStatus.textContent = '근거 표시를 불러오는 중입니다.';
      try {
        await renderCoverage();
        sceneStatus.textContent = '';
      } catch {
        sceneStatus.textContent = '근거 표시를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';
        return;
      } finally {
        evidence.disabled = false;
      }
    }
    scene.hidden = enable;
    canvas.hidden = byId('legend').hidden = !enable;
    evidence.setAttribute('aria-pressed', String(enable));
  });
}
