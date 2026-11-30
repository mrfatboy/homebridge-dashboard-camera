import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import { DashboardCameraAccessory } from './camera-accessory.js';
import { DashboardCameraApiServer } from './api-server.js';
import { DashboardVariableStore } from './variable-engine.js';
import path from 'node:path';

export const PLUGIN_NAME = 'homebridge-dashboard-camera';
export const PLATFORM_NAME = 'DashboardCamera';

interface CameraConfig {
  cameraId?: string;
}

interface DashboardCameraConfig extends PlatformConfig {
  cameras?: CameraConfig[];
  // Retained for backward compatibility with existing single-camera configurations.
  cameraId?: string;
  cameraName?: string;
  api?: {
    enabled?: boolean;
    bindAddress?: string;
    port?: number;
    token?: string;
  };
}

const CAMERA_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,63}$/;

export class DashboardCameraPlatform implements DynamicPlatformPlugin {
  private readonly cachedAccessories = new Map<string, PlatformAccessory>();
  private apiServer?: DashboardCameraApiServer;

  constructor(
    private readonly log: Logging,
    private readonly config: DashboardCameraConfig,
    private readonly api: API,
  ) {
    this.api.on('didFinishLaunching', () => {
      this.startCameras();
      this.startApiServer();
    });
    this.api.on('shutdown', () => {
      this.apiServer?.stop();
    });
  }

  configureAccessory(accessory: PlatformAccessory): void {
    const cameraId = accessory.context.cameraId as string | undefined;
    if (cameraId) {
      this.cachedAccessories.set(cameraId, accessory);
      this.log.debug('Restored cached camera accessory:', accessory.displayName);
    }
  }

  private getCameraConfigs(): CameraConfig[] {
    if (Array.isArray(this.config.cameras)) {
      return this.config.cameras;
    }

    // Older configurations used cameraId and cameraName directly on the platform.
    return [{
      cameraId: this.config.cameraId,
    }];
  }

  private startApiServer(): void {
    const settings = this.config.api;
    if (settings?.enabled !== true) {
      return;
    }

    const storageDirectory = path.join(this.api.user.storagePath(), 'homebridge-dashboard-camera');
    const variableStore = new DashboardVariableStore(path.join(storageDirectory, 'variables.json'));
    this.apiServer = new DashboardCameraApiServer(
      this.log,
      {
        bindAddress: settings.bindAddress ?? '127.0.0.1',
        port: settings.port ?? 8585,
        token: settings.token ?? '',
      },
      () => {
        const ids = new Set<string>();
        for (const camera of this.getCameraConfigs()) {
          const cameraId = camera.cameraId?.trim();
          if (cameraId && CAMERA_ID_PATTERN.test(cameraId)) {
            ids.add(cameraId);
          }
        }
        return [...ids];
      },
      variableStore,
    );

    void this.apiServer.start().catch(error => {
      this.log.error('Could not start Dashboard Camera API:', error instanceof Error ? error.message : String(error));
      this.apiServer?.stop();
      this.apiServer = undefined;
    });
  }

  private startCameras(): void {
    const configuredCameraIds = new Set<string>();
    const registeredCameraIds = new Set<string>();

    for (const cameraConfig of this.getCameraConfigs()) {
      const cameraId = cameraConfig.cameraId?.trim();
      if (!cameraId || !CAMERA_ID_PATTERN.test(cameraId)) {
        this.log.error('Skipping camera with a missing or invalid Camera ID.');
        continue;
      }

      if (registeredCameraIds.has(cameraId)) {
        this.log.error('Skipping camera with duplicate Camera ID:', cameraId);
        continue;
      }

      registeredCameraIds.add(cameraId);
      configuredCameraIds.add(cameraId);

      // Camera ID is also the HomeKit accessory display name.
      const cameraName = cameraId;
      const uuid = this.api.hap.uuid.generate(`${PLUGIN_NAME}:${cameraId}`);

      let accessory = this.cachedAccessories.get(cameraId);
      if (accessory) {
        accessory.displayName = cameraName;
        accessory.context.cameraId = cameraId;
        this.api.updatePlatformAccessories([accessory]);
      } else {
        accessory = new this.api.platformAccessory(cameraName, uuid);
        accessory.context.cameraId = cameraId;
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      }

      new DashboardCameraAccessory(accessory, this.api, this.log);
      this.log.info('Dashboard camera initialized:', cameraName);
    }

    const removedAccessories = [...this.cachedAccessories.entries()]
      .filter(([cameraId]) => !configuredCameraIds.has(cameraId))
      .map(([, accessory]) => accessory);

    if (removedAccessories.length > 0) {
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, removedAccessories);
      for (const accessory of removedAccessories) {
        const cameraId = accessory.context.cameraId as string | undefined;
        if (cameraId) {
          this.cachedAccessories.delete(cameraId);
        }
        this.log.info('Unregistered removed dashboard camera:', accessory.displayName);
      }
    }
  }
}
