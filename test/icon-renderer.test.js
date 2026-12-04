const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { DASHBOARD_ICONS } = require('../dist/icon-catalog.js');
const { renderTemplateSnapshot, renderTemplateSvg } = require('../dist/template-renderer.js');
const { loadDashboardTemplate } = require('../dist/template-storage.js');

function createTemplate(elements) {
  return {
    version: 1,
    width: 1920,
    height: 1080,
    background: '#18212f',
    elements,
  };
}

test('dashboard SVG renderer preserves multiline text, blank lines, alignment, and escaped characters', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'multiline-text',
    type: 'text',
    x: 320,
    y: 240,
    text: 'First line\n\nThird <line> & final',
    fontFamily: 'Arial, sans-serif',
    fontSize: 40,
    fontWeight: 'bold',
    color: '#ffffff',
    align: 'middle',
  }]));

  assert.match(svg, /text-anchor="middle"/);
  assert.match(svg, /<tspan x="320" dy="0">First line<\/tspan>/);
  assert.match(svg, /<tspan x="320" dy="48"><\/tspan>/);
  assert.match(svg, /<tspan x="320" dy="48">Third &lt;line&gt; &amp; final<\/tspan>/);
});

test('dashboard SVG renderer splits newlines introduced by variable values', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'variable-multiline-text',
    type: 'text',
    x: 100,
    y: 120,
    text: '{{status}}',
    fontFamily: 'Arial, sans-serif',
    fontSize: 24,
    fontWeight: 'normal',
    color: '#ffffff',
    align: 'start',
  }]), { status: 'Open\nClosed' });

  assert.match(svg, /<tspan x="100" dy="0">Open<\/tspan>/);
  assert.match(svg, /<tspan x="100" dy="28\.799999999999997">Closed<\/tspan>/);
});

test('bundled dashboard icon catalog has unique, usable definitions', () => {
  assert.ok(DASHBOARD_ICONS.size > 0);

  for (const [name, icon] of DASHBOARD_ICONS) {
    assert.equal(icon.name, name);
    assert.ok(icon.label);
    assert.ok(icon.category);
    assert.ok(icon.body);
    assert.match(icon.body, /<(?:path|circle|line|polyline|polygon|rect|ellipse)\b/);
  }
});

test('dashboard SVG renderer draws an icon with its configured appearance', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'test-icon',
    type: 'icon',
    x: 24,
    y: 32,
    name: 'house',
    size: 48,
    color: '#00ff00',
    strokeWidth: 3.5,
  }]));

  assert.match(svg, /transform="translate\(24 32\) scale\(2\)"/);
  assert.match(svg, /stroke="#00ff00"/);
  assert.match(svg, /stroke-width="3\.5"/);
  assert.match(svg, /<path\b/);
});

test('dashboard SVG renderer omits hidden icons', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'hidden-icon',
    type: 'icon',
    x: 24,
    y: 32,
    name: 'house',
    size: 48,
    color: '#ffffff',
    strokeWidth: 2,
    visible: false,
  }]));

  assert.doesNotMatch(svg, /translate\(24 32\)/);
});

test('dashboard snapshot renderer produces a JPEG containing dashboard icons', async () => {
  const snapshot = await renderTemplateSnapshot(createTemplate([{
    id: 'snapshot-icon',
    type: 'icon',
    x: 100,
    y: 100,
    name: 'thermometer',
    size: 72,
    color: '#ffffff',
    strokeWidth: 2,
  }]), 640, 360);

  assert.ok(Buffer.isBuffer(snapshot));
  assert.equal(snapshot.subarray(0, 3).toString('hex'), 'ffd8ff');
});

