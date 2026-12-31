import { bindCameraKeys, cameraKey } from './navigation.js?v=camera1';
import { sites, siteAt, siteFocus } from './sites.js?v=streets-6d57813';
import { regionCards, regionRoute, sampleRegions } from './regions.js?v=jun6-ae0d8cd';
import { createGlobe, lowLimit } from './engine.js?v=streets-6d57813';
import { park, parseExhibit } from './park.js?v=ship2';
import { createGallery } from './gallery.js?v=ship2';
import {
  distanceLabel,
  measureLabel,
  geoText,
  plainCoords,
  scaleStep,
  geodesicPath,
  surfaceDistance,
} from './geo.js?v=surface1';
import { places, searchPlaces } from './places.js?v=streets-6d57813';

const $ = (id) => document.getElementById(id);
const hide = (id, hidden = true) => {
  $(id).hidden = hidden;
};
const icon = (id) => '<svg aria-hidden="true"><use href="#' + id + '"/></svg>';
const target = $('overlay');
const ctx = target.getContext('2d');
let w,
  h,
  earth,
  cursor,
  selected,
  measuring = false,
  segment = [],
  track = [],
  textTimer;
let suggestions = [],
  focusIndex = -1;
const ans = $('query'),
  search = $('search-popup');
const labels = [];

