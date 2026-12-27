# Earth

**English** · [한국어](README.ko.md)

Earth is a project to build a shared 3D map of the world from photos and location data contributed by the community. The goal is to let creators select a single building or an entire neighborhood and export it for use in games, illustrations, videos, and maps.

[**Explore the 1:1 globe**](https://kds5601.github.io/earth/)

## First map

The viewer uses a full-size WGS84 ellipsoid. One Earth-fixed coordinate unit is one metre. Surface distances follow the shortest geodesic on that ellipsoid. Mountains and seafloor relief are visible in the imagery only. Terrain elevation, 3D buildings and community editing are planned.

- Drag to rotate and use the wheel or pinch to zoom. Press **H** for the whole Earth or **N** for north up.
- Press **/** to search the built-in list of places or enter decimal latitude and longitude, e.g. `37.49227, 127.00524` for the Supreme Court of Korea. Click a point to copy its coordinates.
- Press **M** and choose two points on the globe or in search. Press **Esc** to finish. The scale bar represents the center of the view.

### Run locally

Use Node.js 22.17+ and pnpm. No API key is required. Run these commands in the repository root.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm start
```

Open [the local map](http://127.0.0.1:5186/) in a WebGL 2 browser. `pnpm build` creates a standalone static site in `dist/`. After the first build, `node scripts/serve.mjs --no-build` serves the local files without downloading anything. The street layer requires a network connection.

### Map data and hosting

- [CesiumJS](https://github.com/CesiumGS/cesium) draws the globe. [GeographicLib](https://geographiclib.sourceforge.io/html/js/) calculates distances.
- Global image from [NASA Earth Observatory, Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/) (August 2004, with topography and bathymetry). [Natural Earth](https://www.naturalearthdata.com/) supplies the fallback.
- Street map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The browser requests tiles for the visible area. Follow the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) and choose a suitable provider before scaling up. Place search runs locally.
- GitHub Pages serves `main /docs` directly, loading pinned libraries from a CDN and imagery from NASA. No photos, location permissions or account are required.

## Project plans

Both documents are currently available in Korean.

- [Review of related projects and a case study of the Supreme Court of Korea building](docs/유사-프로젝트-검토.md)
- [Design proposal for a collaborative 3D map editor](docs/공동-편집기-설계.md)

## Privacy and indoor spaces

For apartment complexes, Earth will model building exteriors and shared spaces such as courtyards, lobbies, and corridors. **We will not reconstruct home interiors, including individual apartments.** Please leave out any views into a home, including reflections and glimpses through open doors or windows. We will check permission to display each shared space on the public map separately from permission to distribute its 3D model.

## License

The project's original code and documentation are covered by a [custom license](LICENSE) based on the MIT terms with one additional use restriction. Its identifier is `LicenseRef-Earth-No-Claude-Training-1.0`.

- You may use Claude and Claude Code to write, review, and edit contributions. Commercial use, redistribution, and training models outside the Claude family are also permitted.
- **You may not use the project's code or documentation as training data for models in Anthropic's Claude family.** This restriction covers pretraining, post-training, and fine-tuning, including training customized versions of Claude.
- Include the copyright notice and the full license in all copies or substantial portions of the work. Third-party map data, photos, and 3D models remain subject to their own terms.

If you use a personal Claude account, we recommend turning off [model improvement](https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings) before sharing project material. Anthropic may handle [conversations submitted as feedback](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) separately.
