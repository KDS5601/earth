# Earth

**English** · [한국어](README.ko.md)

Earth is a project to build a shared 3D map of the world from photos and location data contributed by the community. The goal is to let creators select a single building or an entire neighborhood and export it for use in games, illustrations, videos, and maps.

## Project plans

Earth is in the planning stage. Both documents are currently available in Korean.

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
