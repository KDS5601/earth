import { park, exhibits, exhibitHash, parseExhibit, thumbnail, still } from './park.js?v=ship2';

const byId = id => document.getElementById(id);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function createGallery(setHash) {
  const dialog = byId('exhibits');
  const list = byId('gallery-list');
  const views = byId('gallery-views');
  const stage = byId('gallery-stage');
  const photo = byId('exhibit-image');
  const status = byId('exhibit-status');
  const pointers = new Map();
  let active, selected, generation = 0;
  let scale = 1, tx = 0, ty = 0;

  function paint() {
    const maxX = stage.clientWidth * (scale - 1) / 2;
    const maxY = stage.clientHeight * (scale - 1) / 2;
    tx = clamp(tx, -maxX, maxX);
    ty = clamp(ty, -maxY, maxY);
    photo.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    stage.classList.toggle('magnified', scale > 1);
    byId('exhibit-minus').disabled = scale <= 1;
    byId('exhibit-plus').disabled = scale >= 6;
  }
  function fit() {
    scale = 1;
    tx = ty = 0;
    paint();
  }
  function zoom(factor, pointer) {
    const next = clamp(scale * factor, 1, 6);
    if (pointer) {
      const rect = stage.getBoundingClientRect();
      const x = pointer.clientX - rect.left - rect.width / 2;
      const y = pointer.clientY - rect.top - rect.height / 2;
      tx = x - (x - tx) * next / scale;
      ty = y - (y - ty) * next / scale;
    }
    scale = next;
    paint();
  }

  function chooseView(i) {
    const ticket = ++generation;
    selected = i;
    const label = active.views[i];
    Array.from(views.children).forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    byId('gallery-position').textContent = (i + 1) + ' / ' + active.views.length;
    setHash(exhibitHash(active, i));
    fit();
    photo.alt = active.name + ' · ' + label + ' 모델 미리보기';
    photo.hidden = true;
    status.hidden = false;
    status.textContent = '시점을 불러오는 중입니다.';
    photo.src = './' + still(active, i);
    photo.decode().then(() => {
      if (ticket !== generation) return;
      photo.hidden = false;
      status.hidden = true;
    }).catch(() => {
      if (ticket !== generation) return;
      status.textContent = '이미지를 불러오지 못했습니다. 시점을 다시 선택해 주세요.';
    });
  }

  function buildList() {
    for (const exhibit of exhibits) {
      const button = document.createElement('button');
      button.type = 'button';
      const image = document.createElement('img');
      image.src = './' + thumbnail(exhibit);
      image.alt = '';
      image.width = 74;
      image.height = 47;
      const label = document.createElement('span');
      label.textContent = exhibit.name;
      button.append(image, label);
      button.onclick = () => show(exhibit);
      list.append(button);
    }
  }

  function show(exhibit = exhibits[0], index = 0) {
    if (!list.children.length) buildList();
    active = exhibit;
    byId('gallery-title').textContent = active.name;
    const current = exhibits.indexOf(active);
    Array.from(list.children).forEach((b, j) => b.setAttribute('aria-pressed', current === j));
    views.replaceChildren();
    active.views.forEach((label, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => chooseView(i);
      views.append(b);
    });
    if (!dialog.open) dialog.showModal();
    list.children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    chooseView(index);
  }

  byId('exhibit-minus').onclick = () => zoom(1 / 1.5);
  byId('exhibit-plus').onclick = () => zoom(1.5);
  byId('exhibit-fit').onclick = fit;
  byId('close-exhibits').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    generation++;
    pointers.clear();
    photo.removeAttribute('src');
    if (parseExhibit(location.hash)) setHash('#' + park.id);
  });
  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const n = active.views.length;
    if (event.key === 'ArrowRight') chooseView((selected + 1) % n);
    else if (event.key === 'ArrowLeft') chooseView((selected + n - 1) % n);
    else if (event.key === '+' || event.key === '=') zoom(1.5);
    else if (event.key === '-') zoom(1 / 1.5);
    else if (event.key === '0') fit();
    else return;
    event.preventDefault();
  });
  stage.addEventListener('wheel', event => {
    event.preventDefault();
    zoom(Math.exp(clamp(-event.deltaY * .002, -.52, .52)), event);
  }, { passive: false });
  stage.ondblclick = event => {
    if (event.target !== photo) return;
    if (scale === 1) zoom(3, event);
    else fit();
  };
  stage.onpointerdown = event => {
    if (event.button !== 0 || event.target !== photo) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
  };
  stage.onpointermove = event => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    pointers.set(event.pointerId, event);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p.pointerId !== event.pointerId);
      const distance = p => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      zoom(distance(event) / Math.max(1, distance(last)), other);
    } else {
      tx += event.clientX - last.clientX;
      ty += event.clientY - last.clientY;
      paint();
    }
  };
  stage.onpointerup = stage.onlostpointercapture = stage.onpointercancel =
    event => pointers.delete(event.pointerId);
  new ResizeObserver(() => { if (dialog.open) paint(); }).observe(stage);
  return { show };
}
