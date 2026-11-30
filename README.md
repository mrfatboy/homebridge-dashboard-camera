# Homebridge Dashboard Camera

A Homebridge plugin for creating virtual HomeKit cameras that display configurable dashboard layouts.

The planned plugin will support a visual template editor, dynamic text variables, an authenticated HTTP API, and polling data from external services.

## Project status

**Early development.** The plugin currently supports multiple independent virtual HomeKit camera accessories. Each camera has its own stable ID, HomeKit accessory, snapshot handler, and live-streaming delegate. Snapshots use the dashboard template renderer; live video is currently an FFmpeg-generated test pattern.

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

Add one `DashboardCamera` platform using Homebridge Config UI X. Configure each camera in the `cameras` array. Each camera has one field, `cameraId`, which is also displayed as the HomeKit camera name:

```json
{
  "platform": "DashboardCamera",
  "cameras": [
    {
      "cameraId": "Garage"
    },
    {
      "cameraId": "Front Door"
    }
  ]
}
```

Each Camera ID must be unique and contain 1–64 letters, numbers, spaces, dots, underscores, or hyphens. Leading and trailing whitespace is trimmed. Keep IDs stable: changing an ID creates a new HomeKit accessory. Use the desired HomeKit camera name as the ID.

Existing single-camera configurations using the top-level `cameraId` remain supported. Existing `cameraName` values are no longer used; the Camera ID is the HomeKit display name. Existing multi-camera entries may retain their old `cameraName` property, but it is ignored.

Removing a camera from the configuration unregisters its cached Homebridge accessory. Duplicate or invalid IDs are skipped and reported in the Homebridge log.

## Current limitations

- Cameras currently share the default dashboard template; per-camera template editing and persistence are planned for a later phase.
- Live video is an FFmpeg-generated test pattern, not yet the dashboard image.
- No audio, motion detection, or HomeKit Secure Video support.
- Live stream reconfiguration is acknowledged but does not yet change the active encoder settings.

## License

Apache-2.0
