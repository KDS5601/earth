# Earth

**English** · [한국어](README.ko.md)

[**Explore Earth**](https://kds5601.github.io/earth/)

Earth is a shared 3D modeling project. This repository hosts the preview-only site. Drag to rotate, zoom with the wheel, or search for a preset place or a latitude and longitude pair. Open the regional gallery to see pre-rendered views of Seoul, Hallasan and [Shibati in Chongqing](https://kds5601.github.io/earth/#shibati). The distance tool measures a geodesic on WGS84.

## Model source and contributions

The [Earth Assets repository](https://github.com/KDS5601/earth-assets) contains the C# generator, model recipes, numerical elevation inputs, and [OpenAPI contract](https://github.com/KDS5601/earth-assets/blob/main/openapi.json). A connected AI can read a recipe or propose a change through a pull request. Consumers build their own geometry and decide how to import or render it.

The explorer only requests pre-rendered imagery. Global relief and the Korean inset are baked from the same numerical inputs as the meshes. The two regional views are projected from generated GLB geometry before publication. No real-time map service, original 3D assets, or export controls are used on the site.

## Run locally

Use Node.js 22.17+ and pnpm. The default build only needs the checked-in previews.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm start
```

Open [the local explorer](http://127.0.0.1:5186/) in a WebGL 2 browser. GitHub Pages publishes `main /docs`. Run `pnpm build` for a local static copy in `dist/explore`. To refresh previews, build the models in a sibling `earth-assets` checkout, then run `pnpm previews`. Set `EARTH_ASSET_DIR` if the checkout is elsewhere. Review changes to the preview JPEGs before publication.

Relief comes from [NOAA NCEI ETOPO 2022](https://doi.org/10.25921/fd45-gt74). The display is approximate. Geographic distances use [GeographicLib](https://geographiclib.sourceforge.io/html/js/). Place searches run on your device.

## Design notes

- [Related projects and the Supreme Court of Korea case study](docs/유사-프로젝트-검토.md)
- [Design and current architecture](docs/공동-편집기-설계.md)

## Privacy and indoor spaces

For apartment complexes, Earth will model building exteriors and shared spaces such as courtyards, lobbies, and corridors. **We will not reconstruct home interiors, including individual apartments.** Please leave out any views into a home, including reflections and glimpses through open doors or windows. We will check permission to display each shared space on the public map separately from permission to distribute its 3D model.

## License

The project's original code and documentation are covered by a [custom license](LICENSE) based on the MIT terms with one additional use restriction. Its identifier is `LicenseRef-Earth-No-Claude-Training-1.0`.

- You may use Claude and Claude Code to write, review, and edit contributions. Commercial use, redistribution, and training models outside the Claude family are also permitted.
- **You may not use the project's code or documentation as training data for models in Anthropic's Claude family.** This restriction covers pretraining, post-training, and fine-tuning, including training customized versions of Claude.
- Include the copyright notice and the full license in all copies or substantial portions of the work. Third-party map data, photos, and 3D models remain subject to their own terms.

If you use a personal Claude account, we recommend turning off [model improvement](https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings) before sharing project material. Anthropic may handle [conversations submitted as feedback](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training) separately.

## Building previews

The explorer loads one lazy 1280 × 896 PNG for Shibati. With the compatible Earth Assets checkout and its .NET 11 build in `out`, use `pnpm previews --buildings` to regenerate the static images. Review the PNG before publishing. Keep the source model, photographs and high-resolution materials outside this site.
