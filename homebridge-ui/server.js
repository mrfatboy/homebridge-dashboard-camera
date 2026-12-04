const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

(async () => {
  const { HomebridgePluginUiServer } = await import('@homebridge/plugin-ui-utils');

  const CAMERA_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/;
  const VARIABLE_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/;
  const MAX_VARIABLES = 500;
  const MAX_VARIABLE_STRING_LENGTH = 4096;
  const ELEMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
  const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
  const MAX_ELEMENTS = 500;
  const MAX_TEXT_LENGTH = 1000;
  const MAX_STORAGE_BYTES = 2 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const IMAGE_ASSET_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png)$/i;
  const ICON_NAMES = new Set(require('./public/icons.json').map(icon => icon.name));

  function invalid(message) {
    throw new Error(message);
  }

  function boundedNumber(value, min, max, label) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      invalid(`Invalid template value: ${label}.`);
    }
    return value;
  }

  function validColor(value, label) {
    if (typeof value !== 'string' || !COLOR_PATTERN.test(value)) {
      invalid(`Invalid template color: ${label}.`);
    }
    return value;
  }

  function validateTemplate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || !Array.isArray(input.elements) || input.elements.length > MAX_ELEMENTS) {
      invalid('The template format is invalid or contains too many elements.');
    }

    const template = {
      background: validColor(input.background, 'background'),
      elements: [],
    };
    const ids = new Set();

    for (const item of input.elements) {
      if (!item || typeof item !== 'object' || Array.isArray(item)
        || typeof item.id !== 'string' || !ELEMENT_ID_PATTERN.test(item.id)
        || ids.has(item.id)
        || (item.visible !== undefined && typeof item.visible !== 'boolean')) {
        invalid('The template contains an invalid or duplicate element ID or visibility value.');
      }
      ids.add(item.id);
      const visible = item.visible !== false;

      if (item.type === 'text') {
        if (typeof item.text !== 'string' || item.text.length > MAX_TEXT_LENGTH
          || typeof item.fontFamily !== 'string' || item.fontFamily.length < 1 || item.fontFamily.length > 100
          || !['normal', 'bold'].includes(item.fontWeight)
          || !['start', 'middle', 'end'].includes(item.align)) {
          invalid('The template contains invalid text element properties.');
        }
        template.elements.push({
          id: item.id,
          type: 'text',
          x: boundedNumber(item.x, 0, 1920, 'text.x'),
          y: boundedNumber(item.y, 0, 1080, 'text.y'),
          text: item.text,
          fontFamily: item.fontFamily,
          fontSize: boundedNumber(item.fontSize, 12, 240, 'text.fontSize'),
          fontWeight: item.fontWeight,
          color: validColor(item.color, 'text.color'),
          align: item.align,
          visible,
        });
      } else if (item.type === 'image') {
        if (typeof item.assetId !== 'string' || !IMAGE_ASSET_PATTERN.test(item.assetId)) {
          invalid('The template contains an invalid image reference.');
        }
        template.elements.push({ id: item.id, type: 'image',
          x: boundedNumber(item.x, 0, 1920, 'image.x'),
          y: boundedNumber(item.y, 0, 1080, 'image.y'),
          width: boundedNumber(item.width, 1, 1920, 'image.width'),
          height: boundedNumber(item.height, 1, 1080, 'image.height'),
          assetId: item.assetId, visible });
      } else if (item.type === 'icon') {
        if (typeof item.name !== 'string' || !ICON_NAMES.has(item.name)) {
          invalid('The template contains an unsupported icon.');
        }
        template.elements.push({
          id: item.id,
          type: 'icon',
          x: boundedNumber(item.x, 0, 1920, 'icon.x'),
          y: boundedNumber(item.y, 0, 1080, 'icon.y'),
          name: item.name,
          size: boundedNumber(item.size, 1, 240, 'icon.size'),
          color: validColor(item.color, 'icon.color'),
          strokeWidth: boundedNumber(item.strokeWidth, 0.5, 8, 'icon.strokeWidth'),
          visible,
        });
      } else if (item.type === 'rectangle') {
        template.elements.push({
          id: item.id,
          type: 'rectangle',
          x: boundedNumber(item.x, 0, 1920, 'rectangle.x'),
          y: boundedNumber(item.y, 0, 1080, 'rectangle.y'),
          width: boundedNumber(item.width, 1, 1920, 'rectangle.width'),
          height: boundedNumber(item.height, 1, 1080, 'rectangle.height'),
          fill: validColor(item.fill, 'rectangle.fill'),
          stroke: validColor(item.stroke, 'rectangle.stroke'),
          strokeWidth: boundedNumber(item.strokeWidth, 0, 30, 'rectangle.strokeWidth'),
          radius: boundedNumber(item.radius, 0, 100, 'rectangle.radius'),
          visible,
        });
      } else if (item.type === 'clock') {
        if (!['12h', '24h'].includes(item.format)
          || typeof item.fontFamily !== 'string' || item.fontFamily.length < 1 || item.fontFamily.length > 100
          || !['normal', 'bold'].includes(item.fontWeight)
          || !['start', 'middle', 'end'].includes(item.align)) invalid('The template contains invalid clock element properties.');
        template.elements.push({ id: item.id, type: 'clock',
          x: boundedNumber(item.x, 0, 1920, 'clock.x'), y: boundedNumber(item.y, 0, 1080, 'clock.y'),
          format: item.format, fontFamily: item.fontFamily,
          fontSize: boundedNumber(item.fontSize, 12, 240, 'clock.fontSize'), fontWeight: item.fontWeight,
          color: validColor(item.color, 'clock.color'), align: item.align, visible });
      } else if (item.type === 'weather') {
        if (!['fahrenheit', 'celsius'].includes(item.unit)
          || typeof item.fontFamily !== 'string' || item.fontFamily.length < 1 || item.fontFamily.length > 100) {
          invalid('The template contains invalid weather element properties.');
        }
        template.elements.push({ id: item.id, type: 'weather',
          x: boundedNumber(item.x, 0, 1920, 'weather.x'), y: boundedNumber(item.y, 0, 1080, 'weather.y'),
          width: boundedNumber(item.width, 300, 1920, 'weather.width'),
          height: boundedNumber(item.height, 180, 1080, 'weather.height'),
          unit: item.unit, color: validColor(item.color, 'weather.color'),
          background: validColor(item.background, 'weather.background'), fontFamily: item.fontFamily, visible });
      } else if (item.type === 'date') {
        if (!['long', 'short', 'numeric', 'weekday'].includes(item.format)
          || typeof item.fontFamily !== 'string' || item.fontFamily.length < 1 || item.fontFamily.length > 100
          || !['normal', 'bold'].includes(item.fontWeight)
          || !['start', 'middle', 'end'].includes(item.align)) invalid('The template contains invalid date element properties.');
        template.elements.push({ id: item.id, type: 'date',
          x: boundedNumber(item.x, 0, 1920, 'date.x'), y: boundedNumber(item.y, 0, 1080, 'date.y'),
          format: item.format, fontFamily: item.fontFamily,
          fontSize: boundedNumber(item.fontSize, 12, 240, 'date.fontSize'), fontWeight: item.fontWeight,
          color: validColor(item.color, 'date.color'), align: item.align, visible });
      } else if (item.type === 'circle') {
        template.elements.push({
          id: item.id,
          type: 'circle',
          x: boundedNumber(item.x, 0, 1920, 'circle.x'),
          y: boundedNumber(item.y, 0, 1080, 'circle.y'),
          radius: boundedNumber(item.radius, 1, 960, 'circle.radius'),
          fill: validColor(item.fill, 'circle.fill'),
          stroke: validColor(item.stroke, 'circle.stroke'),
          strokeWidth: boundedNumber(item.strokeWidth, 0, 30, 'circle.strokeWidth'),
          visible,
        });
      } else if (item.type === 'line') {
        template.elements.push({
          id: item.id,
          type: 'line',
          x1: boundedNumber(item.x1, 0, 1920, 'line.x1'),
          y1: boundedNumber(item.y1, 0, 1080, 'line.y1'),
          x2: boundedNumber(item.x2, 0, 1920, 'line.x2'),
          y2: boundedNumber(item.y2, 0, 1080, 'line.y2'),
          color: validColor(item.color, 'line.color'),
          strokeWidth: boundedNumber(item.strokeWidth, 1, 30, 'line.strokeWidth'),
          visible,
        });
      } else {
        invalid('The template contains an unsupported element type.');
      }
    }

    return template;
  }

  class DashboardCameraUiServer extends HomebridgePluginUiServer {
    constructor() {
      super();
      if (!this.homebridgeStoragePath) {
        throw new Error('Homebridge storage path is unavailable.');
      }

      this.storageFile = path.join(
        this.homebridgeStoragePath,
        'homebridge-dashboard-camera',
        'templates.json',
      );
      this.imageDirectory = path.join(this.homebridgeStoragePath, 'homebridge-dashboard-camera', 'images');
      this.weatherLocationFile = path.join(
        this.homebridgeStoragePath,
        'homebridge-dashboard-camera',
        'weather-location.json',
      );
      this.variableStorageFile = path.join(
        this.homebridgeStoragePath,
        'homebridge-dashboard-camera',
        'variables.json',
      );
      this.onRequest('/load-template', this.handleLoadTemplate.bind(this));
      this.onRequest('/upload-image', this.handleUploadImage.bind(this));
      this.onRequest('/load-image', this.handleLoadImage.bind(this));
      this.onRequest('/save-weather-location', this.handleSaveWeatherLocation.bind(this));
      this.onRequest('/load-weather-location', this.handleLoadWeatherLocation.bind(this));
      this.onRequest('/save-template', this.handleSaveTemplate.bind(this));
      this.onRequest('/load-variables', this.handleLoadVariables.bind(this));
      this.onRequest('/save-variables', this.handleSaveVariables.bind(this));
      this.ready();
    }

    async handleLoadWeatherLocation() {
      try {
        const location = JSON.parse(await fs.readFile(this.weatherLocationFile, 'utf8'));
        if (typeof location.latitude !== 'number' || !Number.isFinite(location.latitude)
          || location.latitude < -90 || location.latitude > 90
          || typeof location.longitude !== 'number' || !Number.isFinite(location.longitude)
          || location.longitude < -180 || location.longitude > 180) return { saved: false };
        return { saved: true };
      } catch (error) {
        if (error.code === 'ENOENT') return { saved: false };
        throw new Error('Could not read the saved weather location.');
      }
    }

    async handleSaveWeatherLocation(payload) {
      const latitude = payload?.latitude;
      const longitude = payload?.longitude;
      if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
        || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        invalid('The browser did not provide valid location coordinates.');
      }
      const directory = path.dirname(this.weatherLocationFile);
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const temporaryFile = `${this.weatherLocationFile}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporaryFile, JSON.stringify({ latitude, longitude }) + '\n', {
          encoding: 'utf8', mode: 0o600, flag: 'wx',
        });
        await fs.rename(temporaryFile, this.weatherLocationFile);
      } catch {
        await fs.rm(temporaryFile, { force: true }).catch(() => {});
        throw new Error('Could not save the weather location. Check Homebridge storage permissions.');
      }
      return { saved: true };
    }

    async readStore() {
      let content;
      try {
        content = await fs.readFile(this.storageFile, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') {
          return { version: 1, cameras: {} };
        }
        throw new Error('Could not read saved dashboard templates.');
      }

      if (Buffer.byteLength(content, 'utf8') > MAX_STORAGE_BYTES) {
        throw new Error('Saved dashboard template data exceeds the size limit.');
      }

      let store;
      try {
        store = JSON.parse(content);
      } catch {
        throw new Error('Saved dashboard template data is not valid JSON; it was not overwritten.');
      }

      if (!store || typeof store !== 'object' || Array.isArray(store)
        || store.version !== 1 || !store.cameras
        || typeof store.cameras !== 'object' || Array.isArray(store.cameras)) {
        throw new Error('Saved dashboard template data has an unsupported format; it was not overwritten.');
      }

      return store;
    }

    async readVariableStore() {
      let content;
      try {
        content = await fs.readFile(this.variableStorageFile, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') {
          return { version: 1, cameras: {} };
        }
        throw new Error('Could not read saved dashboard variables.');
      }

      if (Buffer.byteLength(content, 'utf8') > MAX_STORAGE_BYTES) {
        throw new Error('Saved dashboard variable data exceeds the size limit.');
      }

      let store;
      try {
        store = JSON.parse(content);
      } catch {
        throw new Error('Saved dashboard variable data is not valid JSON; it was not overwritten.');
      }

      if (!store || typeof store !== 'object' || Array.isArray(store)
        || store.version !== 1 || !store.cameras
        || typeof store.cameras !== 'object' || Array.isArray(store.cameras)) {
        throw new Error('Saved dashboard variable data has an unsupported format; it was not overwritten.');
      }

      return store;
    }

    validateVariableMap(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        invalid('Variable values must be supplied as an object.');
      }

      const entries = Object.entries(input);
      if (entries.length > MAX_VARIABLES) {
        invalid(`A camera cannot contain more than ${MAX_VARIABLES} variables.`);
      }

      const variables = {};
      for (const [name, value] of entries) {
        if (!VARIABLE_NAME_PATTERN.test(name)
          || ['__proto__', 'constructor', 'prototype'].includes(name)) {
          invalid(`Invalid variable name: "${name}".`);
        }
        if (typeof value === 'string') {
          if (value.length > MAX_VARIABLE_STRING_LENGTH) {
            invalid(`Variable "${name}" exceeds the maximum string length.`);
          }
        } else if (!(typeof value === 'number' && Number.isFinite(value)) && typeof value !== 'boolean') {
          invalid(`Variable "${name}" must be a string, finite number, or boolean.`);
        }
        variables[name] = value;
      }
      return variables;
    }

    async handleLoadVariables(payload) {
      const cameraId = typeof payload?.cameraId === 'string' ? payload.cameraId.trim() : '';
      if (!CAMERA_ID_PATTERN.test(cameraId)) {
        invalid('A valid Camera ID is required.');
      }

      const store = await this.readVariableStore();
      const stored = Object.hasOwn(store.cameras, cameraId) ? store.cameras[cameraId] : {};
      return { variables: this.validateVariableMap(stored) };
    }

    async handleSaveVariables(payload) {
      const cameraId = typeof payload?.cameraId === 'string' ? payload.cameraId.trim() : '';
      if (!CAMERA_ID_PATTERN.test(cameraId)) {
        invalid('A valid Camera ID is required.');
      }

      const variables = this.validateVariableMap(payload?.variables);
      const store = await this.readVariableStore();
      store.cameras[cameraId] = variables;

      const serialized = JSON.stringify(store, null, 2) + '\n';
      if (Buffer.byteLength(serialized, 'utf8') > MAX_STORAGE_BYTES) {
        invalid('The saved dashboard variables would exceed the storage size limit.');
      }

      const directory = path.dirname(this.variableStorageFile);
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const temporaryFile = `${this.variableStorageFile}.${process.pid}.${randomUUID()}.tmp`;

      try {
        await fs.writeFile(temporaryFile, serialized, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
        await fs.rename(temporaryFile, this.variableStorageFile);
      } catch {
        await fs.rm(temporaryFile, { force: true }).catch(() => {});
        throw new Error('Could not save dashboard variables. Check Homebridge storage permissions.');
      }

      return { saved: true, variables };
    }

    async handleUploadImage(payload) {
      const dataUrl = payload?.dataUrl;
      if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 64) {
        invalid('Choose a JPG or PNG image no larger than 5 MB.');
      }
      const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
      if (!match) invalid('Only JPG and PNG images are supported.');
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) invalid('The image must be no larger than 5 MB.');
      const isPng = match[1] === 'png';
      const validPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const validJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      if ((isPng && !validPng) || (!isPng && !validJpeg)) invalid('The selected file is not a valid JPG or PNG image.');
      const assetId = `${randomUUID()}.${isPng ? 'png' : 'jpg'}`;
      await fs.mkdir(this.imageDirectory, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(this.imageDirectory, assetId), buffer, { flag: 'wx', mode: 0o600 });
      return { assetId };
    }

    async handleLoadImage(payload) {
      const assetId = payload?.assetId;
      if (typeof assetId !== 'string' || !IMAGE_ASSET_PATTERN.test(assetId)) invalid('The image reference is invalid.');
      let image;
      try { image = await fs.readFile(path.join(this.imageDirectory, assetId)); }
      catch (error) {
        if (error.code === 'ENOENT') invalid('The saved dashboard image could not be found.');
        throw new Error('Could not read the saved dashboard image.');
      }
      if (image.length > MAX_IMAGE_BYTES) invalid('The saved dashboard image exceeds the 5 MB limit.');
      const mimeType = assetId.endsWith('.png') ? 'image/png' : 'image/jpeg';
      return { dataUrl: `data:${mimeType};base64,${image.toString('base64')}` };
    }

    async handleLoadTemplate(payload) {
      const cameraId = typeof payload?.cameraId === 'string' ? payload.cameraId.trim() : '';
      if (!CAMERA_ID_PATTERN.test(cameraId)) {
        invalid('A valid Camera ID is required.');
      }

      const store = await this.readStore();
      const stored = Object.hasOwn(store.cameras, cameraId) ? store.cameras[cameraId] : null;
      return { template: stored ? validateTemplate(stored) : null };
    }

    async removeUnusedImages(store) {
      const referenced = new Set();
      for (const camera of Object.values(store.cameras)) {
        if (!Array.isArray(camera?.elements)) continue;
        for (const element of camera.elements) {
          if (element?.type === 'image' && typeof element.assetId === 'string'
            && IMAGE_ASSET_PATTERN.test(element.assetId)) referenced.add(element.assetId);
        }
      }
      let entries;
      try { entries = await fs.readdir(this.imageDirectory); }
      catch (error) {
        if (error.code === 'ENOENT') return;
        throw new Error('Could not clean up unused dashboard images.');
      }
      await Promise.all(entries.filter(name => IMAGE_ASSET_PATTERN.test(name) && !referenced.has(name))
        .map(name => fs.rm(path.join(this.imageDirectory, name), { force: true })));
    }

    async handleSaveTemplate(payload) {
      const cameraId = typeof payload?.cameraId === 'string' ? payload.cameraId.trim() : '';
      if (!CAMERA_ID_PATTERN.test(cameraId)) {
        invalid('A valid Camera ID is required.');
      }

      const template = validateTemplate(payload?.template);
      const store = await this.readStore();
      store.cameras[cameraId] = template;

      const serialized = JSON.stringify(store, null, 2) + '\n';
      if (Buffer.byteLength(serialized, 'utf8') > MAX_STORAGE_BYTES) {
        invalid('The saved dashboard templates would exceed the storage size limit.');
      }

      const directory = path.dirname(this.storageFile);
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      const temporaryFile = `${this.storageFile}.${process.pid}.${randomUUID()}.tmp`;

      try {
        await fs.writeFile(temporaryFile, serialized, {
          encoding: 'utf8',
          mode: 0o600,
          flag: 'wx',
        });
        await fs.rename(temporaryFile, this.storageFile);
      } catch {
        await fs.rm(temporaryFile, { force: true }).catch(() => {});
        throw new Error('Could not save the dashboard template. Check Homebridge storage permissions.');
      }

      await this.removeUnusedImages(store);
      return { saved: true };
    }
  }

  new DashboardCameraUiServer();
})().catch(error => {
  process.stderr.write(`[DashboardCamera] UI server failed to start: ${error.message}\n`);
  process.exitCode = 1;
});
