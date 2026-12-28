import { parseLatLon, plainCoords } from './geo.js?v=surface1';
import { park, exhibits } from './park.js?v=ship2';
import { sites, siteFocus } from './sites.js?v=regions3';

// Curated camera targets, not surveyed boundaries. Order sets collision priority on the globe.
const data = [
  ['서울', 'Seoul', '대한민국', 37.5665, 126.978, 36000],
  ['도쿄', 'Tokyo', '일본', 35.6812, 139.7671, 35000],
  ['베이징', 'Beijing', '중국', 39.9042, 116.4074, 48000],
  ['타이베이', 'Taipei', '대만', 25.033, 121.5654, 24000],
  ['울란바토르', 'Ulaanbaatar', '몽골', 47.9188, 106.9176, 30000],
  ['마닐라', 'Manila', '필리핀', 14.5995, 120.9842, 32000],
  ['방콕', 'Bangkok', '태국', 13.7563, 100.5018, 35000],
  ['뉴델리', 'New Delhi', '인도', 28.614, 77.209, 46000],
  ['이르쿠츠크', 'Irkutsk', '러시아', 52.2869, 104.305, 29000],
  ['싱가포르', 'Singapore', '싱가포르', 1.3521, 103.8198, 48000],
  ['시드니', 'Sydney', '호주', -33.8688, 151.2093, 34000],
  ['오클랜드', 'Auckland', '뉴질랜드', -36.8509, 174.7645, 39000],
  ['자카르타', 'Jakarta', '인도네시아', -6.2088, 106.8456, 46000],
  ['두바이', 'Dubai', '아랍에미리트', 25.2048, 55.2708, 42000],
  ['파리', 'Paris', '프랑스', 48.8566, 2.3522, 28000],
  ['런던', 'London', '영국', 51.5074, -0.1278, 34000],
  ['베를린', 'Berlin', '독일', 52.52, 13.405, 32000],
  ['로마', 'Rome', '이탈리아', 41.9028, 12.4964, 30000],
  ['이스탄불', 'Istanbul', '튀르키예', 41.0082, 28.9784, 36000],
  ['모스크바', 'Moscow', '러시아', 55.7558, 37.6173, 47000],
  ['카이로', 'Cairo', '이집트', 30.0444, 31.2357, 32000],
  ['나이로비', 'Nairobi', '케냐', -1.2921, 36.8219, 30000],
  ['케이프타운', 'Cape Town', '남아프리카 공화국', -33.9249, 18.4241, 33000],
  ['라고스', 'Lagos', '나이지리아', 6.5244, 3.3792, 48000],
  ['다카르', 'Dakar', '세네갈', 14.7167, -17.4677, 31000],
  ['뉴욕', 'New York', '미국', 40.7128, -74.006, 34000],
  ['로스앤젤레스', 'Los Angeles', '미국', 34.0522, -118.2437, 50000],
  ['샌프란시스코', 'San Francisco', '미국', 37.7749, -122.4194, 25000],
  ['밴쿠버', 'Vancouver', '캐나다', 49.2827, -123.1207, 34000],
  ['멕시코시티', 'Mexico City', '멕시코', 19.4326, -99.1332, 42000],
  ['리마', 'Lima', '페루', -12.0464, -77.0428, 46000],
  ['상파울루', 'São Paulo', '브라질', -23.5505, -46.6333, 47000],
  ['부에노스아이레스', 'Buenos Aires', '아르헨티나', -34.6037, -58.3816, 39000],
  ['호놀룰루', 'Honolulu', '미국', 21.307, -157.858, 30000],
  ['앵커리지', 'Anchorage', '미국', 61.2181, -149.9003, 33000],
  ['레이캬비크', 'Reykjavík', '아이슬란드', 64.1466, -21.9426, 28000],
  ['부산', 'Busan', '대한민국', 35.1796, 129.0756, 34000],
  ['인천', 'Incheon', '대한민국', 37.4563, 126.7052, 33000],
  ['대구', 'Daegu', '대한민국', 35.8714, 128.6014, 32000],
  ['대전', 'Daejeon', '대한민국', 36.3504, 127.3845, 26000],
  ['세종', 'Sejong', '대한민국', 36.4801, 127.289, 27000],
  ['광주', 'Gwangju', '대한민국', 35.1595, 126.8526, 27000],
  ['제주도', 'Jeju Island', '대한민국', 33.377, 126.54, 105000],
  ['경주', 'Gyeongju', '대한민국', 35.8562, 129.2247, 21000],
  ['수원', 'Suwon', '대한민국', 37.2636, 127.0286, 21000],
  ['강릉', 'Gangneung', '대한민국', 37.7519, 128.8761, 20000],
  ['오사카', 'Osaka', '일본', 34.6937, 135.5023, 27000],
  ['상하이', 'Shanghai', '중국', 31.2304, 121.4737, 35000],
  ['홍콩', 'Hong Kong', '중국', 22.3193, 114.1694, 35000],
  ['하노이', 'Hanoi', '베트남', 21.0278, 105.8342, 29000],
  ['블라디보스토크', 'Vladivostok', '러시아', 43.1155, 131.8855, 37000],
  ['에베레스트', 'Everest', '히말라야', 27.9881, 86.925, 44000, 'landmark'],
  [
    '대법원',
    'Supreme Court of Korea',
    '대한민국 · 서울 서초구 서초대로 219',
    37.49227,
    127.00524,
    940,
    'landmark',
  ],
  ['경복궁', 'Gyeongbokgung', '대한민국 · 서울 종로구', 37.5796, 126.977, 1650, 'landmark'],
  [
    '국회의사당',
    'National Assembly',
    '대한민국 · 서울 영등포구',
    37.5323,
    126.9143,
    1450,
    'landmark',
  ],
  ['충칭 스바티', 'Chongqing Shibati', '중국 · 위중구 · 十八梯 · 등롱 광장', 29.5552, 106.5698, 1800, 'landmark'],
  ['한라산', 'Hallasan', '대한민국 · 제주도', 33.3617, 126.5292, 18000, 'landmark'],
  ['에펠탑', 'Eiffel Tower', '프랑스 · 파리', 48.85837, 2.29448, 1500, 'landmark'],
  ['대한민국', 'South Korea', '한반도', 36.05, 127.85, 1050000, 'region'],
  ['일본', 'Japan', '동아시아', 37, 138, 2600000, 'region'],
  ['중국', 'China', '동아시아', 35, 105, 6100000, 'region'],
  ['미국', 'USA', '북아메리카', 39, -98, 5600000, 'region'],
];
export const places = data.map(([name, english, area, lat, lon, height, kind = 'city']) => ({
  name,
  english,
  area,
  lat,
  lon,
  height,
  kind,
}));
const parkPoint = { kind: 'landmark', lat: park.lat, lon: park.lon, height: park.approachHeight };
places.push({
  ...parkPoint, name: park.name, english: 'Seoul Battleship Park', area: '서울 마포구 · 전시 7곳',
  aliases: ['서울함', '망원한강공원', '서울함 공원', '서울함공원 전시', 'Seoul Naval Park'],
});
for (const exhibit of exhibits) {
  places.push({
    ...parkPoint, name: exhibit.name, english: exhibit.english, area: park.name + ' · 전시',
    aliases: [...exhibit.aliases, ...exhibit.views, exhibit.id, 'kr-seoul-park-' + exhibit.id,
      '서울함 ' + exhibit.name, park.name + ' ' + exhibit.name],
    exhibit,
  });
}
for (const site of sites.filter(s => s.stops)) {
  for (const target of [site, ...site.stops]) {
    const position = target.lat == null ? siteFocus(site, null, target, 'plan') : target;
    places.push({
      name: target.name, english: target.english ?? target.id, aliases: target.aliases, kind: 'landmark',
      lat: position.lat, lon: position.lon, height: target.height ?? site.approachHeight,
      area: target === site ? site.area : target.cut ? site.name + ' · 부분 보기' : site.name + ' · 배치 추정',
      site, stop: target === site ? (site.overview ? null : site.stops[0]) : target,
    });
  }
}
const popular = [park.name, '신촌 명물길', '충칭 스바티', '대법원', '서울', '제주도', '도쿄', '뉴욕'];
const fold = (v) => v.toLowerCase().replaceAll(/\s/g, '');
export function searchPlaces(term) {
  const keyword = fold(term);
  if (!keyword) return popular.map((name) => places.find((p) => p.name === name));
  const loc = parseLatLon(term);
  if (loc) return [{ ...loc, name: plainCoords(loc), area: 'WGS84', height: 3400, kind: 'point' }];
  const rank = (p) => {
    const names = [p.name, p.english, p.area, ...(p.aliases || [])].map(fold);
    if (names.includes(keyword)) return 0;
    if (names.some((n) => n.startsWith(keyword))) return 1;
    if (names.some((n) => n.includes(keyword))) return 2;
    if (
      fold(p.area + p.name).includes(keyword) ||
      fold(p.area.split(' · ')[0] + p.name).includes(keyword)
    )
      return 3;
    return 4;
  };
  return places
    .filter((p) => rank(p) < 4)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 8)
    .map(p => {
      if (!p.exhibit) return p;
      const match = p.exhibit.views.findIndex(label => fold(label) === keyword);
      return { ...p, shot: Math.max(0, match) };
    });
}
