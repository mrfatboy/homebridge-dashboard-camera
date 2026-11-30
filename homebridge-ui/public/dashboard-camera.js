(() => {
  const cameraSelect = document.getElementById('camera-select');
  const editorStatus = document.getElementById('editor-status');
  const activeCameraLabel = document.getElementById('active-camera-label');
  const canvasTitle = document.getElementById('canvas-title');
  const canvasSubtitle = document.getElementById('canvas-subtitle');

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

  function selectCamera(cameraId) {
    if (!cameraId) {
      activeCameraLabel.textContent = 'No camera selected';
      canvasTitle.textContent = 'Your dashboard canvas';
      canvasSubtitle.textContent = 'Select a camera to prepare its template workspace.';
      showStatus('No camera is selected.');
      return;
    }

    activeCameraLabel.textContent = cameraId;
    canvasTitle.textContent = cameraId;
    canvasSubtitle.textContent = 'This camera has its own template workspace.';
    showStatus(`Selected camera: ${cameraId} · Template editing tools are coming next.`);
  }

  async function initializeEditor() {
    if (!window.homebridge || typeof window.homebridge.getPluginConfig !== 'function') {
      cameraSelect.replaceChildren(new Option('Homebridge UI API unavailable', ''));
      showStatus('Unable to load camera configuration from Homebridge.');
      return;
    }

    try {
      const configBlocks = await window.homebridge.getPluginConfig();
      const platformConfig = configBlocks.find(block => block.platform === 'DashboardCamera');
      const cameraIds = getCameraIds(platformConfig);

      cameraSelect.replaceChildren();

      if (cameraIds.length === 0) {
        cameraSelect.add(new Option('No cameras configured', ''));
        cameraSelect.disabled = true;
        selectCamera('');
        showStatus('Add at least one camera to the DashboardCamera platform configuration.');
        return;
      }

      for (const cameraId of cameraIds) {
        cameraSelect.add(new Option(cameraId, cameraId));
      }

      cameraSelect.disabled = false;
      cameraSelect.addEventListener('change', () => selectCamera(cameraSelect.value));
      selectCamera(cameraIds[0]);
      showStatus(`Ready · ${cameraIds.length} configured camera${cameraIds.length === 1 ? '' : 's'}`);
    } catch (error) {
      cameraSelect.replaceChildren(new Option('Unable to load cameras', ''));
      cameraSelect.disabled = true;
      showStatus('Could not read the plugin configuration. Close and reopen this settings panel to try again.');
      console.error('[DashboardCamera] Failed to load plugin configuration:', error);
    }
  }

  initializeEditor();
})();
