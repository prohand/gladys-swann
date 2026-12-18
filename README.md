# Swann

Swann recorders (NVR/DVR) and cameras in Gladys, on the local network: an image of every camera (RTSP or HTTP snapshot), ONVIF motion detection, scene triggers and actions, and a dashboard widget.

_Intégration Swann pour Gladys Assistant : enregistreurs et caméras Swann en local, images, mouvements et alertes._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-swann/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Swann** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## How it works

- `src/swann/snapshot.js`: one frame of the RTSP stream through ffmpeg (or an HTTP snapshot URL), at most 150 KB.
- `src/swann/onvif.js`: ONVIF identity, video inputs and motion events (PullPoint), WS-UsernameToken auth.
- `src/swann/recorder.js`: state of every channel (reachable, motion, last image) and the motion event loop.
- `src/integration.js`: the SDK handlers (devices, poll, image, action, scene actions, widget).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-swann · Open in a codespace: https://codespaces.new/prohand/gladys-swann

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-swann:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
