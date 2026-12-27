// Reviewed stills from the seven v2 studies, source revision 12eac413e7d2524c9785f0f3a915cd8a148f4e44.
// A single public park reference, never an inferred floor plan or a surveyed berth.
export const park = {
  id: 'seoul-ship', name: '서울함공원', lat: 37.5532, lon: 126.89758,
  evidence: true, yaw: 52, side: 32, target: [.87, .07, 5.62], tilt: 58,
  focus: [.87, 9.064], approachHeight: 39, fitHeights: { plan: 47, slope: 39 },
};

export const exhibits = [
  { id: 'foredeck', name: '서울함 앞갑판과 함교', english: 'Seoul foredeck and bridge',
    aliases: ['서울함 외관', '갑판', 'FF-952', '함교'], views: ['함교와 갑판', '갑판에서', '측면 실루엣', '함교 정면'] },
  { id: 'dolgorae', name: '돌고래급 잠수정', english: 'Dolgorae submarine',
    aliases: ['잠수함', '잠수정', '돌고래호', '돌고래급 잠수함', '잠수정 단면', 'periscope'], views: ['절개면', '잠망경', '원형 출입구', '계기판', '전시 구역 전체'] },
  { id: 'wheelhouse', name: '조타실', english: 'Wheelhouse', aliases: ['조타실 전시'], views: ['조타실', '조타륜', '창가 좌석'] },
  { id: 'berth', name: '수병 침실', english: 'Berthing exhibit', aliases: ['침실', '생활관', '침상'], views: ['침실 전경', '침상과 수납장'] },
  { id: 'radio', name: '통신대', english: 'Radio desk', aliases: ['통신실', '무전기'], views: ['통신대', '시계와 수화기'] },
  { id: 'gauges', name: '기관 제어반', english: 'Instrument gallery', aliases: ['기관실', '제어반'], views: ['제어반 전경', '왼쪽 계기열', '오른쪽에서'] },
  { id: 'plotting', name: '전탐실', english: 'Plotting room', aliases: ['전탐실 전시'], views: ['전탐실 전경', '뒤쪽 전시대'] },
];

export const parkRoot = 'previews/' + park.id;
export const thumbnail = exhibit => parkRoot + '/' + exhibit.id + '.webp';
export const still = (exhibit, index) => parkRoot + '/' + exhibit.id + '-' + index + '.jpg';

export function exhibitHash(exhibit, index = 0) {
  return '#' + park.id + '/' + exhibit.id + '/' + (index + 1);
}

// Only known scenes and valid view numbers may select a file.
export function parseExhibit(hash) {
  const [site, id, position = '1', ...rest] = hash.split('/');
  if (site !== '#' + park.id || rest.length || !/^[1-9]\d*$/.test(position)) return null;
  const exhibit = exhibits.find(item => item.id === id);
  const index = Number(position) - 1;
  return exhibit && index < exhibit.views.length ? { exhibit, index } : null;
}
