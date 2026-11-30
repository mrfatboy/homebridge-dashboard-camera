import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

export const PLUGIN_NAME = 'homebridge-dashboard-camera';
export const PLATFORM_NAME = 'DashboardCamera';

/**
 * Entry point for the Dashboard Camera dynamic platform.
 *
 * Camera registration and accessory setup will be added in the camera
 * foundation milestone. This initial class verifies platform loading and
 * uses Homebridge's supported dynamic-platform lifecycle.
 */
export class DashboardCameraPlatform implements DynamicPlatformPlugin {
  constructor(
    private readonly log: Logging,
    private readonly config: PlatformConfig,
    private readonly api: API,
  ) {
    this.api.on('didFinishLaunching', () => {
      this.log.info('Dashboard Camera platform initialized:', this.config.name);
    });
  }

  /**
   * Homebridge calls this for cached accessories during startup.
   * Accessory restoration will be implemented with camera registration.
   */
  configureAccessory(accessory: PlatformAccessory): void {
    this.log.debug('Found cached accessory:', accessory.displayName);
  }
}