test('saved dashboard templates preserve icon settings', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-icons-'));
  const storageFile = path.join(directory, 'templates.json');
  const icon = {
    id: 'saved-icon',
    type: 'icon',
    x: 120,
    y: 140,
    name: 'thermometer',
    size: 80,
    color: '#33aaff',
    strokeWidth: 3,
    visible: true,
  };

  try {
    await fs.writeFile(storageFile, JSON.stringify({
      version: 1,
      cameras: {
        TestCamera: {
          background: '#18212f',
          elements: [icon],
        },
      },
    }));
    const template = await loadDashboardTemplate(storageFile, 'TestCamera');
    assert.deepEqual(template.elements[0], icon);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('dashboard SVG renderer formats digital clocks from the supplied system time', () => {
  const now = new Date('2026-12-01T17:04:09Z');
  const svg = renderTemplateSvg(createTemplate([
    { id: 'clock12', type: 'clock', x: 100, y: 120, format: '12h', fontFamily: 'Arial', fontSize: 72, fontWeight: 'bold', color: '#ffffff', align: 'start' },
    { id: 'clock24', type: 'clock', x: 100, y: 220, format: '24h', fontFamily: 'Arial', fontSize: 72, fontWeight: 'bold', color: '#ffffff', align: 'start' },
  ]), {}, now);
  assert.ok(svg.includes(now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })));
  assert.ok(svg.includes(now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })));
});

test('dashboard SVG renderer formats dates in all supported formats using the supplied system date', () => {
  const now = new Date('2026-12-01T17:04:09Z');
  const formats = ['long', 'short', 'numeric', 'weekday'];
  const svg = renderTemplateSvg(createTemplate(formats.map((format, index) => ({
    id: 'date-' + format, type: 'date', x: 100, y: 120 + index * 80, format,
    fontFamily: 'Arial', fontSize: 48, fontWeight: 'bold', color: '#ffffff', align: 'start',
  }))), {}, now);
  assert.ok(svg.includes(now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })));
  assert.ok(svg.includes(now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })));
  assert.ok(svg.includes(now.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })));
  assert.ok(svg.includes(now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })));
});

test('dashboard SVG renderer omits hidden dates', () => {
  const svg = renderTemplateSvg(createTemplate([{ id: 'hidden-date', type: 'date', x: 100, y: 120, format: 'long', fontFamily: 'Arial', fontSize: 48, fontWeight: 'bold', color: '#ffffff', align: 'start', visible: false }]), {}, new Date('2026-12-01T17:04:09Z'));
  assert.doesNotMatch(svg, /December 1, 2026/);
});