function notify(message) {
  $('notice').textContent = message;
  hide('notice', false);
  clearTimeout(textTimer);
  textTimer = setTimeout(() => hide('notice'), 3600);
}
function fail(error) {
  const p = document.createElement('p');
  p.textContent = error.message || '지형 미리보기를 불러올 수 없습니다.';
  const retry = document.createElement('button');
  retry.textContent = '다시 시도';
  retry.onclick = () => location.reload();
  $('splash').replaceChildren(p, retry, $('splash-guide'));
  hide('splash', false);
}
function closeSearch() {
  hide('search-popup');
  ans.setAttribute('aria-expanded', 'false');
  ans.removeAttribute('aria-activedescendant');
  focusIndex = -1;
}
function closeLayers() {
  hide('layers-panel');
  $('layers-toggle').setAttribute('aria-expanded', 'false');
}
function focusSuggestion(index) {
  focusIndex = index;
  const rows = $('results').querySelectorAll('button');
  rows.forEach((el, i) => el.setAttribute('aria-selected', index === i));
  if (rows[index]) {
    ans.setAttribute('aria-activedescendant', rows[index].id);
    rows[index].scrollIntoView({ block: 'nearest' });
  } else ans.removeAttribute('aria-activedescendant');
}
function listPlaces() {
  closeLayers();
  const result = $('results'),
    query = ans.value.trim();
  suggestions = searchPlaces(query);
  $('result-label').textContent = query ? '검색 결과' : '바로 가기';
  hide('clear', !ans.value);
  result.replaceChildren();
  suggestions.forEach((place, i) => {
    const b = document.createElement('button');
    b.id = 'target-' + i;
    b.type = 'button';
    b.tabIndex = -1;
    b.role = 'option';
    b.innerHTML =
      icon(place.kind === 'point' ? 'cross' : 'pin') +
      '<span></span><small></small>' +
      icon('arrow');
    b.querySelector('span').textContent = place.name;
    b.querySelector('small').textContent = place.area;
    b.onclick = () => navigate(place);
    result.append(b);
  });
  if (!suggestions.length) {
    const p = document.createElement('p');
    p.textContent = '등록된 장소가 없습니다. 위도, 경도 순서로 입력해 보세요.';
    result.append(p);
  }
  search.hidden = false;
  ans.setAttribute('aria-expanded', 'true');
  focusSuggestion(-1);
}
function setSceneHash(hash) {
  if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
}
function clearSceneHash() {
  if (regionRoute(location.hash, sites) || parseExhibit(location.hash)) setSceneHash('');
}
const gallery = createGallery(setSceneHash);
let selectedStop;
function visitSite(site, exhibit, shot, stop = site.overview ? null : site.stops?.[0]) {
  $('scenes').close();
  closeLayers();
  closeSearch();
  if (measuring) toggleMeasure(false);
  showPoint(null);
  selectedStop = stop;
  earth.visit(site, 'slope', Boolean(site.overview && !stop), stop);
  if (exhibit && site.id === park.id) gallery.show(exhibit, shot);
  else setSceneHash('#' + site.id + (stop ? '/' + stop.id : ''));
}
function navigate(place) {
  closeSearch();
  ans.value = '';
  hide('clear');
  ans.blur();
  const site = place.site ?? siteAt(place, 32);
  if (site && !measuring) return visitSite(site, place.exhibit, place.shot, place.stop);
  clearSceneHash();
  if (!measuring) showPoint(place);
  else addMeasure(place);
  if (measuring && segment.length === 2) earth.fitSegment(...segment);
  else
    earth.flyTo(
      {
        ...place,
        height: Math.max(
          place.lon > 123 && place.lon < 133 && place.lat > 31 && place.lat < 41 ? 310000 : 1400000,
          place.height,
        ),
      },
      1.2,
    );
}
function showPoint(p) {
  selected = p;
  hide('location', !p);
  if (p) {
    $('location-name').textContent = p.kind === 'point' || !p.name ? '선택한 위치' : p.name;
    $('location-coords').textContent = geoText(p, 5);
  }
  earth.redraw();
}
function updateMeasure() {
  const len = segment.length;
  $('distance').textContent =
    len === 2 ? measureLabel(surfaceDistance(earth.geod, ...segment)) : '거리 측정';
  $('distance-guide').textContent = [
    '시작 지점을 선택하세요',
    '도착 지점을 선택하세요',
    'WGS84 지표면 최단 거리',
  ][len];
  $('redo').disabled = !len;
  track = len === 2 ? geodesicPath(earth.geod, ...segment) : [];
  earth.redraw();
}
function toggleMeasure(flag) {
  closeSearch();
  closeLayers();
  showPoint(null);
  measuring = flag;
  if (flag) earth.setView('plan');
  document.body.classList.toggle('measuring', flag);
  $('measure').setAttribute('aria-pressed', flag);
  hide('measure-card', !flag);
  segment = [];
  updateMeasure();
}
function addMeasure(p) {
  if (segment.length === 2) segment = [];
  segment.push(p);
  updateMeasure();
}
function onClick(p) {
  if (!search.hidden || !$('layers-panel').hidden) {
    closeSearch();
    closeLayers();
    return;
  }
  if (!p) {
    if (!measuring) showPoint(null);
    return;
  }
  if (measuring) addMeasure(p);
  else showPoint(p);
}
function readout() {
  const p = cursor || earth.center();
  $('coords').textContent = p ? geoText(p, w < 570 ? 3 : 5) : '—';
}
function onMove(point) {
  cursor = point;
  if (earth) readout();
}
function surfaceCanvas(canvas, ratio) {
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  return c;
}
function resize() {
  w = innerWidth;
  h = innerHeight;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const stars = surfaceCanvas($('stars'), ratio);
  surfaceCanvas(target, ratio);
  let seed = 493;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < (w * h) / 725; i++) {
    const x = rand() * w,
      y = rand() * h,
      bright = rand() ** 3;
    const radius = 0.28 + 0.57 * bright;
    stars.beginPath();
    stars.arc(x, y, radius, 0, Math.PI * 2);
    stars.fillStyle = 'rgba(196,219,255,' + (0.18 + bright * 0.66) + ')';
    stars.fill();
    if (bright > 0.976) {
      const bloom = stars.createRadialGradient(x, y, 0, x, y, 4);
      bloom.addColorStop(0, '#82b6fc5a');
      bloom.addColorStop(1, '#507cff00');
      stars.fillStyle = bloom;
      stars.fillRect(x - 4, y - 4, 8, 8);
    }
  }
  earth?.resize();
}

