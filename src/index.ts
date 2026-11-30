import type { API } from 'homebridge';

import { DashboardCameraPlatform, PLATFORM_NAME, PLUGIN_NAME } from './platform.js';

/**
 * Register the dynamic platform with Homebridge.
 */
export default (api: API): void => {
  api.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, DashboardCameraPlatform);
};
