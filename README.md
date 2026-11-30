# Homebridge Dashboard Camera

A Homebridge plugin for creating virtual HomeKit cameras that display configurable dashboard layouts.

The planned plugin will support multiple independent cameras, a visual template editor, dynamic text variables, an authenticated HTTP API, and polling data from external services.

## Project status

**Early development.** This repository currently contains the TypeScript and Homebridge dynamic-platform foundation. It does not yet create camera accessories or provide snapshots or live video.

## Requirements

- Node.js 22.12 or later (supported Node.js release lines: 22, 24, and 26)
- Homebridge 1.8 or later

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

## Homebridge platform identifier

The platform identifier planned for Homebridge configuration is `DashboardCamera`.

Camera configuration and the Homebridge Config UI schema will be added as the platform implementation develops.

## License

Apache-2.0
