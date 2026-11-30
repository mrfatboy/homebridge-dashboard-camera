import type { API, Logging, PlatformAccessory } from 'homebridge';

import { DashboardCameraStreamingDelegate } from './streaming-delegate.js';

export class DashboardCameraAccessory {
  constructor(
    accessory: PlatformAccessory,
    api: API,
    log: Logging,
  ) {
    const hap = api.hap;
    accessory.category = hap.Categories.IP_CAMERA;

    accessory.getService(hap.Service.AccessoryInformation)
      ?.setCharacteristic(hap.Characteristic.Manufacturer, 'Homebridge')
      .setCharacteristic(hap.Characteristic.Model, 'Dashboard Camera')
      .setCharacteristic(hap.Characteristic.SerialNumber, String(accessory.context.cameraId));

    const delegate = new DashboardCameraStreamingDelegate(log, api, String(accessory.context.cameraId));
    const controller = new hap.CameraController({
      cameraStreamCount: 2,
      delegate,
      streamingOptions: {
        supportedCryptoSuites: [hap.SRTPCryptoSuites.AES_CM_128_HMAC_SHA1_80],
        video: {
          codec: {
            profiles: [hap.H264Profile.BASELINE, hap.H264Profile.MAIN],
            levels: [hap.H264Level.LEVEL3_1, hap.H264Level.LEVEL3_2],
          },
          resolutions: [
            [1920, 1080, 15],
            [1280, 720, 15],
            [640, 360, 15],
          ],
        },
      },
    });

    accessory.configureController(controller);
  }
}
