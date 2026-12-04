# Homebridge Dashboard Camera

Create custom dashboard cameras in Homebridge and view them in Apple Home.

Homebridge Dashboard Camera creates virtual HomeKit cameras that display dashboards instead of traditional camera footage. Design your own dashboard using text, icons, images, rectangles, circles, and lines, then display live information using variables.

## Automatic Updates vs. User-Provided Data

The dashboard automatically refreshes only its built-in **weather, date, and clock** elements. These use the Homebridge host's local date and time and the weather service; no API updates are needed for them.

All other changing information displayed through dashboard variables must be supplied and updated by you using the plugin's HTTP API. You decide how often and how to send those updates. Common options include scheduled scripts running through **cron**, **HomeKit automations**, or other scripts, services, and automation platforms that can make HTTP requests.

The plugin provides the API; you choose the automation method that best fits your setup. Static dashboard elements and layout are created and customized in the dashboard editor.

## Features

- **Multiple dashboard cameras** – Create and manage independent dashboard cameras.
- **Visual dashboard editor** – Add text, icons, images, rectangles, circles, lines, digital clocks, dates, and weather cards to create your dashboard.
- **Custom image elements** – Upload JPG or PNG images up to 5 MB directly to the canvas, then position and resize them like other dashboard elements.
- **Curated icon gallery** – Search and browse bundled Lucide outline icons with visual previews.
- **Customizable elements** – Change colors, fonts, sizes, alignment, and other properties.
- **Duplicate elements** – Copy a selected dashboard element to quickly reuse its design and properties.
- **Precision keyboard positioning** – Move a selected element one pixel at a time with the keyboard arrow keys, in addition to dragging it with the mouse.
- **Local date and time** – Display the Homebridge host's current date and time, with selectable formats and automatic updates.
- **Local weather** – Display current conditions, temperature, and today's high and low using the dashboard computer's detected location.
- **Automatic saving** – Dashboard changes are saved automatically.

### Images

Use **Add Image** in the dashboard editor toolbar to add a JPG or PNG image to the selected camera's canvas. Select an image from your computer; files must be 5 MB or smaller. The editor validates the image before uploading it to Homebridge storage and adding it to the dashboard. New images are placed on the canvas, where you can drag them to position them and use the resize handle to adjust their dimensions. Image elements are saved with the dashboard layout, while the image files are stored separately in Homebridge storage.
- **Variables** – Display changing information such as garage door status, temperature, or other values.
- **Live updates** – Changes to dashboard templates and variables appear in active HomeKit streams without reconnecting.
- **HTTP API** – Read and update dashboard variables from other applications and automation systems.
- **HomeKit support** – Each configured camera appears as an independent camera accessory.

## Dashboard Editor

Open the Homebridge Dashboard Camera settings in Homebridge Config UI X to access the visual editor.

You can:

1. Select a camera.
2. Add text, icons, images, rectangles, circles, and lines.
3. Choose icons from the searchable visual gallery.
4. Add a digital clock, date, or local weather card.
5. Customize element colors, sizes, and other properties.
6. Duplicate a selected element or arrange elements using the layers panel.
7. Move selected elements with the mouse or use the keyboard arrow keys for one-pixel adjustments.
8. Add variables to display dynamic information.

Dashboard changes are saved automatically.

### Digital clock

Use the **ADD CLOCK** dropdown to add a digital clock in **12 Hour** or **24 Hour** format. The clock uses the Homebridge host's system time and timezone, and active HomeKit streams update it every second. Move, resize, hide, reorder, and customize its appearance using the canvas and Element Properties.

### Date

Use the **ADD DATE** dropdown to add a date in one of four formats: full month name, abbreviated month, numeric month/day/year, or weekday with the full date. The date uses the Homebridge host's local system date and updates in active HomeKit streams when the local calendar day changes. Move, resize, hide, reorder, and customize its appearance using the canvas and Element Properties.

### Weather

Use **ADD WEATHER** to add a current-weather card. The browser requests permission to determine the computer's location; coordinates are stored locally in Homebridge storage and used with the Open-Meteo forecast service. The card displays current temperature, current conditions, and today's high and low in Fahrenheit or Celsius. Use **Update Location** in Element Properties if the computer moves.

Weather responses are shared across cameras and cached for 15 minutes, so active streams and snapshots do not make a separate request for every frame. If the browser cannot provide a location, the card displays a location warning. If the weather service is unavailable, the last successful forecast is retained when possible.

Browser geolocation requires a secure context (HTTPS or localhost) and user permission. If Homebridge Config UI is opened over an insecure LAN HTTP connection, the browser may block location detection.

### Icons

The editor includes a curated collection of Lucide outline SVG icons. Open **Add Icon** to browse the visual gallery, search by icon name or related keyword, and filter by category. Icons are bundled locally, can be moved and resized on the canvas, and support custom colors and stroke thickness. Dynamic variable-based icon colors are not included in the initial release.