test('saved dashboard templates preserve date settings', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-date-'));
  const storageFile = path.join(directory, 'templates.json');
  const date = { id: 'saved-date', type: 'date', x: 320, y: 240, format: 'weekday', fontFamily: 'Arial', fontSize: 48, fontWeight: 'bold', color: '#aabbcc', align: 'middle', visible: true };
  try {
    await fs.writeFile(storageFile, JSON.stringify({ version: 1, cameras: { TestCamera: { background: '#18212f', elements: [date] } } }));
    const template = await loadDashboardTemplate(storageFile, 'TestCamera');
    assert.deepEqual(template.elements[0], date);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('dashboard SVG renderer omits hidden digital clocks', () => {
  const svg = renderTemplateSvg(createTemplate([{ id: 'hidden-clock', type: 'clock', x: 100, y: 120, format: '24h', fontFamily: 'Arial', fontSize: 72, fontWeight: 'bold', color: '#ffffff', align: 'start', visible: false }]), {}, new Date('2026-12-01T17:04:09Z'));
  assert.doesNotMatch(svg, /17:04:09/);
});

test('saved dashboard templates preserve digital clock settings', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-clock-'));
  const storageFile = path.join(directory, 'templates.json');
  const clock = { id: 'saved-clock', type: 'clock', x: 320, y: 240, format: '24h', fontFamily: 'Arial', fontSize: 72, fontWeight: 'bold', color: '#aabbcc', align: 'middle', visible: true };
  try {
    await fs.writeFile(storageFile, JSON.stringify({ version: 1, cameras: { TestCamera: { background: '#18212f', elements: [clock] } } }));
    const template = await loadDashboardTemplate(storageFile, 'TestCamera');
    assert.deepEqual(template.elements[0], clock);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('saved dashboard templates reject unknown icon names', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-icons-'));
  const storageFile = path.join(directory, 'templates.json');

  try {
    await fs.writeFile(storageFile, JSON.stringify({
      version: 1,
      cameras: {
        TestCamera: {
          background: '#18212f',
          elements: [{
            id: 'invalid-icon',
            type: 'icon',
            x: 0,
            y: 0,
            name: 'not-in-the-catalog',
            size: 64,
            color: '#ffffff',
            strokeWidth: 2,
          }],
        },
      },
    }));
    await assert.rejects(loadDashboardTemplate(storageFile, 'TestCamera'), /invalid element properties/i);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});


test('dashboard SVG renderer draws an uploaded image with its configured dimensions', () => {
  const dataUri = 'data:image/png;base64,iVBORw0KGgo=';
  const svg = renderTemplateSvg(createTemplate([{ id: 'test-image', type: 'image', x: 24, y: 32,
    width: 320, height: 180, assetId: '00000000-0000-4000-8000-000000000000.png', dataUri }]));
  assert.match(svg, /<image x="24" y="32" width="320" height="180"/);
  assert.match(svg, /href="data:image\/png;base64,iVBORw0KGgo="/);
});

test('saved dashboard templates load image assets from the persistent images directory', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-images-'));
  const storageFile = path.join(directory, 'templates.json');
  const imageDirectory = path.join(directory, 'images');
  const assetId = '00000000-0000-4000-8000-000000000000.png';
  const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  try {
    await fs.mkdir(imageDirectory);
    await fs.writeFile(path.join(imageDirectory, assetId), imageBytes);
    await fs.writeFile(storageFile, JSON.stringify({ version: 1, cameras: { TestCamera: { background: '#18212f', elements: [
      { id: 'saved-image', type: 'image', x: 10, y: 20, width: 300, height: 200, assetId, visible: true },
    ] } } }));
    const template = await loadDashboardTemplate(storageFile, 'TestCamera');
    assert.equal(template.elements[0].type, 'image');
    assert.equal(template.elements[0].assetId, assetId);
    assert.equal(template.elements[0].dataUri, `data:image/png;base64,${imageBytes.toString('base64')}`);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('dashboard SVG renderer draws a circle with configured fill and outline', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'test-circle',
    type: 'circle',
    x: 240,
    y: 180,
    radius: 64,
    fill: '#123456',
    stroke: '#abcdef',
    strokeWidth: 4,
  }]));

  assert.match(svg, /<circle cx="240" cy="180" r="64"/);
  assert.match(svg, /fill="#123456"/);
  assert.match(svg, /stroke="#abcdef"/);
  assert.match(svg, /stroke-width="4"/);
});

test('dashboard SVG renderer omits hidden circles', () => {
  const svg = renderTemplateSvg(createTemplate([{
    id: 'hidden-circle',
    type: 'circle',
    x: 100,
    y: 100,
    radius: 40,
    fill: '#123456',
    stroke: '#abcdef',
    strokeWidth: 2,
    visible: false,
  }]));

  assert.doesNotMatch(svg, /<circle cx="100" cy="100"/);
});

test('saved dashboard templates preserve circle settings', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dashboard-camera-circles-'));
  const storageFile = path.join(directory, 'templates.json');
  const circle = {
    id: 'saved-circle',
    type: 'circle',
    x: 320,
    y: 240,
    radius: 72,
    fill: '#112233',
    stroke: '#aabbcc',
    strokeWidth: 5,
    visible: true,
  };

  try {
    await fs.writeFile(storageFile, JSON.stringify({
      version: 1,
      cameras: {
        TestCamera: {
          background: '#18212f',
          elements: [circle],
        },
      },
    }));
    const template = await loadDashboardTemplate(storageFile, 'TestCamera');
    assert.deepEqual(template.elements[0], circle);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
