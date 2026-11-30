import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import { DashboardCameraAccessory } from './camera-accessory.js';

export const PLUGIN_NAME = 'homebridge-dashboard-camera';
export const PLATFORM_NAME = 'DashboardCamera';

interface CameraConfig {
  cameraId?: string;
  cameraName?: string;
}

interface DashboardCameraConfig extends PlatformConfig {
  cameras?: CameraConfig[];
  // Retained for backward compatibility with existing single-camera configurations.
  cameraId?: string;
  cameraName?: string;
}

const CAMERA_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export class DashboardCameraPlatform implements DynamicPlatformPlugin {
  private readonly cachedAccessories = new Map<string, PlatformAccessory>();

  constructor(
    private readonly log: Logging,
    private readonly config: DashboardCameraConfig,
    private readonly api: API,
  ) {
    this.api.on('didFinishLaunching', () => {
      this.startCameras();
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
      cameraName: this.config.cameraName,
    }];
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

      const cameraName = cameraConfig.cameraName?.trim() || cameraId;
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
