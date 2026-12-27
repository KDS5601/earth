# 세계 가상화 프로젝트

[English](README.md) · **한국어**

여러 사람이 실제 장소의 사진과 위치를 모아 3D 지구를 함께 만들고, 필요한 건물이나 구역을 게임·그림·영상·지도에 쓸 수 있도록 하는 프로젝트입니다.

[**1:1 지구 지도 열기**](https://kds5601.github.io/earth/)

## 첫 번째 기본 지도

실제 크기의 WGS84 타원체에 지도를 입혔습니다. 지구 중심 기준 좌표의 한 단위는 1m이며 두 지점 사이의 거리는 타원체 표면을 따라 계산합니다. 산과 해저의 음영은 영상에 담긴 모습입니다. 실제 지형 높이, 3D 건물, 공동 편집은 후속 작업입니다.

- 드래그로 지구를 돌리고 휠이나 두 손가락으로 확대합니다. **H**는 지구 전체 보기, **N**은 북쪽 정렬입니다.
- **/**를 누르고 등록된 장소 이름이나 위도, 경도를 입력합니다. 서초동 대법원은 `37.49227, 127.00524`로도 찾을 수 있습니다. 지표를 클릭하면 좌표를 복사할 수 있습니다.
- **M**을 누르고 지도에서 두 지점을 클릭하거나 검색하면 거리가 표시됩니다. **Esc**로 종료합니다. 축척 막대는 화면 중심 기준입니다.

### 내 PC에서 실행하기

Node.js 22.17 이상과 pnpm이 필요합니다. 별도의 API 키 없이 저장소 최상위 폴더에서 실행할 수 있습니다.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm start
```

WebGL 2를 지원하는 브라우저로 [로컬 지도](http://127.0.0.1:5186/)를 엽니다. `pnpm build`는 `dist/`에 정적 사이트를 만듭니다. 처음 빌드한 뒤에는 `node scripts/serve.mjs --no-build`로 다시 실행할 수 있습니다. 상세 도로 지도에는 인터넷 연결이 필요합니다.

### 지도 자료와 배포

- 지구본은 [CesiumJS](https://github.com/CesiumGS/cesium), 거리 계산은 [GeographicLib](https://geographiclib.sourceforge.io/html/js/)를 사용합니다.
- 지구 영상은 [NASA 지구관측소의 Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/) 중 2004년 8월의 지형·수심 음영 자료입니다. 대체 지도는 [Natural Earth](https://www.naturalearthdata.com/)입니다.
- 상세 지도 © [OpenStreetMap 기여자](https://www.openstreetmap.org/copyright). 화면에 필요한 구역을 온라인으로 요청합니다. [타일 사용 정책](https://operations.osmfoundation.org/policies/tiles/)에 따라 대규모 서비스로 확장하기 전에 별도 공급자를 검토합니다. 장소 검색어는 기기에서 처리합니다.
- GitHub Pages는 `main`의 `/docs`를 게시하며 지정한 버전의 라이브러리와 NASA 영상을 인터넷으로 불러옵니다. 사진 제출, 위치 권한, 로그인 없이 사용할 수 있습니다.

## 설계 문서

- [유사 프로젝트 검토와 대법원 사례](docs/유사-프로젝트-검토.md)
- [3D 지구 공동 편집기 설계안](docs/공동-편집기-설계.md)

## 실내 구현과 사생활 보호

아파트 단지는 건물 외관과 산책로, 로비, 복도 같은 공용공간까지만 구현합니다. **개별 세대와 단독주택의 내부는 만들지 않습니다.** 열린 문이나 창문, 거울을 통해 집 안이 보이는 부분은 사진에서 제외해 주시기 바랍니다. 공용공간도 지도 공개와 모델 다운로드 허용 여부를 각각 확인합니다.

## 이용 조건

이 프로젝트의 자체 코드와 문서에는 MIT 조건에 한 가지 용도 제한을 추가한 [영문 라이선스](LICENSE)를 적용합니다. 표준 MIT와 구분하기 위해 `LicenseRef-Earth-No-Claude-Training-1.0`으로 표시합니다.

- Claude와 Claude Code로 코드를 작성·검토·수정하고 프로젝트에 기여할 수 있습니다. 상업적 이용, 재배포, 다른 계열 모델의 학습도 허용합니다.
- 이 프로젝트의 코드나 문서를 **Anthropic의 Claude 계열 모델 학습 데이터로 사용하는 것만 제한합니다.** 사전 학습, 추가 학습, 미세 조정에 모두 적용됩니다.
- 전체 또는 상당 부분을 재배포할 때는 저작권 표시와 라이선스 전문을 함께 제공합니다. 외부 지도 데이터, 사진, 3D 모델 등에는 각 자료의 원래 이용 조건이 적용됩니다.

Claude 개인용 계정에서 프로젝트 자료를 다룰 때는 [모델 개선 설정](https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings)을 확인하고, 학습용 데이터 제공을 꺼 두는 것을 권장합니다. [피드백으로 제출한 대화](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training)는 별도로 처리될 수 있습니다.
