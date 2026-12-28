# 세계 가상화 프로젝트

[English](README.md) · **한국어**

[**지형 탐색 화면 열기**](https://kds5601.github.io/earth/)

여러 사람이 현실 공간을 3D로 모델링하고, 각자 필요한 모델을 제작 도구에서 재사용하는 프로젝트입니다. 이 저장소는 **탐색 전용 웹**을 관리합니다. 지구를 돌리거나 확대하고, 장소와 좌표를 검색할 수 있습니다. 지역 탐색에서는 미리 렌더링한 서울과 한라산 지형, [충칭 스바티 등롱 광장](https://kds5601.github.io/earth/#shibati)의 외관을 볼 수 있습니다.

## 모델 원본과 기여

[홈페이지 기여 API](https://kds5601.github.io/earth/guide.html#contribute)를 이용하면 GitHub 플러그인이나 로그인 없이 바로 기여할 수 있습니다. 공공장소 사진은 권한 문제가 뚜렷할 때만 확인합니다. 넓은 풍경은 AI가 [광역 API](https://earth-contributions.vivaciousaccordion32.chatgpt.site/openapi.json)로 윤곽을 추출합니다. 카메라 위치와 촬영 방향은 계산에만 쓰고 원본 사진은 기기에 둡니다.

[별도 원본 저장소](https://github.com/KDS5601/earth-assets)에 모델별 명세, C# 생성기, 수치 지형 자료와 [OpenAPI 명세](https://github.com/KDS5601/earth-assets/blob/main/openapi.json)를 관리합니다. 원본을 받는 쪽에서 3D 모델을 만들고 각자의 방식으로 사용합니다.

웹에는 미리 렌더링한 이미지만 게시합니다. 지구 전체와 한국 주변은 원본과 같은 고도 표본에서 음영과 색을 미리 계산합니다. 지역 미리보기는 실제 GLB 지형을 투영해 만듭니다. 탐색 시 외부 지도 타일이나 3D 원본을 불러오지 않으며 다운로드 기능을 두지 않습니다.

## 로컬 실행

Node.js 22.17 이상과 pnpm을 사용합니다. 일반 실행에는 미리보기 파일만 필요합니다.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm start
```

WebGL 2를 지원하는 브라우저에서 [로컬 탐색 화면](http://127.0.0.1:5186/)을 엽니다. GitHub Pages는 `main`의 `/docs`를 게시합니다. `pnpm build`는 `dist/explore`에 로컬용 정적 파일을 만듭니다.

미리보기를 갱신할 때는 같은 상위 폴더에 `earth-assets` 저장소를 준비하고 C# 생성기로 모델을 만든 다음 이 저장소에서 `pnpm previews`를 실행합니다. 다른 경로에 있다면 `EARTH_ASSET_DIR`을 지정합니다. 생성된 JPEG를 검토한 뒤 반영합니다.

지형의 출처는 [NOAA NCEI ETOPO 2022](https://doi.org/10.25921/fd45-gt74)이며 개략적인 지형을 표시합니다. 거리 계산은 [GeographicLib](https://geographiclib.sourceforge.io/html/js/)로 WGS84 타원체에서 수행합니다. 장소 검색은 기기에서 처리합니다.

## 설계 문서

- [유사 프로젝트 검토와 대법원 사례](docs/유사-프로젝트-검토.md)
- [현재 구조와 설계안](docs/공동-편집기-설계.md)

## 실내 구현과 사생활 보호

아파트 단지는 건물 외관과 산책로, 로비, 복도 같은 공용공간까지만 구현합니다. **개별 세대와 단독주택의 내부는 만들지 않습니다.** 기여자가 외관 사진을 미리 편집할 필요는 없습니다. 사진을 분석하는 AI는 원본을 그대로 두고 문이나 창문 너머, 거울에 비친 집 안을 모델과 관측 기록에서 제외합니다. 공용공간도 지도 공개와 모델 다운로드 허용 여부를 각각 확인합니다.

## 이용 조건

이 프로젝트의 자체 코드와 문서에는 MIT 조건에 한 가지 용도 제한을 추가한 [영문 라이선스](LICENSE)를 적용합니다. 표준 MIT와 구분하기 위해 `LicenseRef-Earth-No-Claude-Training-1.0`으로 표시합니다.

- Claude와 Claude Code로 코드를 작성·검토·수정하고 프로젝트에 기여할 수 있습니다. 상업적 이용, 재배포, 다른 계열 모델의 학습도 허용합니다.
- 이 프로젝트의 코드나 문서를 **Anthropic의 Claude 계열 모델 학습 데이터로 사용하는 것만 제한합니다.** 사전 학습, 추가 학습, 미세 조정에 모두 적용됩니다.
- 전체 또는 상당 부분을 재배포할 때는 저작권 표시와 라이선스 전문을 함께 제공합니다. 외부 지도 데이터, 사진, 3D 모델 등에는 각 자료의 원래 이용 조건이 적용됩니다.

Claude 개인용 계정에서 프로젝트 자료를 다룰 때는 [모델 개선 설정](https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings)을 확인하고, 학습용 데이터 제공을 꺼 두는 것을 권장합니다. [피드백으로 제출한 대화](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training)는 별도로 처리될 수 있습니다.

## 지구 위에서 확대하기

처음에는 3,600 × 1,800 지구를 보여 주고 확대하면 7,200 × 3,600, 21,600 × 10,800 수준의 지형을 필요한 만큼 불러옵니다. [NOAA ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model) 고도 표본 2억 3,328만 개를 사용하며 남북 방향으로 약 1.85km 간격입니다. 상세 모델을 만들지 않은 곳은 확대하더라도 개별 건물이 표시되지 않습니다. 원본 저장소의 `grids/relief60`을 준비하고 `pnpm relief`를 실행하면 전 지구 개관과 확대용 JPEG 320장을 다시 만듭니다.

지구에서 충칭 스바티 표식을 누르거나 [스바티 바로가기](https://kds5601.github.io/earth/#shibati)를 엽니다. 같은 지구 화면에서 이동과 확대, 수직·사선 전환, 구역 전체 보기를 지원합니다. 카메라 최저 높이는 5m입니다. 지역 탐색 메뉴에서는 별도로 렌더링한 WebP 축소판을 사용합니다. 실제 표면은 1,024·2,048픽셀 개관과 방향별 8,192 × 8,192 렌더 타일로 구성됩니다. 사선은 미리 렌더링한 시점이며 부지 배치와 치수는 추정입니다. 지표 좌표는 수직 보기에서 확인하는 것이 좋습니다.

### 다른 장소 기여하기

편집할 모델은 Earth Assets에서 관리합니다. `docs/globe/sites.js`에 장소 ID, WGS84 기준점, 회전각, 렌더 범위와 시점 정보를 적고 검색과 빌드에도 새 장소를 등록합니다. 해당 ID의 미리보기 폴더에는 공개를 검토한 렌더만 둡니다. 원본 사진, 개별 촬영 좌표, 원본 메시와 재질은 웹에 게시하지 않습니다. 현재 근접 화면에서는 한 번에 한 장소를 표시합니다.

기본 투영 검사는 `pnpm previews --buildings`로 갱신합니다. 실제 지구 표면용 WebP는 Blender 5.3에서 아래 명령으로 새 폴더에 렌더링한 다음 정렬을 확인하고 `docs/previews/shibati`에 반영합니다.

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/bake-shibati.py -- ../earth-assets/out/glb/v3/cn-cq-shibati-lantern-court.glb .cache/shibati-candidate full
```

## 사진 근거 보기

나무와 재질은 [절차적 렌더 코드](scripts/appearance.py)로 표현합니다. 모델 버전이 바뀌면 새 폴더에서 전체 렌더와 아래 두 명령을 같은 GLB로 실행합니다. 수직·사선 이미지와 부품별 근거 마스크 두 장, 축소판을 함께 검토합니다.

기본 화면은 추정한 부분의 표면만 부드럽게 처리하고 윤곽은 남깁니다. **사진 근거**를 누르면 두 장 이상은 청록색, 한 장은 파란색, 윤곽만 확인한 곳은 노란색, 추정은 회색으로 표시합니다. 색은 부품 단위의 근거를 나타냅니다. 촬영 시각, 원본 사진, 카메라 정보는 웹 이미지에 넣지 않습니다.

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/bake-shibati.py -- ../earth-assets/out/glb/v3/cn-cq-shibati-lantern-court.glb .cache/shibati-candidate evidence
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/bake-shibati.py -- ../earth-assets/out/glb/v3/cn-cq-shibati-lantern-court.glb .cache/shibati-candidate showcase card
```
