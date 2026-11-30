import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import { DashboardCameraAccessory } from './camera-accessory.js';

export const PLUGIN_NAME = 'homebridge-dashboard-camera';
export const PLATFORM_NAME = 'DashboardCamera';

interface DashboardCameraConfig extends PlatformConfig {
  cameraId?: string;
  cameraName?: string;
}

export class DashboardCameraPlatform implements DynamicPlatformPlugin {
  private readonly cachedAccessories = new Map<string, PlatformAccessory>();

  constructor(
    private readonly log: Logging,
    private readonly config: DashboardCameraConfig,
    private readonly api: API,
  ) {
    this.api.on('didFinishLaunching', () => {
      this.startCamera();
    });
  }

  configureAccessory(accessory: PlatformAccessory): void {
    const cameraId = accessory.context.cameraId as string | undefined;
    if (cameraId) {
      this.cachedAccessories.set(cameraId, accessory);
      this.log.debug('Restored cached camera accessory:', accessory.displayName);
    }
  }

  private startCamera(): void {
    const cameraId = this.config.cameraId?.trim() || 'dashboard-camera';
    const cameraName = this.config.cameraName?.trim() || 'Dashboard Camera';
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
}
