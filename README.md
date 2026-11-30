# Homebridge Dashboard Camera

A Homebridge plugin for creating virtual HomeKit cameras that display configurable dashboard layouts.

The planned plugin will support multiple independent cameras, a visual template editor, dynamic text variables, an authenticated HTTP API, and polling data from external services.

## Project status

**Early development.** This milestone adds a single virtual HomeKit camera with a generated JPEG snapshot and an H.264 live test-pattern stream. The dashboard template renderer and editor are not implemented yet.

## Requirements

- Node.js 22.12 or later (supported Node.js release lines: 22, 24, and 26)
- Homebridge 1.8 or later

## FFmpeg installation

The plugin depends on `ffmpeg-for-homebridge`. During plugin installation, that package downloads and provisions a compatible FFmpeg binary in the Homebridge installation on supported platforms. The plugin uses that binary automatically. If the bundled binary is unavailable, it attempts to use `ffmpeg` from the system `PATH` and logs a warning.

The FFmpeg binary is provisioned during installation; it is not embedded inside this plugin's npm package. See the [ffmpeg-for-homebridge platform support and installation notes](https://github.com/homebridge/ffmpeg-for-homebridge).

## Development

Clone the repository and check out the development branch:

```bash
git clone https://github.com/mrfatboy/homebridge-dashboard-camera.git
cd homebridge-dashboard-camera
git switch NewFeature
npm install
npm run build
```

The TypeScript source is in `src/`. Build output is written to `dist/`.

## Homebridge platform configuration

Add the `DashboardCamera` platform using Homebridge Config UI X. Configure a stable Camera ID and a Camera Name. Changing the Camera ID creates a new HomeKit accessory.

## Current proof-of-concept limitations

- One camera is created per configured platform instance.
- The snapshot is a generated placeholder graphic.
- Live video is an FFmpeg-generated test pattern, not yet the dashboard image.
- No audio, motion detection, or HomeKit Secure Video support.
- Live stream reconfiguration is acknowledged but does not yet change the active encoder settings.

## License

Apache-2.0
