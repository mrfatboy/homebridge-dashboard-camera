(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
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
  const addLineButton = document.getElementById('add-line');
  const textEditorDialog = document.getElementById('text-editor-dialog');
  const textEditorInput = document.getElementById('text-editor-input');
  const textEditorForm = document.getElementById('text-editor-form');
  const cancelTextEditButton = document.getElementById('cancel-text-edit');
  const propertiesEmpty = document.getElementById('properties-empty');
  const propertiesFields = document.getElementById('properties-fields');
  const layersList = document.getElementById('layers-list');
  const saveTemplateButton = document.getElementById('save-template');
  const loadTemplateButton = document.getElementById('load-template');

  const templates = new Map();
  const loadedCameraIds = new Set();
  let activeCameraId = '';
  let pluginConfigBlocks = [];
  let selectedElementId = null;
  let dragState = null;
  let lastTextPointerDown = null;
  let nextElementNumber = 1;

  function showStatus(message) {
    editorStatus.textContent = message;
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
    if (element.type === 'rectangle') {
      return {
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
      };
    }

    if (element.type === 'text') {
      const width = Math.max(element.fontSize * 2, element.text.length * element.fontSize * 0.62);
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

    if (element.type === 'text') {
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
      node.textContent = element.text;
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
    if (element.type === 'line') {
      const endpoint = createElement('circle', {
        cx: element.x2,
        cy: element.y2,
        r: 17,
        class: 'resize-handle',
        'data-role': 'resize',
      });
      canvas.appendChild(endpoint);
      return;
    }

    const bounds = elementBounds(element);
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
      return text ? `Text: ${text.slice(0, 32)}${text.length > 32 ? '…' : ''}` : 'Text';
    }
    return element.type === 'rectangle' ? 'Rectangle' : 'Line';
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
          { key: 'fontFamily', label: 'Font family', type: 'text' },
          { key: 'fontSize', label: 'Font size', type: 'number', min: 12, max: 240 },
          { key: 'fontWeight', label: 'Font weight', type: 'select', options: ['normal', 'bold'] },
          { key: 'color', label: 'Text color', type: 'color' },
          { key: 'align', label: 'Alignment', type: 'select', options: ['start', 'middle', 'end'] },
        ]
      : element.type === 'rectangle'
        ? [
            { key: 'fill', label: 'Fill color', type: 'color' },
            { key: 'stroke', label: 'Border color', type: 'color' },
            { key: 'strokeWidth', label: 'Border width', type: 'number', min: 0, max: 30 },
            { key: 'radius', label: 'Corner radius', type: 'number', min: 0, max: 100 },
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
      if (field.type === 'textarea') {
        control = document.createElement('textarea');
        control.rows = 3;
      } else if (field.type === 'select') {
        control = document.createElement('select');
        for (const optionValue of field.options) {
          const option = new Option(optionValue, optionValue);
          control.add(option);
        }
      } else {
        control = document.createElement('input');
        control.type = field.type;
        if (field.type === 'number') {
          control.min = String(field.min);
          control.max = String(field.max);
          control.step = '1';
        }
      }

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
      });

      label.appendChild(control);
      propertiesFields.appendChild(label);
    }
  }

  function addElement(type) {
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
    showStatus(`Added ${type}. Drag to move; drag the handle to resize.`);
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

  function openTextEditor(element) {
    selectedElementId = element.id;
    textEditorInput.value = element.text;
    renderCanvas();
    textEditorDialog.showModal();
    textEditorInput.focus();
    textEditorInput.select();
  }


  function onPointerDown(event) {
    if (!activeCameraId) {
      return;
    }

    const target = event.target;
    const clickedElementId = target.dataset.elementId || null;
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
        openTextEditor(clickedElement);
        return;
      }
    } else {
      lastTextPointerDown = null;
    }

    const point = canvasPoint(event);
    const isResize = target.dataset.role === 'resize';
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
    } else if (element.type === 'rectangle') {
      element.width = Math.max(20, Math.min(WIDTH - element.x, original.width + dx));
      element.height = Math.max(20, Math.min(HEIGHT - element.y, original.height + dy));
    } else if (element.type === 'text') {
      element.fontSize = Math.max(12, Math.min(240, original.fontSize + dy));
    } else if (element.type === 'line') {
      element.x2 = Math.max(0, Math.min(WIDTH, original.x2 + dx));
      element.y2 = Math.max(0, Math.min(HEIGHT, original.y2 + dy));
    }

    renderCanvas();
  }

  function onPointerUp(event) {
    if (!dragState) {
      return;
    }
    dragState = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  }


  async function loadTemplate(cameraId = activeCameraId, force = false) {
    if (!force && loadedCameraIds.has(cameraId)) {
      return;
    }
    if (!cameraId || !window.homebridge || typeof window.homebridge.request !== 'function') {
      showStatus('Template storage is unavailable.');
      return;
    }

    loadTemplateButton.disabled = true;
    try {
      const response = await window.homebridge.request('/load-template', { cameraId });
      if (activeCameraId !== cameraId) {
        return;
      }

      loadedCameraIds.add(cameraId);
      if (response?.template) {
        templates.set(cameraId, response.template);
        selectedElementId = null;
        renderCanvas();
        renderProperties();
        showStatus(`Loaded saved template for ${cameraId}.`);
      } else {
        showStatus(`No saved template exists for ${cameraId}. Add elements and save when ready.`);
      }
    } catch (error) {
      if (activeCameraId === cameraId) {
        showStatus(`Could not load the saved template: ${error.message || 'Unknown error'}`);
      }
    } finally {
      if (activeCameraId === cameraId) {
        loadTemplateButton.disabled = false;
      }
    }
  }

  async function saveTemplate() {
    const template = currentTemplate();
    if (!activeCameraId || !template || !window.homebridge || typeof window.homebridge.request !== 'function') {
      showStatus('Template storage is unavailable.');
      return;
    }

    saveTemplateButton.disabled = true;
    try {
      await window.homebridge.request('/save-template', {
        cameraId: activeCameraId,
        template,
      });
      loadedCameraIds.add(activeCameraId);
      showStatus(`Saved template for ${activeCameraId}.`);
      if (window.homebridge.toast?.success) {
        window.homebridge.toast.success(`Template saved for ${activeCameraId}.`);
      }
    } catch (error) {
      showStatus(`Could not save the template: ${error.message || 'Unknown error'}`);
      if (window.homebridge.toast?.error) {
        window.homebridge.toast.error(error.message || 'Could not save the template.');
      }
    } finally {
      saveTemplateButton.disabled = !activeCameraId;
    }
  }

  function selectCamera(cameraId) {
    activeCameraId = cameraId;
    selectedElementId = null;
    renderProperties();

    if (!cameraId) {
      activeCameraLabel.textContent = 'No camera selected';
      addTextButton.disabled = true;
      addRectangleButton.disabled = true;
      addLineButton.disabled = true;
      saveTemplateButton.disabled = true;
      loadTemplateButton.disabled = true;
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
    addTextButton.disabled = false;
    addRectangleButton.disabled = false;
    addLineButton.disabled = false;
    saveTemplateButton.disabled = false;
    loadTemplateButton.disabled = false;
    renderCanvas();
    showStatus(`Selected ${cameraId}. Loading its saved template.`);
    loadTemplate(cameraId);
  }

  async function initializeEditor() {
    if (!window.homebridge || typeof window.homebridge.getPluginConfig !== 'function') {
      cameraSelect.replaceChildren(new Option('Homebridge UI API unavailable', ''));
      showStatus('Unable to load camera configuration from Homebridge.');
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
      showStatus('Could not read the plugin configuration. Close and reopen this settings panel to try again.');
      console.error('[DashboardCamera] Failed to load plugin configuration:', error);
    }
  }

  cameraSelect.addEventListener('change', () => selectCamera(cameraSelect.value));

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
      showStatus(`Could not save API settings: ${error.message || 'Unknown error'}`);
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
      showStatus(`Could not add camera: ${error.message || 'Unknown error'}`);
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
      showStatus(`Could not delete camera: ${error.message || 'Unknown error'}`);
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
    showStatus('Text updated.');
  });

  cancelTextEditButton.addEventListener('click', () => textEditorDialog.close());
  addTextButton.addEventListener('click', () => addElement('text'));
  addRectangleButton.addEventListener('click', () => addElement('rectangle'));
  addLineButton.addEventListener('click', () => addElement('line'));
  saveTemplateButton.addEventListener('click', saveTemplate);
  loadTemplateButton.addEventListener('click', () => loadTemplate(activeCameraId, true));
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  initializeEditor();
})();
