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

## Authenticated HTTP API

The optional HTTP API is disabled by default. Enable it in the Dashboard Camera editor, generate a bearer token, choose a bind address, and save the settings. Restart Homebridge to apply changes.

The default bind address is `127.0.0.1`, which permits local access only. To allow trusted LAN clients, select the Homebridge server's LAN IP address. The API accepts IP addresses only; it does not resolve hostnames. The default port is `8585`.

Every request requires an authorization header:

```http
Authorization: Bearer YOUR_TOKEN
```

Endpoints:

- `GET /api/cameras` — list configured cameras.
- `GET /api/cameras/:cameraId` — get camera information.
- `GET /api/cameras/:cameraId/variables` — read all variables.
- `GET /api/cameras/:cameraId/variables/:name` — read one variable.
- `POST /api/cameras/:cameraId/variables` — update multiple variables using a JSON object.
- `POST /api/cameras/:cameraId/variables/:name` — update one variable using a JSON object containing a `value` property.

Variable values must be strings, finite numbers, or booleans. Requests are limited to 16 KB. API updates are validated before they are persisted. The API uses HTTP, so bearer tokens are not encrypted in transit; use it only on a trusted network or through a secure VPN/tunnel.

## Current limitations

- Cameras currently share the default dashboard template; per-camera template editing and persistence are planned for a later phase.
- Live video is an FFmpeg-generated test pattern, not yet the dashboard image.
- No audio, motion detection, or HomeKit Secure Video support.
- Live stream reconfiguration is acknowledged but does not yet change the active encoder settings.

## License

Apache-2.0