const pins = [];
const overviewPins = [];
function makeLabels() {
  for (const site of sites) {
    const button = document.createElement('button');
    button.className = 'site-pin';
    button.textContent = site.name;
    button.title = '지구에서 ' + site.name + ' 확대';
    button.onclick = () => visitSite(site);
    button.hidden = true;
    $('labels').append(button);
    pins.push({site, button});
    for (const stop of site.stops?.filter(s => s.pin) ?? []) {
      const marker = document.createElement('button');
      marker.className = 'site-pin area-pin';
      marker.textContent = stop.name;
      marker.onclick = () => visitSite(site, null, null, stop);
      marker.hidden = true;
      $('labels').append(marker);
      overviewPins.push({site, stop, marker});
    }
  }
  places.forEach((p) => {
    if (p.kind !== 'city') return;
    const button = document.createElement('button');
    button.className = p.name === '서울' ? 'city primary' : 'city';
    button.textContent = p.name;
    button.title = p.name + ' 확대';
    button.tabIndex = -1;
    button.hidden = true;
    button.onclick = () => {
      if (!measuring) navigate(p);
    };
    $('labels').append(button);
    labels.push({ place: { ...p, xyz: earth.position(p) }, button });
  });
}
function drawLabels() {
  const visible = $('show-labels').checked && earth.height() > 130000;
  const occupied = [];
  const altitude = earth.height();
  const active = earth.site();
  for (const {site, button} of pins) {
    const c = earth.project(site, .15);
    const show = c && !measuring && altitude > 400 && altitude < 500000 &&
      c.x > 56 && c.x < w-56 && c.y > 105 && c.y < h-38 &&
      !occupied.some(p=>Math.abs(p.x-c.x)<126 && Math.abs(p.y-c.y)<52);
    button.hidden = !show;
    if (show) {
      button.style.left=c.x+'px';
      button.style.top=c.y+'px';
      occupied.push(c);
    }
  }
  const showView = active && !measuring && !selected && altitude < Math.max(active.stops ? 400 : 240, (active.fitHeights?.plan ?? 0) + 20);
  for (const {site,stop,marker} of overviewPins) {
    const p = showView && site.id === active.id && altitude > 100 &&
      earth.project(siteFocus(site,null,stop,earth.sloped()?'slope':'plan'));
    marker.hidden = !p || p.y<120 || p.y>h-112 || p.x<12 || p.x>w-12 ||
      occupied.some(q=>Math.abs(q.x-p.x)<96 && Math.abs(q.y-p.y)<40);
    if (!marker.hidden) {
      marker.style.left=Math.max(53,Math.min(w-53,p.x))+'px';
      marker.style.top=(p.y-24)+'px';
      occupied.push(p);
    }
  }
  hide('site-tools',!showView);
  const inPark = showView && active.id === park.id;
  hide('open-exhibits', !inPark);
  const stops = showView && active.stops;
  hide('site-stop', !stops);
  hide('park-note', !inPark && !stops);
  hide('site-credit', !active?.osm);
  hide('site-sources', !active?.streetSources);
  if (inPark || stops) {
    const note = inPark ? '서울함 앞갑판 · 공원 대표 위치 · 배치 추정' :
      active.roadsOnly ? '도로 중심선과 폭을 추정했습니다. 주변 건물은 표시하지 않습니다.' :
      earth.cut() ? '일부 면을 걷어 낸 보기 · 배치 추정' :
      earth.sloped() ? '사진에서 확인된 면 · 위치와 치수 추정' : '외벽은 사선 보기에서 잘 보입니다';
    if ($('site-note').textContent !== note) $('site-note').textContent = note;
  }
  if (stops) {
    const control = $('site-stop');
    if (control.dataset.region !== active.id) {
      control.dataset.region = active.id;
      control.replaceChildren(new Option('구역 전체', ''));
      for (const [label,group] of [['거리와 건물',stops.filter(s=>!s.cut)],['가려진 부분 보기',stops.filter(s=>s.cut)]]) {
        if (!group.length) continue;
        const options = document.createElement('optgroup');
        options.label = label;
        options.append(...group.map(stop => new Option(stop.name, stop.id)));
        control.append(options);
      }
    }
    control.value = stops.includes(selectedStop) ? selectedStop.id : '';
  }
  if (!showView || !active.evidence) {
    if ($('evidence-toggle').getAttribute('aria-pressed')==='true') toggleEvidence(false);
  }
  if(showView){
    hide('evidence-toggle',!active.evidence);
    $('site-name').textContent=active.name;
    $('top-view').setAttribute('aria-pressed',String(!earth.sloped()));
    $('angle-view').setAttribute('aria-pressed',String(earth.sloped()));
  }
  if (selected) {
    const mark = earth.project(selected);
    if (mark) occupied.push(mark);
  }
  const spacing = w < 600 ? 0.84 : 1;
  for (const { place, button } of labels) {
    const c = visible ? earth.project(place, 0.39) : null;
    const hideLabel =
      !c ||
      c.y < 65 ||
      c.y > h - 50 ||
      c.x < 32 ||
      c.x > w - 32 ||
      occupied.length >= (w < 600 ? 6 : 12) ||
      occupied.some(
        (q) => Math.abs(q.x - c.x) < 51 * spacing && Math.abs(q.y - c.y) < 42 * spacing,
      );
    button.hidden = hideLabel;
    if (hideLabel) continue;
    occupied.push(c);
    button.style.left = c.x + 'px';
    button.style.top = c.y + 'px';
  }
}
function path(points) {
  let last = null;
  ctx.beginPath();
  for (const p of points) {
    const xy = earth.project(p);
    if (xy) {
      if (last) ctx.lineTo(xy.x, xy.y);
      else ctx.moveTo(xy.x, xy.y);
    }
    last = xy;
  }
}
function drawGrid() {
  const bounds = earth.cameraBounds();
  if (!bounds) return;
  const { north, south, east, west } = bounds;
  const step =
    [
      0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15,
      30,
    ].find((v) => v >= Math.max(north - south, east - west) / 21) || 30;
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = '#e3fdff52';
  const lat0 = Math.ceil(south / step) * step;
  const lon0 = Math.ceil(west / step) * step;
  const lngs = Array.from({ length: 129 }, (_, i) => west + ((east - west) * i) / 128);
  const lats = Array.from({ length: 97 }, (_, i) => south + ((north - south) * i) / 96);
  for (let lat = lat0; lat < north; lat += step) {
    path(lngs.map((lon) => ({ lon, lat })));
    ctx.stroke();
  }
  for (let lon = lon0; lon < east; lon += step) {
    path(lats.map((lat) => ({ lon, lat })));
    ctx.stroke();
  }
}
function point(p, letter) {
  const c = earth.project(p);
  if (!c) return;
  ctx.beginPath();
  ctx.arc(c.x, c.y, letter ? 10 : 6, 0, Math.PI * 2);
  ctx.fillStyle = '#76ffde';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#042b2f';
  ctx.stroke();
  if (letter) {
    ctx.fillStyle = '#052c30';
    ctx.font = 'bold 12px "Segoe UI",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(letter, c.x, c.y + 4);
  } else {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 11, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#40dfcf';
    ctx.stroke();
  }
}
function scaleBar() {
  const space = w < 600 ? 72 : 110;
  const { x, y } = earth.screenCenter();
  const at = (delta) => earth.pick(x + delta, y);
  const a = at(-space / 2),
    b = at(space / 2);
  if (!a || !b) {
    hide('scale');
    return;
  }
  const m = surfaceDistance(earth.geod, a, b);
  if (!(m > 0)) return hide('scale');
  const step = scaleStep(m);
  // Refine the projected length at global zoom, where pixels/metre is nonlinear.
  let px = (space * step) / m;
  for (let i = 0; i < 3; i++) {
    const from = at(-px / 2),
      to = at(px / 2);
    if (!from || !to) break;
    px *= step / surfaceDistance(earth.geod, from, to);
  }
  hide('scale', false);
  $('bar').style.width = px + 'px';
  $('scale-text').textContent = distanceLabel(step);
}
function paint() {
  if (!earth) return;
  if (!$('splash').querySelector('button')) $('splash').hidden = true;
  ctx.clearRect(0, 0, w, h);
  if ($('grid').checked) drawGrid();
  if (track.length) {
    path(track);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#083137c9';
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#6affdb';
    ctx.stroke();
  }
  segment.forEach((p, i) => point(p, i ? 'B' : 'A'));
  if (selected) point(selected);
  drawLabels();
  readout();
  scaleBar();

  document.body.classList.toggle('zoomed', earth.height() < 8500000);
  const orbit = earth.turnInfo();
  hide('view-orbit', !orbit || measuring || Boolean(selected));
  const floorView = earth.cut() && earth.site()?.id === 'sinchon' &&
    ['floor4','floor4-full','stairs','landing','lobby','range','practice','practice-top'].includes(earth.cut());
  hide('floor-context', !floorView);
  if (floorView) $('floor-context').textContent = earth.cut()==='floor4' ? '천장 포함' : '4층 함께 보기';
  if (orbit) {
    $('turn-reset').textContent = orbit.degrees + '°';
    $('view-orbit').setAttribute('aria-busy',String(orbit.loading));
    $('tilt-up').disabled = orbit.row === 1;
    $('tilt-down').disabled = orbit.row === 2;
  }
  const heading = earth.heading();
  hide('north', Math.abs(heading) < 0.1);
  $('needle').style.transform = 'rotate(' + heading + 'deg)';
  const optical = earth.magnification();
  $('altitude').textContent = distanceLabel(earth.height()) + (optical > 1.01 ? ' · ' + optical.toFixed(1) + '×' : '');
  $('zoom-in').disabled = !earth.canZoomIn();
  $('zoom-out').disabled = earth.height() > 79990000;
}
function resetView() {
  closeLayers();
  closeSearch();
  if (!measuring) showPoint(null);
  clearSceneHash();
  selectedStop = null;
  earth.home();
}
function toggleEvidence(enabled) {
  $('evidence-toggle').setAttribute('aria-pressed',String(enabled));
  hide('evidence-key',!enabled);
  earth.showEvidence(enabled);
}
const cards = regionCards(sites);
let previousCards = [];
function shuffleScenes() {
  const chosen = sampleRegions(cards, previousCards);
  previousCards = chosen;
  hide('scene-credit', !chosen.some(card => card.osm));
  hide('scene-sources', !chosen.some(card => sites.some(s => s.streetSources && s.name === card.place)));
  $('scene-grid').replaceChildren(...chosen.map(card => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.place = card.place;
    button.setAttribute('aria-label', card.title + ' 보기');
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.src = './previews/' + card.image + (card.revision ? '?v=' + card.revision : '');
    const title = document.createElement('strong');
    title.innerHTML = icon('arrow');
    title.prepend(card.title);
    const subtitle = document.createElement('small');
    subtitle.textContent = card.area;
    button.append(image, title, subtitle);
    button.onclick = () => {
      $('scenes').close();
      navigate(places.find(place => place.name === card.place));
    };
    return button;
  }));
}