The bundled Lucide icons are covered by the ISC License, with MIT attribution for icons derived from Feather. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the complete notices.

## Example Dashboard

The following example shows how you can arrange text, rectangles, circles, and lines to create a useful home dashboard. The sample values are illustrative; replace them with your own variables.

![Example Homebridge dashboard](assets/dashboard-example.jpg)

This example is composed of the editor's supported text, rectangle, circle, and line elements. It does not use image elements.

<img src="assets/dashboard-iphone.jpg" alt="Example Homebridge dashboard in Home app" width="25%">


## Variables

Variables let you display information that changes over time.

For example, create a variable named `garage_status` with the value `OPEN`.

Add this text to your dashboard:

```text
Garage: {{garage_status}}
```

The dashboard displays:

```text
Garage: OPEN
```

You can also apply filters to a variable. Put a pipe (`|`) between the variable name and each filter:

- `{{garage_status | uppercase}}` — converts the value to uppercase (for example, `open` becomes `OPEN`).
- `{{garage_status | lowercase}}` — converts the value to lowercase.
- `{{garage_status | trim}}` — removes surrounding whitespace.
- `{{garage_status | default("Unknown")}}` — displays `Unknown` when the value is empty or missing.
- `{{outside_temperature | fixed(1)}}` — formats a numeric value to one decimal place.

You can combine filters. They are applied from left to right:

```text
{{garage_status | trim | uppercase}}
{{garage_status | trim | default("Unknown")}}
```

Each camera has its own independent set of variables.

## HTTP API

The optional HTTP API allows external applications and automation systems to read and update dashboard variables.

The API is disabled by default.

### Enable the API

In the plugin configuration:

1. Enable **HTTP API**.
2. Set the bind address (default: `127.0.0.1`).
3. Set the port (default: `8585`).
4. Generate an API bearer token.
5. Save the configuration.

All API requests require the bearer token.

### API endpoints

Replace `<your cameraId>` with the Camera ID configured in the plugin (for example, `DashCam1`). Replace `<your variable name>` with the name of the variable you want to access (for example, `garage_status`). Do not include the angle brackets in your actual request.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/cameras` | List configured cameras |
| GET | `/api/cameras/<your cameraId>` | Get camera information |
| GET | `/api/cameras/<your cameraId>/variables` | Get all variables |
| GET | `/api/cameras/<your cameraId>/variables/<your variable name>` | Get one variable |
| POST | `/api/cameras/<your cameraId>/variables` | Update multiple variables |
| POST | `/api/cameras/<your cameraId>/variables/<your variable name>` | Update one variable |

### Example: Set API token

For the following examples, replace `YOUR_TOKEN` with your generated token.

```bash
TOKEN="YOUR_TOKEN"
API="http://127.0.0.1:8585"
```

### Example 1: List cameras

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "$API/api/cameras"
```

Example response:

```json
{
  "cameras": [
    { "cameraId": "DashCam1" },
    { "cameraId": "DashCam2" }
  ]
}
```

### Example 2: Get all variables

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "$API/api/cameras/DashCam1/variables"
```

Example response:

```json
{
  "cameraId": "DashCam1",
  "variables": {
    "garage_status": "OPEN",
    "outside_temperature": 72.5
  }
}
```

### Example 3: Get one variable

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "$API/api/cameras/DashCam1/variables/garage_status"
```

Example response:

```json
{
  "cameraId": "DashCam1",
  "name": "garage_status",
  "value": "OPEN"
}
```

### Example 4: Update one variable

```bash
curl -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"value":"CLOSED"}' \
  "$API/api/cameras/DashCam1/variables/garage_status"
```

The dashboard will update to display the new value.

### Example 5: Update multiple variables

```bash
curl -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "garage_status": "CLOSED",
    "outside_temperature": 68.5,
    "motion_detected": true
  }' \
  "$API/api/cameras/DashCam1/variables"
```

This updates all three variables in one request.

## API Security

- API access is disabled by default.
- Every request requires a valid bearer token.
- The default bind address is `127.0.0.1`, which limits access to the local machine.
- Wildcard bind addresses are not permitted.
- Requests and variable values are validated.
- API request bodies are limited to 16 KB.

**Security recommendation:** Keep the API bound to `127.0.0.1` unless remote access is specifically required. If remote access is needed, use an appropriately secured network or reverse proxy. Never share your API token.

## Configuration Example

A basic Homebridge configuration looks like this:

```json
{
  "name": "Dashboard Camera",
  "cameras": [
    {
      "cameraId": "DashCam1"
    },
    {
      "cameraId": "DashCam2"
    }
  ],
  "platform": "DashboardCamera"
}
```

Each Camera ID must be unique. The Camera ID is also used as the HomeKit camera name.

## Requirements

- Homebridge 1.8.0 or later
- Node.js 22.12.0 or later (supported Node.js 22, 24, and 26 versions)

## License

Apache-2.0
