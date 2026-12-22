# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

### Fixed

- An error of Gladys right after the connection (restart, too many requests) no
  longer stops the integration.

## [1.1.0] - 2026-12-18

### Added

- First version of the Swann integration, created from the Gladys JavaScript template.
- One Gladys camera per channel of a Swann recorder (NVR/DVR) or IP camera, on the local network: images grabbed from the RTSP stream (ffmpeg, added to the Docker image) or from an optional HTTP snapshot URL (Digest/Basic authentication), refreshed at a configurable interval, on motion and on demand.
- Motion sensor on every camera, fed by the ONVIF motion events (PullPoint subscription, no inbound port needed).
- Stable camera ids built on the recorder serial number (ONVIF), remembered in `/data`.
- Scene triggers "Motion detected" and "Camera online / offline", scene actions "Take a snapshot" and "Refresh all cameras", dashboard widget "Swann cameras".
- "Test the connection" button in the Configuration screen.
- Manifest, messages and documentation in English, French, German and Spanish; cover image drawn for Swann.

### Changed

- `@gladysassistant/integration-sdk` checked at its latest version (`^0.16.1`, the latest published release): no upgrade needed.

### Removed

- The template demo devices, the Open-Meteo weather example, and their manifest entries, tests and documentation.

[Unreleased]: https://github.com/prohand/gladys-swann/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-swann/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-swann/releases/tag/v1.1.0