function frameSubject() {
  const route = regionRoute(location.hash,sites);
  const site = route?.site ?? earth.site();
  if (!site || measuring) return earth.recenter();
  const stop = route?.stop ?? (site.stops?.includes(selectedStop) ? selectedStop : null);
  showPoint(null);
  const view = stop?.cut || earth.sloped() || !earth.site() ? 'slope' : 'plan';
  earth.visit(site, view, !stop && Boolean(site.overview), stop);
}

function bindCameraSettings() {
  const widgets = { rotation:$('camera-rotation'), zoom:$('camera-zoom') };
  const storageKey = 'earth.camera.v1';
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  function apply(save) {
    const values = {};
    for (const [key,input] of Object.entries(widgets)) {
      values[key] = input.valueAsNumber / 100;
      $(input.id+'-value').textContent = input.value+'%';
    }
    earth.setControls(values);
    if (save) {
      try { localStorage.setItem(storageKey,JSON.stringify(values)); } catch {}
    }
  }
  for (const [key,input] of Object.entries(widgets)) {
    if (Number.isFinite(saved?.[key])) input.value = saved[key] * 100;
    input.oninput = () => apply(true);
  }
  $('camera-defaults').onclick = () => {
    for (const input of Object.values(widgets)) input.value = input.defaultValue;
    apply(true);
  };
  apply(false);
}

