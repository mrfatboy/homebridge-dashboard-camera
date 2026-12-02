(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let availableFonts = [];
  let fontListLoaded = false;
  let fontListUsesFallback = false;
  let fontListPromise = null;
  const COMMON_FONT_FAMILIES = [
    'Arial', 'Arial Black', 'Calibri', 'Cambria', 'Comic Sans MS',
    'Consolas', 'Courier New', 'Georgia', 'Impact', 'Lucida Console',
    'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
    'system-ui', 'sans-serif', 'serif', 'monospace',
  ];
  const WIDTH = 1920;
  const HEIGHT = 1080;
  const cameraSelect = document.getElementById('camera-select');
  const apiEnabledInput = document.getElementById('api-enabled');
  const apiBindAddressInput = document.getElementById('api-bind-address');
  const apiPortInput = document.getElementById('api-port');
  const apiTokenInput = document.getElementById('api-token');
  const generateApiTokenButton = document.getElementById('generate-api-token');
  const saveApiSettingsButton = document.getElementById('save-api-settings');
  const addCameraButton = document.getElementById('add-camera');
  const deleteCameraButton = document.getElementById('delete-camera');
  const addCameraDialog = document.getElementById('add-camera-dialog');
  const addCameraForm = document.getElementById('add-camera-form');
  const addCameraInput = document.getElementById('add-camera-input');
  const cancelAddCameraButton = document.getElementById('cancel-add-camera');
  const deleteCameraDialog = document.getElementById('delete-camera-dialog');
  const deleteCameraName = document.getElementById('delete-camera-name');
  const cancelDeleteCameraButton = document.getElementById('cancel-delete-camera');
  const editorStatus = document.getElementById('editor-status');
  const activeCameraLabel = document.getElementById('active-camera-label');
  const canvas = document.getElementById('template-canvas');
  const addTextButton = document.getElementById('add-text');
  const addRectangleButton = document.getElementById('add-rectangle');
  const addCircleButton = document.getElementById('add-circle');
  const addLineButton = document.getElementById('add-line');
  const addIconButton = document.getElementById('add-icon');
  const addClockButton = document.getElementById('add-clock');
  const clockFormatMenu = document.getElementById('clock-format-menu');
  const clockFormatButtons = [...clockFormatMenu.querySelectorAll('[data-clock-format]')];
  const addDateButton = document.getElementById('add-date');
  const dateFormatMenu = document.getElementById('date-format-menu');
  const dateFormatButtons = [...dateFormatMenu.querySelectorAll('[data-date-format]')];
  const addWeatherButton = document.getElementById('add-weather');
  const iconPickerDialog = document.getElementById('icon-picker-dialog');
  const iconSearchInput = document.getElementById('icon-search');
  const iconCategorySelect = document.getElementById('icon-category');
  const iconGallery = document.getElementById('icon-gallery');
  const cancelIconPickerButton = document.getElementById('cancel-icon-picker');
  const textEditorDialog = document.getElementById('text-editor-dialog');
  const textEditorInput = document.getElementById('text-editor-input');
  const textEditorForm = document.getElementById('text-editor-form');
  const cancelTextEditButton = document.getElementById('cancel-text-edit');
  const propertiesEmpty = document.getElementById('properties-empty');
  const propertiesFields = document.getElementById('properties-fields');
  const layersList = document.getElementById('layers-list');
  const TEMPLATE_SAVE_DELAY_MS = 500;
  const templateSaveTimers = new Map();
  const templateSaveQueues = new Map();
  const templateRevisions = new Map();
  const variablesList = document.getElementById('variables-list');
  const addVariableButton = document.getElementById('add-variable');
  const variableEditorDialog = document.getElementById('variable-editor-dialog');
  const variableEditorForm = document.getElementById('variable-editor-form');
  const variableNameInput = document.getElementById('variable-name');
  const variableTypeSelect = document.getElementById('variable-type');
  const variableValueInput = document.getElementById('variable-value');
  const cancelVariableEditButton = document.getElementById('cancel-variable-edit');
  const deleteVariableDialog = document.getElementById('delete-variable-dialog');
  const deleteVariableForm = document.getElementById('delete-variable-form');
  const deleteVariableName = document.getElementById('delete-variable-name');
  const cancelDeleteVariableButton = document.getElementById('cancel-delete-variable');

  const templates = new Map();
  const loadedCameraIds = new Set();
  const cameraVariables = new Map();
  let iconDefinitions = [];
  let iconPickerTargetId = null;
  let activeCameraId = '';
  let pluginConfigBlocks = [];
  let selectedElementId = null;
  let dragState = null;
  let lastTextPointerDown = null;
  let nextElementNumber = 1;
  let pendingVariableDelete = null;

  function showStatus(message) {
    editorStatus.textContent = message;
  }

  function showError(message) {
    showStatus(message);
    if (typeof window.homebridge?.toast?.error === 'function') {
      window.homebridge.toast.error(message);
    }
  }

  function scheduleTemplateSave(cameraId = activeCameraId) {
    if (!cameraId || !templates.has(cameraId)) return;
    const revision = (templateRevisions.get(cameraId) || 0) + 1;
    templateRevisions.set(cameraId, revision);
    const existingTimer = templateSaveTimers.get(cameraId);
    if (existingTimer) clearTimeout(existingTimer);
    showStatus('Dashboard changes will be saved automatically.');
    const timer = setTimeout(() => {
      templateSaveTimers.delete(cameraId);
      void flushTemplateSave(cameraId, revision);
    }, TEMPLATE_SAVE_DELAY_MS);
    templateSaveTimers.set(cameraId, timer);
  }

  function flushTemplateSave(cameraId, revision = templateRevisions.get(cameraId)) {
    const timer = templateSaveTimers.get(cameraId);
    if (timer) {
      clearTimeout(timer);
      templateSaveTimers.delete(cameraId);
    }
    const template = templates.get(cameraId);
    if (!cameraId || !template || !window.homebridge
      || typeof window.homebridge.request !== 'function') {
      if (activeCameraId === cameraId) showError('Template storage is unavailable.');
      return Promise.resolve();
    }
    const snapshot = JSON.parse(JSON.stringify(template));
    const previousSave = templateSaveQueues.get(cameraId) || Promise.resolve();
    const savePromise = previousSave.catch(() => {}).then(() =>
      window.homebridge.request('/save-template', { cameraId, template: snapshot })
    );
    templateSaveQueues.set(cameraId, savePromise);
    return savePromise.then(() => {
      if (activeCameraId === cameraId && revision === templateRevisions.get(cameraId)) {
        showStatus('Saved dashboard changes for ' + cameraId + '.');
      }
    }).catch(error => {
      if (activeCameraId === cameraId && revision === templateRevisions.get(cameraId)) {
        showError('Could not automatically save the dashboard: ' + (error.message || 'Unknown error'));
      }
    });
  }

  function flushPendingTemplateSaves() {
    for (const cameraId of templateSaveTimers.keys()) {
      void flushTemplateSave(cameraId);
    }
  }

  function getCameraIds(config) {
    if (!config || !Array.isArray(config.cameras)) {
      return [];
    }

    const ids = [];
    const seen = new Set();

    for (const camera of config.cameras) {
      const cameraId = typeof camera?.cameraId === 'string' ? camera.cameraId.trim() : '';
      if (cameraId && !seen.has(cameraId)) {
        seen.add(cameraId);
        ids.push(cameraId);
      }
    }

    return ids;
  }

  function renderCameraSelector(cameraIds, selectedCameraId = '') {
    cameraSelect.replaceChildren();

    if (cameraIds.length === 0) {
      cameraSelect.add(new Option('No cameras configured', ''));
      cameraSelect.disabled = true;
      selectCamera('');
    } else {
      for (const cameraId of cameraIds) {
        cameraSelect.add(new Option(cameraId, cameraId));
      }

      cameraSelect.disabled = false;
      const nextCameraId = cameraIds.includes(selectedCameraId) ? selectedCameraId : cameraIds[0];
      cameraSelect.value = nextCameraId;
      selectCamera(nextCameraId);
    }

    deleteCameraButton.disabled = cameraIds.length === 0;
  }

  async function savePlatformConfiguration(platformPatch) {
    if (!window.homebridge
      || typeof window.homebridge.updatePluginConfig !== 'function'
      || typeof window.homebridge.savePluginConfig !== 'function') {
      throw new Error('Homebridge configuration save API is unavailable.');
    }

    const updatedBlocks = pluginConfigBlocks.map(block => ({ ...block }));
    const platformIndex = updatedBlocks.findIndex(block => block.platform === 'DashboardCamera');
    if (platformIndex === -1) {
      updatedBlocks.push({ platform: 'DashboardCamera', ...platformPatch });
    } else {
      updatedBlocks[platformIndex] = { ...updatedBlocks[platformIndex], ...platformPatch };
    }

    await window.homebridge.updatePluginConfig(updatedBlocks);
    await window.homebridge.savePluginConfig();
    pluginConfigBlocks = updatedBlocks;
    return updatedBlocks.find(block => block.platform === 'DashboardCamera');
  }

  async function saveCameraConfiguration(nextCameras, selectedCameraId) {
    const platformConfig = await savePlatformConfiguration({ cameras: nextCameras });
    renderCameraSelector(getCameraIds(platformConfig), selectedCameraId);
  }

  function loadApiSettings(platformConfig) {
    const settings = platformConfig?.api && typeof platformConfig.api === 'object'
      ? platformConfig.api
      : {};
    apiEnabledInput.checked = settings.enabled === true;
    apiBindAddressInput.value = typeof settings.bindAddress === 'string' ? settings.bindAddress : '127.0.0.1';
    apiPortInput.value = String(Number.isInteger(settings.port) ? settings.port : 8585);
    apiTokenInput.value = typeof settings.token === 'string' ? settings.token : '';
  }

  async function saveApiSettings() {
    const bindAddress = apiBindAddressInput.value.trim();
    const port = Number(apiPortInput.value);
    const token = apiTokenInput.value.trim();

    if (!bindAddress) throw new Error('Enter an IP address for the API bind address.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('API port must be between 1 and 65535.');
    }
    if (apiEnabledInput.checked && (token.length < 32 || token.length > 512)) {
      throw new Error('Generate a bearer token containing at least 32 characters before enabling the API.');
    }

    await savePlatformConfiguration({
      api: {
        enabled: apiEnabledInput.checked,
        bindAddress,
        port,
        token,
      },
    });
    showStatus('API settings saved. Restart Homebridge to apply the changes.');
  }

  async function addCamera(cameraId) {
    const trimmedId = cameraId.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/.test(trimmedId)) {
      throw new Error('Camera ID must be 1–64 characters and use only letters, numbers, spaces, dots, underscores, or hyphens.');
    }

    const platformConfig = pluginConfigBlocks.find(block => block.platform === 'DashboardCamera');
    const existingIds = getCameraIds(platformConfig);
    if (existingIds.includes(trimmedId)) {
      throw new Error('A camera with that ID already exists.');
    }

    const existingCameras = Array.isArray(platformConfig?.cameras) ? platformConfig.cameras : [];
    await saveCameraConfiguration([...existingCameras, { cameraId: trimmedId }], trimmedId);
    showStatus(`Added camera ${trimmedId}.`);
  }

  async function deleteCamera() {
    const platformConfig = pluginConfigBlocks.find(block => block.platform === 'DashboardCamera');
    const existingCameras = Array.isArray(platformConfig?.cameras) ? platformConfig.cameras : [];
    const nextCameras = existingCameras.filter(camera =>
      !(typeof camera?.cameraId === 'string' && camera.cameraId.trim() === activeCameraId)
    );
    const deletedCameraId = activeCameraId;

    await saveCameraConfiguration(nextCameras, '');
    showStatus(`Deleted camera ${deletedCameraId}. Its saved template and variables were kept.`);
  }

  function createElement(tag, attributes = {}) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, String(value));
    }
    return element;
  }

  function createId() {
    let id;
    do {
      id = `element-${nextElementNumber++}`;
    } while (currentTemplate()?.elements.some(element => element.id === id));
    return id;
  }

  function currentTemplate() {
    return templates.get(activeCameraId);
  }

  function elementBounds(element) {
    if (element.type === 'weather') return { x: element.x, y: element.y, width: element.width, height: element.height };
    if (element.type === 'icon') {
      return { x: element.x, y: element.y, width: element.size, height: element.size };
    }

    if (element.type === 'circle') {
      return { x: element.x - element.radius, y: element.y - element.radius, width: element.radius * 2, height: element.radius * 2 };
    }

    if (element.type === 'rectangle') {
      return {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      };
    }

    if (element.type === 'text' || element.type === 'clock' || element.type === 'date') {
      const displayText = element.type === 'clock'
        ? (element.format === '12h' ? '12:00:00 PM' : '00:00:00')
        : element.type === 'date'
          ? (element.format === 'weekday' ? 'Tuesday, December 1, 2026' : element.format === 'numeric' ? '12/01/2026' : element.format === 'short' ? 'Dec 1, 2026' : 'December 1, 2026')
          : element.text;
      const width = Math.max(element.fontSize * 2, displayText.length * element.fontSize * 0.62);
      const x = element.align === 'middle'
        ? element.x - width / 2
        : element.align === 'end' ? element.x - width : element.x;
      return {
        x,
        y: element.y - element.fontSize,
        width,
        height: element.fontSize * 1.25,
      };
    }

    const left = Math.min(element.x1, element.x2);
    const top = Math.min(element.y1, element.y2);
    return {
      x: left,
      y: top,
      width: Math.max(1, Math.abs(element.x2 - element.x1)),
      height: Math.max(1, Math.abs(element.y2 - element.y1)),
    };
  }

  function drawElement(element) {
    let node;

    if (element.type === 'text' || element.type === 'clock' || element.type === 'date') {
      node = createElement('text', {
        x: element.x,
        y: element.y,
        fill: element.color,
        'font-family': element.fontFamily,
        'font-size': element.fontSize,
        'font-weight': element.fontWeight,
        'text-anchor': element.align === 'middle' ? 'middle' : element.align === 'end' ? 'end' : 'start',
        'pointer-events': 'all',
      });
      node.textContent = element.type === 'clock'
        ? (element.format === '12h' ? '12:00:00 PM' : '00:00:00')
        : element.type === 'date'
          ? (element.format === 'weekday' ? 'Tuesday, December 1, 2026' : element.format === 'numeric' ? '12/01/2026' : element.format === 'short' ? 'Dec 1, 2026' : 'December 1, 2026')
          : element.text;
    } else if (element.type === 'weather') {
      node = createElement('g', { 'pointer-events': 'all' });
      const weatherWidth = Math.max(300, Number(element.width) || 520);
      const weatherHeight = Math.max(180, Number(element.height) || 260);
      const temperatureSize = Math.min(76, weatherHeight * 0.31);
      const conditionSize = Math.min(40.5, weatherHeight * 0.18);
      const forecastSize = Math.min(60, weatherHeight * 0.27, weatherWidth * 0.105);
      const rect = createElement('rect', { x: element.x, y: element.y, width: weatherWidth, height: weatherHeight, rx: 24, fill: element.background });
      const sun = createElement('g', { transform: `translate(${element.x + weatherWidth - 118} ${element.y + 48})`, fill: 'none', stroke: element.color, 'stroke-width': 5, 'stroke-linecap': 'round' });
      sun.append(
        createElement('circle', { cx: 34, cy: 34, r: 15 }),
        createElement('path', { d: 'M34 2 V10 M34 58 V66 M2 34 H10 M58 34 H66 M11 11 L17 17 M51 51 L57 57 M57 11 L51 17 M17 51 L11 57' }),
      );
      const heading = createElement('text', { x: element.x + 24, y: element.y + 76, fill: element.color, 'font-family': element.fontFamily, 'font-size': temperatureSize, 'font-weight': 'bold' });
      heading.textContent = element.unit === 'fahrenheit' ? '72°F' : '22°C';
      const condition = createElement('text', { x: element.x + 24, y: element.y + 112, fill: element.color, 'font-family': element.fontFamily, 'font-size': conditionSize, 'font-weight': 'bold' });
      condition.textContent = 'Sunny';
      const forecastHighLabel = createElement('text', { x: element.x + 24, y: element.y + weatherHeight - 90, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize });
      forecastHighLabel.textContent = 'High';
      const forecastHighValue = createElement('text', { x: element.x + 260, y: element.y + weatherHeight - 90, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize, 'text-anchor': 'end' });
      forecastHighValue.textContent = element.unit === 'fahrenheit' ? '76' : '24';
      const forecastHighSuffix = createElement('text', { x: element.x + 270, y: element.y + weatherHeight - 90, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize });
      forecastHighSuffix.textContent = element.unit === 'fahrenheit' ? '°F' : '°C';
      const forecastLowLabel = createElement('text', { x: element.x + 24, y: element.y + weatherHeight - 40, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize });
      forecastLowLabel.textContent = 'Low';
      const forecastLowValue = createElement('text', { x: element.x + 260, y: element.y + weatherHeight - 40, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize, 'text-anchor': 'end' });
      forecastLowValue.textContent = element.unit === 'fahrenheit' ? '54' : '12';
      const forecastLowSuffix = createElement('text', { x: element.x + 270, y: element.y + weatherHeight - 40, fill: element.color, 'font-family': element.fontFamily, 'font-size': forecastSize });
      forecastLowSuffix.textContent = element.unit === 'fahrenheit' ? '°F' : '°C';
      const updated = createElement('text', { x: element.x + weatherWidth - 145, y: element.y + weatherHeight - 14, fill: element.color, 'font-family': element.fontFamily, 'font-size': 18 });
      updated.textContent = 'Updated 12:00 PM';
      node.append(rect, sun, heading, condition, forecastHighLabel, forecastHighValue, forecastHighSuffix, forecastLowLabel, forecastLowValue, forecastLowSuffix, updated);
    } else if (element.type === 'icon') {
      const definition = iconDefinitions.find(icon => icon.name === element.name);
      node = createElement('g', {
        transform: `translate(${element.x} ${element.y}) scale(${element.size / 24})`,
        color: element.color,
        stroke: element.color,
        'stroke-width': element.strokeWidth,
        fill: 'none',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'pointer-events': 'all',
      });
      if (definition) node.innerHTML = definition.body;
    } else if (element.type === 'circle') {
      node = createElement('circle', {
        cx: element.x,
        cy: element.y,
        r: element.radius,
        fill: element.fill,
        stroke: element.stroke,
        'stroke-width': element.strokeWidth,
        'pointer-events': 'all',
      });
    } else if (element.type === 'rectangle') {
      node = createElement('rect', {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
        rx: element.radius,
        fill: element.fill,
        stroke: element.stroke,
        'stroke-width': element.strokeWidth,
        'pointer-events': 'all',
      });
    } else {
      node = createElement('line', {
        x1: element.x1,
        y1: element.y1,
        x2: element.x2,
        y2: element.y2,
        stroke: element.color,
        'stroke-width': element.strokeWidth,
        'stroke-linecap': 'round',
        'pointer-events': 'stroke',
      });
    }

    node.dataset.elementId = element.id;
    node.classList.add('template-element');
    return node;
  }

  function drawSelection(element) {
    const bounds = elementBounds(element);

    if (element.type === 'line') {
      const endpoint = createElement('circle', {
        cx: element.x2,
        cy: element.y2,
        r: 17,
        class: 'resize-handle',
        'data-role': 'resize',
      });
      canvas.appendChild(endpoint);
    } else {
      const outline = createElement('rect', {
        x: bounds.x - 8,
        y: bounds.y - 8,
        width: bounds.width + 16,
        height: bounds.height + 16,
        class: 'selection-outline',
        'pointer-events': 'none',
      });
      const handle = createElement('rect', {
        x: bounds.x + bounds.width - 14,
        y: bounds.y + bounds.height - 14,
        width: 28,
        height: 28,
        rx: 4,
        class: 'resize-handle',
        'data-role': 'resize',
      });
      canvas.append(outline, handle);
    }

    const deleteButton = createElement('g', {
      class: 'canvas-delete-button',
      'data-role': 'delete',
      role: 'button',
      tabindex: 0,
      'aria-label': `Delete ${getLayerLabel(element)}`,
    });
    const buttonX = bounds.x - 8;
    const buttonY = bounds.y - 8;
    const background = createElement('rect', {
      x: buttonX,
      y: buttonY,
      width: 34,
      height: 34,
      rx: 5,
      class: 'canvas-delete-button-bg',
    });
    const icon = createElement('path', {
      d: `M ${buttonX + 11} ${buttonY + 12} H ${buttonX + 23}
        M ${buttonX + 14} ${buttonY + 12} V ${buttonY + 9} H ${buttonX + 20} V ${buttonY + 12}
        M ${buttonX + 13} ${buttonY + 14} L ${buttonX + 14} ${buttonY + 25}
        H ${buttonX + 20} L ${buttonX + 21} ${buttonY + 14}
        M ${buttonX + 16} ${buttonY + 16} V ${buttonY + 22}
        M ${buttonX + 18} ${buttonY + 16} V ${buttonY + 22}`,
      class: 'canvas-delete-icon',
    });
    deleteButton.append(background, icon);
    deleteButton.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
    });
    deleteButton.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      deleteElement(element.id);
    });
    deleteButton.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        deleteElement(element.id);
      }
    });
    canvas.appendChild(deleteButton);

    const copyButton = createElement('g', {
      class: 'canvas-copy-button',
      'data-role': 'copy',
      role: 'button',
      tabindex: 0,
      'aria-label': `Duplicate ${getLayerLabel(element)}`,
    });
    const copyX = Math.max(bounds.x + 34, bounds.x + bounds.width - 26);
    const copyY = bounds.y - 8;
    const copyBackground = createElement('rect', {
      x: copyX,
      y: copyY,
      width: 34,
      height: 34,
      rx: 5,
      class: 'canvas-copy-button-bg',
    });
    const copyIcon = createElement('path', {
      d: `M ${copyX + 14} ${copyY + 11} H ${copyX + 22} V ${copyY + 21} H ${copyX + 14} Z
        M ${copyX + 11} ${copyY + 14} H ${copyX + 9} V ${copyY + 24} H ${copyX + 17} V ${copyY + 21}`,
      class: 'canvas-copy-icon',
    });
    copyButton.append(copyBackground, copyIcon);
    copyButton.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
    });
    copyButton.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      duplicateElement(element);
    });
    copyButton.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        duplicateElement(element);
      }
    });
    canvas.appendChild(copyButton);
  }

  function renderCanvas() {
    canvas.replaceChildren(createElement('rect', {
      x: 0,
      y: 0,
      width: WIDTH,
      height: HEIGHT,
      class: 'canvas-background',
    }));

    const template = currentTemplate();
    if (!template) {
      renderLayers();
      return;
    }

    for (const element of template.elements) {
      if (element.visible !== false) {
        canvas.appendChild(drawElement(element));
      }
    }

    const selected = template.elements.find(element => element.id === selectedElementId);
    if (selected && selected.visible !== false) {
      drawSelection(selected);
    }

    renderLayers();
  }

  function getLayerLabel(element) {
    if (element.type === 'text') {
      const text = element.text.trim();
      return text ? `Text: ${text}` : 'Text';
    }
    if (element.type === 'weather') return 'Weather';
    if (element.type === 'clock') return `Clock (${element.format === '12h' ? '12 hour' : '24 hour'})`;
    if (element.type === 'date') return `Date (${element.format})`;
    if (element.type === 'icon') {
      const icon = iconDefinitions.find(item => item.name === element.name);
      return `Icon: ${icon?.label || element.name}`;
    }
    if (element.type === 'circle') return 'Circle';
    return element.type === 'rectangle' ? 'Rectangle' : 'Line';
  }

  function duplicateElement(element) {
    const template = currentTemplate();
    if (!template || !element) return;
    if (template.elements.length >= 500) {
      showError('A dashboard cannot contain more than 500 elements.');
      return;
    }

    const duplicate = JSON.parse(JSON.stringify(element));
    duplicate.id = createId();

    const bounds = elementBounds(duplicate);
    const offsetX = bounds.x + bounds.width + 24 <= WIDTH
      ? 24
      : bounds.x - 24 >= 0 ? -24 : 0;
    const offsetY = bounds.y + bounds.height + 24 <= HEIGHT
      ? 24
      : bounds.y - 24 >= 0 ? -24 : 0;

    if (duplicate.type === 'line') {
      duplicate.x1 += offsetX;
      duplicate.x2 += offsetX;
      duplicate.y1 += offsetY;
      duplicate.y2 += offsetY;
    } else {
      duplicate.x += offsetX;
      duplicate.y += offsetY;
    }

    template.elements.push(duplicate);
    selectedElementId = duplicate.id;
    dragState = null;
    renderCanvas();
    renderProperties();
    scheduleTemplateSave();
    showStatus(`Duplicated ${getLayerLabel(element)}. Drag to position the copy.`);
  }

  function renderLayers() {
    layersList.replaceChildren();
    const template = currentTemplate();
    if (!template || template.elements.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'layers-empty';
      empty.textContent = 'Add an element to create your first layer.';
      layersList.appendChild(empty);
      return;
    }

    const elements = template.elements;
    [...elements].reverse().forEach(element => {
      const index = elements.findIndex(item => item.id === element.id);
      const row = document.createElement('div');
      row.className = 'layer-row';
      if (element.id === selectedElementId) {
        row.classList.add('selected');
      }

      const selectButton = document.createElement('button');
      selectButton.type = 'button';
      selectButton.className = 'layer-select';
      selectButton.textContent = getLayerLabel(element);
      selectButton.setAttribute('aria-pressed', String(element.id === selectedElementId));
      selectButton.addEventListener('click', () => {
        selectedElementId = element.id;
        renderCanvas();
        renderProperties();
        showStatus(`Selected ${getLayerLabel(element)}.`);
      });

      const visibilityButton = document.createElement('button');
      visibilityButton.type = 'button';
      visibilityButton.className = 'layer-action';
      visibilityButton.textContent = element.visible === false ? 'Show' : 'Hide';
      visibilityButton.setAttribute('aria-label', `${element.visible === false ? 'Show' : 'Hide'} ${getLayerLabel(element)}`);
      visibilityButton.setAttribute('aria-pressed', String(element.visible !== false));
      visibilityButton.addEventListener('click', () => {
        element.visible = element.visible === false;
        renderCanvas();
        scheduleTemplateSave();
        showStatus(`${getLayerLabel(element)} ${element.visible ? 'shown' : 'hidden'}.`);
      });

      const upButton = document.createElement('button');
      upButton.type = 'button';
      upButton.className = 'layer-action';
      upButton.textContent = '↑';
      upButton.setAttribute('aria-label', `Move ${getLayerLabel(element)} forward`);
      upButton.disabled = index === elements.length - 1;
      upButton.addEventListener('click', () => {
        if (index >= elements.length - 1) return;
        [elements[index], elements[index + 1]] = [elements[index + 1], elements[index]];
        renderCanvas();
        scheduleTemplateSave();
        showStatus(`${getLayerLabel(element)} moved forward.`);
      });

      const downButton = document.createElement('button');
      downButton.type = 'button';
      downButton.className = 'layer-action';
      downButton.textContent = '↓';
      downButton.setAttribute('aria-label', `Move ${getLayerLabel(element)} backward`);
      downButton.disabled = index === 0;
      downButton.addEventListener('click', () => {
        if (index <= 0) return;
        [elements[index], elements[index - 1]] = [elements[index - 1], elements[index]];
        renderCanvas();
        scheduleTemplateSave();
        showStatus(`${getLayerLabel(element)} moved backward.`);
      });

      row.append(selectButton, visibilityButton, upButton, downButton);
      layersList.appendChild(row);
    });
  }


  function renderProperties() {
    const element = findElement(selectedElementId);
    propertiesFields.replaceChildren();
    propertiesEmpty.hidden = Boolean(element);

    if (!element) {
      return;
    }

    const fields = element.type === 'text'
      ? [
          { key: 'text', label: 'Text', type: 'textarea' },
          { key: 'fontFamily', label: 'Font family', type: 'select', options: availableFonts },
          { key: 'fontSize', label: 'Font size', type: 'number', min: 12, max: 240 },
          { key: 'fontWeight', label: 'Font weight', type: 'select', options: ['normal', 'bold'] },
          { key: 'color', label: 'Text color', type: 'color' },
          { key: 'align', label: 'Alignment', type: 'select', options: ['start', 'middle', 'end'] },
        ]
      : element.type === 'clock'
        ? [
            { key: 'format', label: 'Time format', type: 'select', options: ['12h', '24h'] },
            { key: 'fontSize', label: 'Font size', type: 'number', min: 12, max: 240 },
            { key: 'fontWeight', label: 'Font weight', type: 'select', options: ['normal', 'bold'] },
            { key: 'color', label: 'Text color', type: 'color' },
            { key: 'align', label: 'Alignment', type: 'select', options: ['start', 'middle', 'end'] },
          ]
      : element.type === 'weather'
        ? [
            { key: 'unit', label: 'Temperature unit', type: 'select', options: ['fahrenheit', 'celsius'] },
            { key: 'color', label: 'Text color', type: 'color' },
            { key: 'background', label: 'Background color', type: 'color' },
            { key: 'fontFamily', label: 'Font family', type: 'select', options: availableFonts },
          ]
      : element.type === 'date'
        ? [
            { key: 'format', label: 'Date format', type: 'select', options: ['long', 'short', 'numeric', 'weekday'] },
            { key: 'fontSize', label: 'Font size', type: 'number', min: 12, max: 240 },
            { key: 'fontWeight', label: 'Font weight', type: 'select', options: ['normal', 'bold'] },
            { key: 'color', label: 'Text color', type: 'color' },
            { key: 'align', label: 'Alignment', type: 'select', options: ['start', 'middle', 'end'] },
          ]
      : element.type === 'circle'
        ? [
            { key: 'radius', label: 'Radius', type: 'number', min: 1, max: 960 },
            { key: 'fill', label: 'Fill color', type: 'color' },
            { key: 'stroke', label: 'Border color', type: 'color' },
            { key: 'strokeWidth', label: 'Border width', type: 'number', min: 0, max: 30 },
          ]
      : element.type === 'rectangle'
        ? [
            { key: 'fill', label: 'Fill color', type: 'color' },
            { key: 'stroke', label: 'Border color', type: 'color' },
            { key: 'strokeWidth', label: 'Border width', type: 'number', min: 0, max: 30 },
            { key: 'radius', label: 'Corner radius', type: 'number', min: 0, max: 100 },
          ]
        : element.type === 'icon'
          ? [
              { key: 'size', label: 'Icon size', type: 'number', min: 16, max: 240 },
              { key: 'color', label: 'Icon color', type: 'color' },
              { key: 'strokeWidth', label: 'Stroke thickness', type: 'number', min: 0.5, max: 8 },
            ]
          : [
            { key: 'color', label: 'Line color', type: 'color' },
            { key: 'strokeWidth', label: 'Line thickness', type: 'number', min: 1, max: 30 },
          ];

    for (const field of fields) {
      const label = document.createElement('label');
      label.className = 'property-field';
      const caption = document.createElement('span');
      caption.textContent = field.label;
      label.appendChild(caption);

      let control;
      let fieldContainer = null;
      const isFontFamilyPicker = field.key === 'fontFamily';
      if (field.type === 'textarea') {
        control = document.createElement('textarea');
        control.rows = 3;
      } else if (field.type === 'select' && isFontFamilyPicker) {
        fieldContainer = document.createElement('div');
        fieldContainer.className = 'font-family-picker';

        control = document.createElement('button');
        control.type = 'button';
        control.className = 'form-control property-control font-family-trigger';
        control.textContent = String(element[field.key]);
        control.setAttribute('aria-haspopup', 'listbox');
        control.setAttribute('aria-expanded', 'false');

        const menu = document.createElement('div');
        menu.className = 'font-family-menu';
        menu.setAttribute('role', 'listbox');
        menu.hidden = true;

        function populateFontMenu() {
          menu.replaceChildren();
          if (fontListUsesFallback) {
            const note = document.createElement('div');
            note.className = 'font-family-note';
            note.textContent = 'Local font access is unavailable. These are common font choices, not a verified list of installed fonts.';
            note.style.cssText = 'padding: 8px 10px; font-size: 12px; opacity: 0.75; white-space: normal;';
            menu.appendChild(note);
          }

          const options = [...availableFonts];
          if (!options.includes(String(element[field.key]))) {
            options.unshift(String(element[field.key]));
          }
          for (const optionValue of options) {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'font-family-option';
            option.textContent = optionValue;
            option.setAttribute('role', 'option');
            option.setAttribute('aria-selected', String(optionValue === String(element[field.key])));
            option.addEventListener('click', () => {
              const current = findElement(selectedElementId);
              if (!current || current.id !== element.id) return;
              current[field.key] = optionValue;
              control.textContent = optionValue;
              menu.hidden = true;
              control.setAttribute('aria-expanded', 'false');
              menu.querySelectorAll('[role="option"]').forEach(item => {
                item.setAttribute('aria-selected', String(item === option));
              });
              renderCanvas();
              scheduleTemplateSave();
              control.focus();
            });
            menu.appendChild(option);
          }
        }

        control.addEventListener('click', async () => {
          const opening = menu.hidden;
          menu.hidden = !opening;
          control.setAttribute('aria-expanded', String(opening));
          if (!opening || fontListLoaded) return;

          const loading = document.createElement('div');
          loading.className = 'font-family-note';
          loading.textContent = 'Loading fonts…';
          loading.style.cssText = 'padding: 8px 10px; font-size: 12px;';
          menu.replaceChildren(loading);
          await loadSystemFonts();
          if (!menu.hidden && menu.isConnected) populateFontMenu();
        });
        control.addEventListener('keydown', event => {
          if (event.key === 'Escape' && !menu.hidden) {
            menu.hidden = true;
            control.setAttribute('aria-expanded', 'false');
          }
        });
        fieldContainer.append(control, menu);
      } else if (field.type === 'select') {
        control = document.createElement('select');
        for (const optionValue of field.options) {
          control.add(new Option(optionValue, optionValue));
        }
      } else {
        control = document.createElement('input');
        control.type = field.type;
        if (field.type === 'number') {
          control.min = String(field.min);
          control.max = String(field.max);
          control.step = field.min === 0.5 ? '0.5' : '1';
        }
      }

      if (!isFontFamilyPicker) {
        control.className = 'form-control property-control';
        control.value = String(element[field.key]);
        control.dataset.property = field.key;
        const eventType = field.type === 'text' || field.type === 'textarea' || field.type === 'color'
          ? 'input'
          : 'change';
        control.addEventListener(eventType, () => {
          const current = findElement(selectedElementId);
          if (!current || current.id !== element.id) {
            return;
          }

          let value = control.value;
          if (field.type === 'number') {
            const numericValue = Number(value);
            if (!Number.isFinite(numericValue)) {
              return;
            }
            value = Math.max(field.min, Math.min(field.max, numericValue));
            control.value = String(value);
          }

          current[field.key] = value;
          renderCanvas();
          scheduleTemplateSave();
        });
      }

      label.appendChild(fieldContainer || control);
      propertiesFields.appendChild(label);
    }

    if (element.type === 'weather') {
      const locationButton = document.createElement('button');
      locationButton.type = 'button';
      locationButton.className = 'btn btn-secondary';
      locationButton.textContent = 'Update Location';
      locationButton.addEventListener('click', async () => {
        locationButton.disabled = true;
        try { await updateWeatherLocation(); showStatus('Weather location updated.'); }
        catch (error) { showError(error.message || 'Could not update weather location.'); }
        finally { locationButton.disabled = false; }
      });
      propertiesFields.appendChild(locationButton);
    }

    if (element.type === 'icon') {
      const changeButton = document.createElement('button');
      changeButton.type = 'button';
      changeButton.className = 'btn btn-secondary';
      changeButton.textContent = 'Change Icon';
      changeButton.addEventListener('click', () => openIconPicker(element.id, changeButton));
      propertiesFields.appendChild(changeButton);
    }
  }

  function getBrowserWeatherLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('This browser does not support location detection.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
        error => reject(new Error(error.code === 1
          ? 'Location permission was denied. Allow location access for Homebridge Config UI and try again.'
          : error.code === 2
            ? 'The browser could not determine this computer’s location.'
            : 'Location detection timed out. Try again.')),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 15 * 60 * 1000 },
      );
    });
  }

  async function updateWeatherLocation() {
    const location = await getBrowserWeatherLocation();
    await window.homebridge.request('/save-weather-location', location);
  }

  async function ensureWeatherLocation() {
    const saved = await window.homebridge.request('/load-weather-location', {});
    if (!saved?.saved) await updateWeatherLocation();
  }

  function addElement(type, iconName, clockFormat, dateFormat) {
    const template = currentTemplate();
    if (!template) {
      return;
    }

    let element;
    if (type === 'text') {
      element = {
        id: createId(),
        type: 'text',
        x: 160,
        y: 180,
        text: 'New text',
        fontFamily: 'Arial, sans-serif',
        fontSize: 64,
        fontWeight: 'bold',
        color: '#ffffff',
        align: 'start',
      };
    } else if (type === 'icon') {
      element = {
        id: createId(),
        type: 'icon',
        x: 160,
        y: 160,
        name: iconName || 'house',
        size: 96,
        color: '#ffffff',
        strokeWidth: 2,
      };
    } else if (type === 'weather') {
      element = { id: createId(), type: 'weather', x: 160, y: 180, width: 520, height: 260,
        unit: 'fahrenheit', color: '#ffffff', background: '#26364a', fontFamily: 'Arial, sans-serif' };
    } else if (type === 'clock') {
      element = { id: createId(), type: 'clock', x: 160, y: 180,
        format: clockFormat === '24h' ? '24h' : '12h', fontFamily: 'Arial, sans-serif',
        fontSize: 72, fontWeight: 'bold', color: '#ffffff', align: 'start' };
    } else if (type === 'date') {
      element = { id: createId(), type: 'date', x: 160, y: 180,
        format: ['long', 'short', 'numeric', 'weekday'].includes(dateFormat) ? dateFormat : 'long',
        fontFamily: 'Arial, sans-serif', fontSize: 48, fontWeight: 'bold',
        color: '#ffffff', align: 'start' };
    } else if (type === 'circle') {
      element = {
        id: createId(),
        type: 'circle',
        x: 360,
        y: 360,
        radius: 90,
        fill: '#26364a',
        stroke: '#9fc5e8',
        strokeWidth: 3,
      };
    } else if (type === 'rectangle') {
      element = {
        id: createId(),
        type: 'rectangle',
        x: 160,
        y: 220,
        width: 420,
        height: 240,
        fill: '#26364a',
        stroke: '#9fc5e8',
        strokeWidth: 3,
        radius: 16,
      };
    } else {
      element = {
        id: createId(),
        type: 'line',
        x1: 160,
        y1: 220,
        x2: 620,
        y2: 420,
        color: '#ffffff',
        strokeWidth: 6,
      };
    }

    element.visible = true;
    template.elements.push(element);
    selectedElementId = element.id;
    renderCanvas();
    renderProperties();
    scheduleTemplateSave();
    showStatus(`Added ${type}. Drag to move; drag the handle to resize.`);
  }

  function renderIconGallery() {
    const search = iconSearchInput.value.trim().toLowerCase();
    const category = iconCategorySelect.value;
    const matches = iconDefinitions.filter(icon =>
      (!category || icon.category === category)
      && (!search || `${icon.label} ${icon.name} ${icon.keywords} ${icon.category}`.toLowerCase().includes(search))
    );
    iconGallery.replaceChildren();
    if (matches.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'icon-gallery-empty';
      empty.textContent = 'No matching icons found.';
      iconGallery.appendChild(empty);
      return;
    }
    for (const icon of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-gallery-item';
      button.title = icon.label;
      const preview = createElement('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
      preview.innerHTML = icon.body;
      const label = document.createElement('span');
      label.textContent = icon.label;
      button.append(preview, label);
      button.addEventListener('click', () => {
        if (iconPickerTargetId) {
          const element = findElement(iconPickerTargetId);
          if (element?.type === 'icon') {
            element.name = icon.name;
            selectedElementId = element.id;
            renderCanvas();
            renderProperties();
            scheduleTemplateSave();
            showStatus(`Changed icon to ${icon.label}.`);
          }
        } else {
          addElement('icon', icon.name);
        }
        iconPickerDialog.close();
        iconPickerTargetId = null;
      });
      iconGallery.appendChild(button);
    }
  }

  async function loadIconCatalog() {
    const response = await fetch('icons.json');
    if (!response.ok) throw new Error('Could not load the bundled icon collection.');
    const icons = await response.json();
    if (!Array.isArray(icons) || icons.length === 0) throw new Error('The bundled icon collection is empty.');
    iconDefinitions = icons.filter(icon => typeof icon.name === 'string'
      && typeof icon.label === 'string' && typeof icon.category === 'string'
      && typeof icon.body === 'string' && ['<path', '<circle', '<line', '<polyline', '<polygon', '<rect', '<ellipse'].some(tag => icon.body.includes(tag)));
    const categories = [...new Set(iconDefinitions.map(icon => icon.category))].sort();
    for (const category of categories) iconCategorySelect.add(new Option(category, category));
    renderIconGallery();
    addIconButton.disabled = iconDefinitions.length === 0 || !activeCameraId;
  }

  function positionDialogNearRect(dialog, anchorRect) {
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft || 0;
    const viewportTop = viewport?.offsetTop || 0;
    const viewportWidth = viewport?.width || document.documentElement.clientWidth;
    const viewportHeight = viewport?.height || document.documentElement.clientHeight;
    const margin = 16;
    const gap = 8;

    dialog.style.left = '0';
    dialog.style.top = '0';
    dialog.style.right = 'auto';
    dialog.style.bottom = 'auto';

    const dialogRect = dialog.getBoundingClientRect();
    const minLeft = viewportLeft + margin;
    const maxLeft = viewportLeft + viewportWidth - dialogRect.width - margin;
    const left = Math.max(minLeft, Math.min(viewportLeft + anchorRect.left, maxLeft));
    const belowTop = viewportTop + anchorRect.bottom + gap;
    const aboveTop = viewportTop + anchorRect.top - dialogRect.height - gap;
    const maxTop = viewportTop + viewportHeight - dialogRect.height - margin;
    const top = belowTop + dialogRect.height <= viewportTop + viewportHeight - margin
      ? belowTop
      : aboveTop >= viewportTop + margin
        ? aboveTop
        : Math.max(viewportTop + margin, Math.min(belowTop, maxTop));

    dialog.style.left = `${left}px`;
    dialog.style.top = `${top}px`;
  }

  function openIconPicker(targetId = null, anchor = addIconButton) {
    if (iconDefinitions.length === 0) return;
    iconPickerTargetId = targetId;
    iconSearchInput.value = '';
    iconCategorySelect.value = '';
    renderIconGallery();
    iconPickerDialog.showModal();
    positionDialogNearRect(iconPickerDialog, anchor.getBoundingClientRect());
    iconSearchInput.focus();
  }

  function canvasPoint(event) {
    const matrix = canvas.getScreenCTM();
    if (!matrix) {
      return { x: 0, y: 0 };
    }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return {
      x: Math.max(0, Math.min(WIDTH, point.x)),
      y: Math.max(0, Math.min(HEIGHT, point.y)),
    };
  }

  function findElement(id) {
    return currentTemplate()?.elements.find(element => element.id === id);
  }

  function moveSelectedElement(dx, dy) {
    const element = findElement(selectedElementId);
    if (!element) return false;

    const bounds = elementBounds(element);
    const moveX = dx === 0 ? 0 : Math.max(-bounds.x, Math.min(dx, WIDTH - bounds.x - bounds.width));
    const moveY = dy === 0 ? 0 : Math.max(-bounds.y, Math.min(dy, HEIGHT - bounds.y - bounds.height));

    if (moveX === 0 && moveY === 0) return false;

    if (element.type === 'line') {
      element.x1 += moveX;
      element.x2 += moveX;
      element.y1 += moveY;
      element.y2 += moveY;
    } else {
      element.x += moveX;
      element.y += moveY;
    }

    renderCanvas();
    scheduleTemplateSave();
    return true;
  }

  function onKeyboardMove(event) {
    if (event.target instanceof HTMLElement
      && (event.target.isContentEditable
        || event.target.matches('input, textarea, select, [contenteditable="true"]'))) {
      return;
    }

    if (event.altKey || event.ctrlKey || event.metaKey || !selectedElementId) return;

    const movement = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    }[event.key];

    if (!movement) return;

    if (moveSelectedElement(...movement)) {
      event.preventDefault();
    }
  }

  function deleteElement(id) {
    const template = currentTemplate();
    if (!template) return;
    const element = findElement(id);
    if (!element) return;

    template.elements = template.elements.filter(item => item.id !== id);
    selectedElementId = null;
    dragState = null;
    renderCanvas();
    renderProperties();
    scheduleTemplateSave();
    showStatus(`Deleted ${getLayerLabel(element)}.`);
  }

  function centerDialogInViewport(dialog) {
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft || 0;
    const viewportTop = viewport?.offsetTop || 0;
    const viewportWidth = viewport?.width || document.documentElement.clientWidth;
    const viewportHeight = viewport?.height || document.documentElement.clientHeight;

    dialog.style.left = '0';
    dialog.style.top = '0';
    dialog.style.right = 'auto';
    dialog.style.bottom = 'auto';

    const dialogRect = dialog.getBoundingClientRect();
    const margin = 16;
    const left = viewportLeft + Math.max(margin, (viewportWidth - dialogRect.width) / 2);
    const top = viewportTop + Math.max(margin, (viewportHeight - dialogRect.height) / 2);

    dialog.style.left = `${left}px`;
    dialog.style.top = `${top}px`;
  }

  function openTextEditor(element, anchorRect) {
    selectedElementId = element.id;
    textEditorInput.value = element.text;
    renderCanvas();
    textEditorDialog.showModal();
    positionDialogNearRect(textEditorDialog, anchorRect);
    textEditorInput.focus();
    textEditorInput.select();
  }


  function onPointerDown(event) {
    if (!activeCameraId) {
      return;
    }

    const target = event.target;
    const elementNode = target.closest?.('[data-element-id]');
    const clickedElementId = elementNode?.dataset.elementId || target.dataset.elementId || null;
    const clickedElement = clickedElementId ? findElement(clickedElementId) : null;

    // Track consecutive presses on the same text element. Selection rendering
    // replaces SVG nodes, so native dblclick targeting is not reliable here.
    if (clickedElement?.type === 'text') {
      const now = Date.now();
      const isDoubleClick = lastTextPointerDown?.elementId === clickedElementId
        && now - lastTextPointerDown.time <= 500;
      lastTextPointerDown = { elementId: clickedElementId, time: now };

      if (isDoubleClick) {
        lastTextPointerDown = null;
        dragState = null;
        event.preventDefault();
        openTextEditor(clickedElement, elementNode.getBoundingClientRect());
        return;
      }
    } else {
      lastTextPointerDown = null;
    }

    const point = canvasPoint(event);
    const isResize = target.dataset.role === 'resize' || Boolean(target.closest?.('[data-role="resize"]'));
    const elementId = isResize
      ? selectedElementId
      : clickedElementId;

    if (!elementId) {
      selectedElementId = null;
      renderCanvas();
      renderProperties();
      showStatus('No element selected.');
      return;
    }

    const element = findElement(elementId);
    if (!element) {
      return;
    }

    selectedElementId = elementId;
    renderProperties();
    dragState = {
      elementId,
      mode: isResize ? 'resize' : 'move',
      startX: point.x,
      startY: point.y,
      original: { ...element },
    };
    renderCanvas();
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onPointerMove(event) {
    if (!dragState) {
      return;
    }

    const element = findElement(dragState.elementId);
    if (!element) {
      return;
    }

    const point = canvasPoint(event);
    const dx = point.x - dragState.startX;
    const dy = point.y - dragState.startY;
    const original = dragState.original;

    if (dragState.mode === 'move') {
      if (element.type === 'line') {
        element.x1 = original.x1 + dx;
        element.y1 = original.y1 + dy;
        element.x2 = original.x2 + dx;
        element.y2 = original.y2 + dy;
      } else {
        element.x = Math.max(0, Math.min(WIDTH, original.x + dx));
        element.y = Math.max(0, Math.min(HEIGHT, original.y + dy));
      }
    } else if (element.type === 'circle') {
      element.radius = Math.max(1, Math.min(960, original.radius + Math.max(dx, dy)));
    } else if (element.type === 'rectangle') {
      element.width = Math.max(20, Math.min(WIDTH - element.x, original.width + dx));
      element.height = Math.max(20, Math.min(HEIGHT - element.y, original.height + dy));
    } else if (element.type === 'text' || element.type === 'clock' || element.type === 'date') {
      element.fontSize = Math.max(12, Math.min(240, original.fontSize + dy));
    } else if (element.type === 'weather') {
      element.width = Math.max(300, Math.min(WIDTH - element.x, original.width + dx));
      element.height = Math.max(180, Math.min(HEIGHT - element.y, original.height + dy));
    } else if (element.type === 'icon') {
      element.size = Math.max(16, Math.min(240, original.size + Math.max(dx, dy)));
    } else if (element.type === 'line') {
      element.x2 = Math.max(0, Math.min(WIDTH, original.x2 + dx));
      element.y2 = Math.max(0, Math.min(HEIGHT, original.y2 + dy));
    }

    dragState.moved = true;
    renderCanvas();
  }

  function onPointerUp(event) {
    if (!dragState) {
      return;
    }
    const moved = dragState.moved === true;
    dragState = null;
    if (moved) scheduleTemplateSave();
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  }


  function renderVariables() {
    variablesList.replaceChildren();
    const variables = cameraVariables.get(activeCameraId);
    if (!activeCameraId || !variables) {
      const empty = document.createElement('p');
      empty.className = 'variables-empty';
      empty.textContent = 'Select a camera to load its variables.';
      variablesList.appendChild(empty);
      return;
    }

    const names = Object.keys(variables).sort((a, b) => a.localeCompare(b));
    if (names.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'variables-empty';
      empty.textContent = 'No variables yet. Add a variable to use placeholders in your dashboard text.';
      variablesList.appendChild(empty);
      return;
    }

    for (const originalName of names) {
      const value = variables[originalName];
      const row = document.createElement('div');
      row.className = 'variable-row';

      const nameInput = document.createElement('input');
      nameInput.className = 'form-control variable-name-control';
      nameInput.type = 'text';
      nameInput.maxLength = 64;
      nameInput.value = originalName;
      nameInput.setAttribute('aria-label', `Name for ${originalName}`);

      const typeSelect = document.createElement('select');
      typeSelect.className = 'form-control variable-type-control';
      typeSelect.setAttribute('aria-label', `Type for ${originalName}`);
      for (const type of ['string', 'number', 'boolean']) {
        const option = new Option(type[0].toUpperCase() + type.slice(1), type);
        typeSelect.add(option);
      }
      typeSelect.value = typeof value;

      const valueInput = document.createElement('input');
      valueInput.className = 'form-control variable-value-control';
      valueInput.type = 'text';
      valueInput.maxLength = 4096;
      valueInput.value = String(value);
      valueInput.setAttribute('aria-label', `Value for ${originalName}`);

      const saveButton = document.createElement('button');
      saveButton.className = 'btn btn-secondary';
      saveButton.type = 'button';
      saveButton.textContent = 'Save';

      const deleteButton = document.createElement('button');
      deleteButton.className = 'btn btn-secondary';
      deleteButton.type = 'button';
      deleteButton.textContent = 'Delete';

      typeSelect.addEventListener('change', () => {
        valueInput.value = typeSelect.value === 'boolean'
          ? 'false'
          : typeSelect.value === 'number' ? '0' : '';
      });

      saveButton.addEventListener('click', async () => {
        const nextName = nameInput.value.trim();
        if (!/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/.test(nextName)
          || ['__proto__', 'constructor', 'prototype'].includes(nextName)) {
          showError('Variable names must start with a letter or underscore and contain only letters, numbers, dots, underscores, or hyphens.');
          nameInput.focus();
          return;
        }
        if (nextName !== originalName && Object.hasOwn(variables, nextName)) {
          showError(`Variable "${nextName}" already exists.`);
          nameInput.focus();
          return;
        }

        let nextValue;
        if (typeSelect.value === 'number') {
          nextValue = Number(valueInput.value);
          if (!valueInput.value.trim() || !Number.isFinite(nextValue)) {
            showError('Enter a valid finite number.');
            valueInput.focus();
            return;
          }
        } else if (typeSelect.value === 'boolean') {
          if (!['true', 'false'].includes(valueInput.value.trim().toLowerCase())) {
            showError('Boolean values must be true or false.');
            valueInput.focus();
            return;
          }
          nextValue = valueInput.value.trim().toLowerCase() === 'true';
        } else {
          nextValue = valueInput.value;
        }

        const nextVariables = {};
        for (const [name, existingValue] of Object.entries(variables)) {
          if (name !== originalName) nextVariables[name] = existingValue;
        }
        nextVariables[nextName] = nextValue;
        saveButton.disabled = true;
        try {
          const response = await window.homebridge.request('/save-variables', {
            cameraId: activeCameraId,
            variables: nextVariables,
          });
          cameraVariables.set(activeCameraId, response.variables || nextVariables);
          renderVariables();
          showStatus(`Saved variable "${nextName}" for ${activeCameraId}.`);
        } catch (error) {
          showError(`Could not save variable: ${error.message || 'Unknown error'}`);
          saveButton.disabled = false;
        }
      });

      deleteButton.addEventListener('click', () => {
        pendingVariableDelete = {
          cameraId: activeCameraId,
          name: originalName,
        };
        deleteVariableName.textContent = originalName;
        deleteVariableDialog.showModal();

        const panelRect = document.getElementById('variables-panel').getBoundingClientRect();
        const dialogRect = deleteVariableDialog.getBoundingClientRect();
        const margin = 12;
        const left = Math.max(margin, Math.min(
          panelRect.left + (panelRect.width - dialogRect.width) / 2,
          window.innerWidth - dialogRect.width - margin,
        ));
        const top = Math.max(margin, Math.min(
          panelRect.top + 42,
          window.innerHeight - dialogRect.height - margin,
        ));
        deleteVariableDialog.style.left = `${left}px`;
        deleteVariableDialog.style.top = `${top}px`;
      });

      row.append(nameInput, typeSelect, valueInput, saveButton, deleteButton);
      variablesList.appendChild(row);
    }
  }

  async function loadVariables(cameraId) {
    if (!cameraId || !window.homebridge || typeof window.homebridge.request !== 'function') {
      cameraVariables.delete(cameraId);
      renderVariables();
      return;
    }

    addVariableButton.disabled = true;
    try {
      const response = await window.homebridge.request('/load-variables', { cameraId });
      if (activeCameraId !== cameraId) return;
      cameraVariables.set(cameraId, response.variables || {});
      renderVariables();
    } catch (error) {
      if (activeCameraId === cameraId) {
        variablesList.replaceChildren();
        const message = document.createElement('p');
        message.className = 'variables-empty';
        message.textContent = `Could not load variables: ${error.message || 'Unknown error'}`;
        variablesList.appendChild(message);
      }
    } finally {
      if (activeCameraId === cameraId) addVariableButton.disabled = false;
    }
  }

  function openVariableEditor() {
    variableEditorForm.reset();
    variableTypeSelect.value = 'string';
    variableValueInput.value = '';
    variableEditorDialog.showModal();

    const panelRect = document.getElementById('variables-panel').getBoundingClientRect();
    const dialogRect = variableEditorDialog.getBoundingClientRect();
    const margin = 12;
    const left = Math.max(margin, Math.min(
      panelRect.left + (panelRect.width - dialogRect.width) / 2,
      window.innerWidth - dialogRect.width - margin,
    ));
    const top = Math.max(margin, Math.min(
      panelRect.top + 42,
      window.innerHeight - dialogRect.height - margin,
    ));
    variableEditorDialog.style.left = `${left}px`;
    variableEditorDialog.style.top = `${top}px`;

    variableNameInput.focus();
  }

  async function addVariable(name, type, rawValue) {
    const variableName = name.trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/.test(variableName)
      || ['__proto__', 'constructor', 'prototype'].includes(variableName)) {
      throw new Error('Variable names must start with a letter or underscore and contain only letters, numbers, dots, underscores, or hyphens.');
    }

    const variables = cameraVariables.get(activeCameraId) || {};
    if (Object.hasOwn(variables, variableName)) {
      throw new Error(`Variable "${variableName}" already exists.`);
    }

    let value;
    if (type === 'number') {
      value = Number(rawValue);
      if (!rawValue.trim() || !Number.isFinite(value)) throw new Error('Enter a valid finite number.');
    } else if (type === 'boolean') {
      if (!['true', 'false'].includes(rawValue.trim().toLowerCase())) {
        throw new Error('Boolean values must be true or false.');
      }
      value = rawValue.trim().toLowerCase() === 'true';
    } else {
      value = rawValue;
    }

    const nextVariables = { ...variables, [variableName]: value };
    const response = await window.homebridge.request('/save-variables', {
      cameraId: activeCameraId,
      variables: nextVariables,
    });
    cameraVariables.set(activeCameraId, response.variables || nextVariables);
    renderVariables();
    showStatus(`Added variable "${variableName}" to ${activeCameraId}.`);
  }

  async function loadTemplate(cameraId = activeCameraId) {
    if (loadedCameraIds.has(cameraId)) return true;
    if (!cameraId || !window.homebridge || typeof window.homebridge.request !== 'function') {
      showError('Template storage is unavailable.');
      return false;
    }
    try {
      const response = await window.homebridge.request('/load-template', { cameraId });
      if (activeCameraId !== cameraId) return false;
      loadedCameraIds.add(cameraId);
      if (response?.template) {
        templates.set(cameraId, response.template);
        selectedElementId = null;
        renderCanvas();
        renderProperties();
        showStatus(`Loaded saved template for ${cameraId}.`);
      } else {
        showStatus(`No saved template exists for ${cameraId}. Add elements to begin.`);
      }
      return true;
    } catch (error) {
      if (activeCameraId === cameraId) {
        showError(`Could not load the saved template: ${error.message || 'Unknown error'}`);
      }
      return false;
    }
  }

  function selectCamera(cameraId) {
    const previousCameraId = activeCameraId;
    if (previousCameraId && previousCameraId !== cameraId) {
      void flushTemplateSave(previousCameraId);
    }
    activeCameraId = cameraId;
    selectedElementId = null;
    renderProperties();

    if (!cameraId) {
      activeCameraLabel.textContent = 'No camera selected';
      addTextButton.disabled = true;
      addClockButton.disabled = true;
      addDateButton.disabled = true;
      addWeatherButton.disabled = true;
      dateFormatButtons.forEach(button => { button.disabled = true; });
      clockFormatButtons.forEach(button => { button.disabled = true; });
      addIconButton.disabled = true;
      addRectangleButton.disabled = true;
      addCircleButton.disabled = true;
      addLineButton.disabled = true;
      addVariableButton.disabled = true;
      cameraVariables.delete('');
      renderVariables();
      renderCanvas();
      showStatus('No camera is selected.');
      return;
    }

    if (!templates.has(cameraId)) {
      templates.set(cameraId, {
        background: '#18212f',
        elements: [],
      });
    }

    activeCameraLabel.textContent = cameraId;
    addVariableButton.disabled = false;
    renderVariables();
    loadVariables(cameraId);
    addTextButton.disabled = true;
    addClockButton.disabled = true;
    addDateButton.disabled = true;
    addWeatherButton.disabled = true;
    clockFormatButtons.forEach(button => { button.disabled = true; });
    addIconButton.disabled = true;
    addRectangleButton.disabled = true;
    addCircleButton.disabled = true;
    addLineButton.disabled = true;
    renderCanvas();
    showStatus(`Selected ${cameraId}. Loading its saved template.`);
    loadTemplate(cameraId).then(loaded => {
      if (activeCameraId !== cameraId) return;
      addTextButton.disabled = !loaded;
      addClockButton.disabled = !loaded;
      addDateButton.disabled = !loaded;
      addWeatherButton.disabled = !loaded;
      dateFormatButtons.forEach(button => { button.disabled = !loaded; });
      clockFormatButtons.forEach(button => { button.disabled = !loaded; });
      addIconButton.disabled = !loaded || iconDefinitions.length === 0;
      addRectangleButton.disabled = !loaded;
      addCircleButton.disabled = !loaded;
      addLineButton.disabled = !loaded;
    });
  }

  async function loadSystemFonts() {
    if (fontListLoaded) return;
    if (!fontListPromise) {
      fontListPromise = (async () => {
        if (window.isSecureContext && typeof window.queryLocalFonts === 'function') {
          try {
            const fonts = await window.queryLocalFonts();
            availableFonts = [...new Set(fonts
              .map(font => font.family)
              .filter(font => typeof font === 'string' && font.trim()))]
              .sort((a, b) => a.localeCompare(b));
            if (availableFonts.length > 0) {
              fontListLoaded = true;
              return;
            }
          } catch {
            // Fall back when the browser does not support or allow local font access.
          }
        }

        availableFonts = COMMON_FONT_FAMILIES;
        fontListUsesFallback = true;
        fontListLoaded = true;
      })();
    }
    await fontListPromise;
  }

  async function initializeEditor() {
    try {
      await loadIconCatalog();
    } catch (error) {
      showError(error.message || 'Could not load dashboard icons.');
      addIconButton.disabled = true;
    }

    if (!window.homebridge || typeof window.homebridge.getPluginConfig !== 'function') {
      cameraSelect.replaceChildren(new Option('Homebridge UI API unavailable', ''));
      showError('Unable to load camera configuration from Homebridge.');
      return;
    }

    try {
      pluginConfigBlocks = await window.homebridge.getPluginConfig();
      const platformConfig = pluginConfigBlocks.find(block => block.platform === 'DashboardCamera');
      const cameraIds = getCameraIds(platformConfig);
      loadApiSettings(platformConfig);
      renderCameraSelector(cameraIds, cameraIds[0]);
      addCameraButton.disabled = false;
      showStatus(cameraIds.length === 0
        ? 'No cameras configured. Use Add Camera to create one.'
        : `Selected ${cameraIds[0]}.`);
    } catch (error) {
      cameraSelect.replaceChildren(new Option('Unable to load cameras', ''));
      cameraSelect.disabled = true;
      showError('Could not read the plugin configuration. Close and reopen this settings panel to try again.');
      console.error('[DashboardCamera] Failed to load plugin configuration:', error);
    }
  }

  cameraSelect.addEventListener('change', () => selectCamera(cameraSelect.value));

  addVariableButton.addEventListener('click', openVariableEditor);
  cancelVariableEditButton.addEventListener('click', () => variableEditorDialog.close());
  cancelDeleteVariableButton.addEventListener('click', () => {
    pendingVariableDelete = null;
    deleteVariableDialog.close();
  });
  deleteVariableForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!pendingVariableDelete) return;

    const { cameraId, name } = pendingVariableDelete;
    const variables = cameraVariables.get(cameraId) || {};
    const nextVariables = { ...variables };
    delete nextVariables[name];
    const submitButton = deleteVariableForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;

    try {
      await window.homebridge.request('/save-variables', {
        cameraId,
        variables: nextVariables,
      });
      cameraVariables.set(cameraId, nextVariables);
      pendingVariableDelete = null;
      deleteVariableDialog.close();
      if (activeCameraId === cameraId) renderVariables();
      showStatus(`Deleted variable "${name}" from ${cameraId}.`);
    } catch (error) {
      showError(`Could not delete variable: ${error.message || 'Unknown error'}`);
    } finally {
      submitButton.disabled = false;
    }
  });
  variableTypeSelect.addEventListener('change', () => {
    variableValueInput.value = variableTypeSelect.value === 'boolean'
      ? 'false'
      : variableTypeSelect.value === 'number' ? '0' : '';
  });
  variableEditorForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submitButton = variableEditorForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      await addVariable(variableNameInput.value, variableTypeSelect.value, variableValueInput.value);
      variableEditorDialog.close();
    } catch (error) {
      showError(`Could not add variable: ${error.message || 'Unknown error'}`);
    } finally {
      submitButton.disabled = false;
    }
  });

  generateApiTokenButton.addEventListener('click', () => {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    apiTokenInput.value = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    showStatus('Generated a new 256-bit API bearer token. Save API Settings to apply it.');
  });

  saveApiSettingsButton.addEventListener('click', async () => {
    saveApiSettingsButton.disabled = true;
    try {
      await saveApiSettings();
    } catch (error) {
      showError(`Could not save API settings: ${error.message || 'Unknown error'}`);
    } finally {
      saveApiSettingsButton.disabled = false;
    }
  });

  addCameraButton.addEventListener('click', () => {
    addCameraInput.value = '';
    addCameraDialog.showModal();
    addCameraInput.focus();
  });

  addCameraForm.addEventListener('submit', async event => {
    event.preventDefault();
    addCameraButton.disabled = true;
    try {
      await addCamera(addCameraInput.value);
      addCameraDialog.close();
    } catch (error) {
      showError(`Could not add camera: ${error.message || 'Unknown error'}`);
    } finally {
      addCameraButton.disabled = false;
    }
  });

  cancelAddCameraButton.addEventListener('click', () => addCameraDialog.close());

  deleteCameraButton.addEventListener('click', () => {
    if (!activeCameraId) {
      return;
    }
    deleteCameraName.textContent = activeCameraId;
    deleteCameraDialog.showModal();
  });

  cancelDeleteCameraButton.addEventListener('click', () => deleteCameraDialog.close());

  deleteCameraDialog.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    deleteCameraButton.disabled = true;
    try {
      await deleteCamera();
      deleteCameraDialog.close();
    } catch (error) {
      showError(`Could not delete camera: ${error.message || 'Unknown error'}`);
      deleteCameraButton.disabled = false;
    }
  });

  textEditorForm.addEventListener('submit', event => {
    event.preventDefault();
    const element = findElement(selectedElementId);
    if (!element || element.type !== 'text') {
      textEditorDialog.close();
      return;
    }

    element.text = textEditorInput.value;
    textEditorDialog.close();
    renderCanvas();
    renderProperties();
    scheduleTemplateSave();
    showStatus('Text updated.');
  });

  cancelTextEditButton.addEventListener('click', () => textEditorDialog.close());
  addTextButton.addEventListener('click', () => addElement('text'));
  addClockButton.addEventListener('click', () => {
    if (addClockButton.disabled) return;
    const isOpen = !clockFormatMenu.hidden;
    clockFormatMenu.hidden = isOpen;
    addClockButton.setAttribute('aria-expanded', String(!isOpen));
  });
  clockFormatButtons.forEach(button => {
    button.addEventListener('click', () => {
      const format = button.dataset.clockFormat;
      if (format !== '12h' && format !== '24h') return;
      addElement('clock', undefined, format);
      clockFormatMenu.hidden = true;
      addClockButton.setAttribute('aria-expanded', 'false');
    });
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.clock-dropdown')) {
      clockFormatMenu.hidden = true;
      addClockButton.setAttribute('aria-expanded', 'false');
      dateFormatMenu.hidden = true;
      addDateButton.setAttribute('aria-expanded', 'false');
    }
    if (!event.target.closest('.font-family-picker')) {
      document.querySelectorAll('.font-family-menu:not([hidden])').forEach(menu => {
        menu.hidden = true;
        menu.parentElement.querySelector('.font-family-trigger')?.setAttribute('aria-expanded', 'false');
      });
    }
  });
  addDateButton.addEventListener('click', () => {
    if (addDateButton.disabled) return;
    const isOpen = !dateFormatMenu.hidden;
    dateFormatMenu.hidden = isOpen;
    addDateButton.setAttribute('aria-expanded', String(!isOpen));
  });
  dateFormatButtons.forEach(button => {
    button.addEventListener('click', () => {
      const format = button.dataset.dateFormat;
      if (!['long', 'short', 'numeric', 'weekday'].includes(format)) return;
      addElement('date', undefined, undefined, format);
      dateFormatMenu.hidden = true;
      addDateButton.setAttribute('aria-expanded', 'false');
    });
  });
  addWeatherButton.addEventListener('click', async () => {
    if (addWeatherButton.disabled) return;
    addWeatherButton.disabled = true;
    try {
      await ensureWeatherLocation();
      addElement('weather');
    } catch (error) {
      showError(error.message || 'Weather location could not be determined.');
      addElement('weather');
    } finally {
      addWeatherButton.disabled = false;
    }
  });
  addIconButton.addEventListener('click', () => openIconPicker());
  iconSearchInput.addEventListener('input', renderIconGallery);
  iconCategorySelect.addEventListener('change', renderIconGallery);
  cancelIconPickerButton.addEventListener('click', () => {
    iconPickerDialog.close();
    iconPickerTargetId = null;
  });
  addRectangleButton.addEventListener('click', () => addElement('rectangle'));
  addCircleButton.addEventListener('click', () => addElement('circle'));
  addLineButton.addEventListener('click', () => addElement('line'));
  window.addEventListener('pagehide', flushPendingTemplateSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingTemplateSaves();
  });
  document.addEventListener('keydown', onKeyboardMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  initializeEditor();
})();
