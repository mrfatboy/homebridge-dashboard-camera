const test = require('node:test');
const assert = require('node:assert/strict');

const { DASHBOARD_ICONS } = require('../dist/icon-catalog.js');
const { renderTemplateSnapshot, renderTemplateSvg } = require('../dist/template-renderer.js');

function createTemplate(elements) {
  return {
    version: 1,
    width: 1920,
    height: 1080,
    background: '#18212f',
    elements,
  };
}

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