function bindControls() {
  bindCameraSettings();
  $('frame-subject').onclick = frameSubject;
  $('open-exhibits').onclick = () => gallery.show();
  $('evidence-toggle').onclick = () => toggleEvidence($('evidence-toggle').getAttribute('aria-pressed')!=='true');
  $('open-scenes').onclick = () => {
    closeLayers();
    closeSearch();
    shuffleScenes();
    $('scenes').showModal();
  };
  $('shuffle-scenes').onclick = shuffleScenes;
  $('site-stop').onchange = () => {
    const site = earth.site();
    if (!site?.stops) return;
    const stop = site.stops.find(s => s.id === $('site-stop').value);
    if (stop) visitSite(site, null, null, stop);
    else $('site-fit').click();
  };
  function changeView(view) {
    const site = earth.site();
    if (site?.stops?.includes(selectedStop) && earth.sloped() !== (view === 'slope')) earth.visit(site, view, false, selectedStop);
    else if (site?.fitHeights && earth.sloped() !== (view === 'slope')) earth.visit(site, view, true);
    else earth.setView(view);
  }
  $('top-view').onclick = () => changeView('plan');
  $('angle-view').onclick = () => changeView('slope');
  $('site-fit').onclick = () => {
    const site = earth.site();
    if(site) {
      selectedStop = null;
      if (site.stops) setSceneHash('#'+site.id);
      earth.visit(site,earth.sloped()?'slope':'plan',true);
    }
  };
  $('close-scenes').onclick = () => $('scenes').close();
  $('turn-left').onclick = () => earth.turn(-30);
  $('turn-right').onclick = () => earth.turn(30);
  $('turn-reset').onclick = () => earth.turn(0);
  $('tilt-up').onclick = () => earth.tilt(-1);
  $('tilt-down').onclick = () => earth.tilt(1);
  $('floor-context').onclick = () => {
    const site = earth.site();
    const target = earth.cut()==='floor4' ? 'floor4-full' : 'floor4';
    const stop = site?.stops?.find(item => item.id===target);
    if (stop) visitSite(site,null,null,stop);
  };
  $('north').onclick = () => earth.turn(0);
  $('home').onclick = resetView;
  $('zoom-in').onclick = () => earth.zoom(.75);
  $('zoom-out').onclick = () => earth.zoom(4/3);
  $('layers-toggle').onclick = () => {
    closeSearch();
    const panel = $('layers-panel');
    panel.hidden = !panel.hidden;
    $('layers-toggle').setAttribute('aria-expanded', !panel.hidden);
  };
  $('close-layers').onclick = closeLayers;
  document.querySelectorAll('input[name=layer]').forEach(
    (el) =>
      (el.onchange = () => {
        earth.setLayer(el.value);
        $('layer-note').textContent = {
          terrain: '고도와 수심에 따른 지형의 색상입니다.',
          gray: '고저 차이를 명암으로 살펴봅니다.',
        }[el.value];
      }),
  );
  for (const id of ['show-labels', 'grid']) $(id).onchange = earth.redraw;
  $('help-toggle').onclick = () => {
    closeLayers();
    closeSearch();
    $('help').showModal();
  };
  $('close-help').onclick = () => $('help').close();
  $('measure').onclick = () => toggleMeasure(!measuring);
  $('redo').onclick = () => {
    segment = [];
    updateMeasure();
  };
  $('stop').onclick = () => toggleMeasure(false);
  $('dismiss-point').onclick = () => showPoint(null);
  $('zoom-here').onclick = () =>
    earth.flyTo({ ...selected, height: Math.max(lowLimit, earth.height() * 0.18) }, 1.05);
  $('copy').onclick = async () => {
    const coords = plainCoords(selected);
    try {
      await navigator.clipboard.writeText(coords);
      notify('좌표를 복사했습니다.');
    } catch {
      $('location-coords').textContent = coords;
      $('location-coords').style.userSelect = 'text';
      notify('표시된 좌표를 선택해 복사하세요.');
    }
  };
  ans.onfocus = ans.oninput = listPlaces;
  ans.onclick = () => {
    if (search.hidden) listPlaces();
  };
  $('clear').onclick = () => {
    ans.value = '';
    ans.focus();
    listPlaces();
  };
  $('search-form').onsubmit = (e) => {
    e.preventDefault();
    const choice = suggestions[Math.max(0, focusIndex)];
    if (choice) navigate(choice);
  };
  ans.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length) {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const start = focusIndex < 0 && step < 0 ? 0 : focusIndex;
        focusSuggestion((start + step + suggestions.length) % suggestions.length);
      }
    }
    if (e.key === 'Escape') {
      closeSearch();
      ans.blur();
      e.stopPropagation();
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#finder')) closeSearch();
    if (!e.target.closest('#layers-toggle,#layers-panel')) closeLayers();
  });
  const blocked = target =>
    $('help').open || $('scenes').open || $('exhibits').open ||
    target?.closest?.('input, textarea, select, [contenteditable]');
  bindCameraKeys(document, {
    blocked,
    size: () => Math.min(w,h),
    move: ({x,y,turn}) => earth.nudge(x,y,turn),
  });
  document.addEventListener('keydown', (e) => {
    if (blocked(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    const k = cameraKey(e);
    const arrow = { arrowup: [0,-1], arrowdown: [0,1], arrowleft: [-1,0], arrowright: [1,0] }[k];
    if (arrow) {
      e.preventDefault();
      const step = Math.min(36, Math.min(w, h) * 0.05);
      if (!e.shiftKey) earth.nudge(-arrow[0]*step,-arrow[1]*step);
      else if (arrow[0]) earth.turn(arrow[0] * 10);
      else earth.tilt(arrow[1]);
    } else if (k === 'n') earth.turn(0);
    else if (k === 'f' && !e.repeat) frameSubject();
    else if (k === 'escape') {
      if (!$('layers-panel').hidden) closeLayers();
      else if (!search.hidden) closeSearch();
      else if (measuring) toggleMeasure(false);
      else showPoint(null);
    } else if (k === '/') {
      e.preventDefault();
      ans.focus();
    } else if (k === 'h') resetView();
    else if (k === 'm') toggleMeasure(!measuring);
    else if (k === '+' || k === '=') earth.zoom(.75);
    else if (k === '-') earth.zoom(4/3);
  });
}
function followSceneLink() {
  const route = parseExhibit(location.hash);
  if (route) return visitSite(park, route.exhibit, route.index);
  $('exhibits').close();
  const target = regionRoute(location.hash, sites);
  if(target) visitSite(target.site, null, null, target.stop);
}
resize();
window.addEventListener('resize', resize);
try {
  earth = await createGlobe({ notify, onClick, onMove, paint, fail });
  makeLabels();
  bindControls();
  window.addEventListener('hashchange', followSceneLink);
  followSceneLink();
  earth.redraw();
} catch (error) {
  console.error(error);
  fail(error);
}
