import { sections } from './sections.js?v=jun6-ae0d8cd';

// Approved public frame and camera targets for the integrated Sinchon preview.
export const sinchon = {
  id: 'sinchon', name: '신촌 명물길', lat: 37.5575, lon: 126.93755,
  english: 'Sinchon Myeongmul-gil', area: '서울 서대문구 · 유플렉스와 명물길 일대',
  aliases: ['신촌', '명물길', '연세로', 'Sinchon'], revision: 'ae0d8cd87105595583add854993dd6e1a6264a92',
  evidence: true, osm: true, yaw: 25, side: 240, target: [-4, 3, 0], tilt: 58,
  approachHeight: 42, fitHeights: { plan: 300, slope: 300 },
  overview: { target: [-4, 22.8, 0], span: [256, 141] },
  // Public search references are independent of the framing of each view.
  stops: [
    { id: 'galbi', pin: true, name: '형제갈비', english: 'Hyeongje Galbi', lat: 37.557862, lon: 126.937343,
      aliases: ['신촌 형제갈비', '명물1길', '명물길 2'], target: [0.7, 28.8, 12.8], height: 42 },
    { id: 'junction', name: '명물길 교차로', english: 'Myeongmul junction',
      aliases: ['명물1길 교차로', '신촌 교차로', '명물길 보행자우선도로'], target: [-1.62, 15.23, 4], height: 76 },
    { id: 'uplex', pin: true, name: '신촌 유플렉스', english: 'Sinchon U-PLEX', lat: 37.55675, lon: 126.9366132,
      aliases: ['유플렉스', '현대백화점 신촌점', 'Uplex', '신촌 전광판'], target: [-110, -38, 21], height: 54 },
    { id: 'shops', name: '명물길 23·27', english: 'Myeongmul shops', lat: 37.558173, lon: 126.938047,
      aliases: ['명물길 23', '명물길 27', '신촌 상가'], target: [69.7, 47.5, 12.8], height: 46 },
    { id: 'junseong', pin: true, name: '준성빌딩', english: 'Junseong Building',
      aliases: ['명물길 32', '신촌 양궁카페', '준성빌딩 공용부', '준성빌딩 1층', '신촌 준성빌딩', '신촌 로빈훗'], target: [98, 26, 13.7], height: 31 },
    ...sections,
  ],
};

export const terrainCards = [
  { place: '서울', title: '서울 주변', area: '대한민국 · 한강과 주변 산지', image: 'seoul-terrain.jpg' },
  { place: '한라산', title: '한라산 주변', area: '제주도 · 한라산과 해안 지형', image: 'halla-terrain.jpg' },
];

export function regionCards(sites) {
  return [...sites.map(site => ({
    place: site.name, title: site.title ?? site.name, area: site.area,
    image: site.id + '/card.webp', revision: site.revision, osm: site.osm,
  })), ...terrainCards];
}

export function regionRoute(hash, sites) {
  const [region, key, ...extra] = hash.slice(1).split('/');
  if (extra.length) return null;
  const site = sites.find(s => s.id === region);
  if (!site) return null;
  if (key === undefined) return { site, stop: site.overview ? null : site.stops?.[0] };
  const stop = site.stops?.find(s => s.id === key);
  return stop ? { site, stop } : null;
}

// Partial Fisher–Yates. Keep at most four cards mounted and fetch only their thumbnails.
export function sampleRegions(pool, previous = [], random = Math.random) {
  const count = 4;
  const size = Math.min(pool.length, count);
  const swaps = new Map(), result = [];
  for (let i = 0; i < size; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    result.push(pool[swaps.get(j) ?? j]);
    swaps.set(j, swaps.get(i) ?? i);
  }
  if (size > 1 && result.every(card => previous.includes(card))) {
    // If a redraw picked exactly the same set, draw a replacement from the
    // unpicked tail. Preserve an equal chance for each slot to be replaced.
    if (pool.length > size) {
      const k = size + Math.floor(random() * (pool.length-size));
      result[Math.floor(random()*size)] = pool[swaps.get(k) ?? k];
    } else if (result[0] === previous[0]) result.push(result.shift());
  }
  return result;
}
