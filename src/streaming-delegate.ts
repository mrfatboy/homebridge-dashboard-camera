import { StreamRequestTypes } from 'homebridge';

import type {
  API,
  CameraStreamingDelegate,
  Logging,
  PrepareStreamCallback,
  PrepareStreamRequest,
  PrepareStreamResponse,
  SnapshotRequest,
  SnapshotRequestCallback,
  StartStreamRequest,
  StreamingRequest,
  StreamRequestCallback,
} from 'homebridge';

import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createSocket } from 'node:dgram';
import { Buffer } from 'node:buffer';
import pathToFfmpeg from 'ffmpeg-for-homebridge';

import { renderTemplateSnapshot } from './template-renderer.js';
import { loadDashboardTemplate } from './template-storage.js';
import { DashboardVariableStore } from './variable-engine.js';
import { getWeatherSnapshot } from './weather-service.js';

interface PendingSession {
  address: string;
  addressVersion: 'ipv4' | 'ipv6';
  videoPort: number;
  localPort: number;
  srtpKeyAndSalt: Buffer;
  ssrc: number;
}

interface ActiveSession {
  localPort: number;
  process: ChildProcess;
  currentFrame: Buffer;
  width: number;
  height: number;
  storageSignature: string;
  hasClock: boolean;
  lastClockSecond: number;
  hasDate: boolean;
  lastDateKey: string;
  hasWeather: boolean;
  lastWeatherRefresh: number;
  weatherRefreshInterval: number;
  frameTimer?: ReturnType<typeof setInterval>;
  refreshTimer?: ReturnType<typeof setInterval>;
  refreshing: boolean;
  waitingForDrain: boolean;
}

const profileNames = ['baseline', 'main', 'high'];
const levelNames = ['3.1', '3.2', '4.0'];
const allocatedPorts = new Set<number>();

async function allocateUdpPort(ipv6: boolean): Promise<number> {
  const socket = createSocket(ipv6 ? 'udp6' : 'udp4');
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, () => resolve());
  });
  const address = socket.address();
  socket.close();
  if (typeof address === 'string') {
    throw new Error('Unable to allocate an RTP port.');
  }
  const port = address.port;
  if (allocatedPorts.has(port)) {
    return allocateUdpPort(ipv6);
  }
  allocatedPorts.add(port);
  return port;
}

export class DashboardCameraStreamingDelegate implements CameraStreamingDelegate {
  private readonly pendingSessions = new Map<string, PendingSession>();
  private readonly activeSessions = new Map<string, ActiveSession>();
  private readonly ffmpegPath: string;
  private readonly storageDirectory: string;
  private readonly templateFile;
  private readonly variableStore: DashboardVariableStore;

  constructor(
    private readonly log: Logging,
    private readonly api: API,
    private readonly cameraId: string,
  ) {
    this.storageDirectory = path.join(this.api.user.storagePath(), 'homebridge-dashboard-camera');
    this.templateFile = path.join(this.storageDirectory, 'templates.json');
    this.variableStore = new DashboardVariableStore(path.join(this.storageDirectory, 'variables.json'));
    this.ffmpegPath = pathToFfmpeg || 'ffmpeg';
    if (!pathToFfmpeg) {
      this.log.warn('Bundled FFmpeg is unavailable; using FFmpeg from the system PATH.');
    }
  }

  handleSnapshotRequest(request: SnapshotRequest, callback: SnapshotRequestCallback): void {
    const width = Math.max(1, Math.min(1920, Math.floor(request.width)));
    const height = Math.max(1, Math.min(1080, Math.floor(request.height)));

    void (async () => {
      const [template, variables] = await Promise.all([
        loadDashboardTemplate(this.templateFile, this.cameraId),
        this.variableStore.get(this.cameraId),
      ]);
      const hasWeather = template.elements.some(element => element.type === 'weather' && element.visible !== false);
      const weather = hasWeather ? await getWeatherSnapshot(path.join(this.storageDirectory, 'weather-location.json')) : undefined;
      return renderTemplateSnapshot(template, width, height, variables, new Date(), weather);
    })()
      .then(buffer => callback(undefined, buffer))
      .catch(error => callback(error instanceof Error ? error : new Error(String(error))));
  }

  handleStreamRequest(request: StreamingRequest, callback: StreamRequestCallback): void {
    if (request.type === StreamRequestTypes.STOP) {
      this.stopSession(request.sessionID);
      callback();
      return;
    }

    if (request.type === StreamRequestTypes.RECONFIGURE) {
      callback();
      return;
    }

    void this.startStreamInternal(request, callback);
  }

  private async getStorageSignature(): Promise<string> {
    const getFileSignature = async (file: string): Promise<string> => {
      try {
        const details = await stat(file);
        return `${details.mtimeMs}:${details.size}`;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return 'missing';
        }
        throw error;
      }
    };

    const [template, variables, weatherLocation] = await Promise.all([
      getFileSignature(this.templateFile),
      getFileSignature(path.join(this.storageDirectory, 'variables.json')),
      getFileSignature(path.join(this.storageDirectory, 'weather-location.json')),
    ]);
    return `${template}|${variables}|${weatherLocation}`;
  }

  private startSessionFrameDelivery(
    sessionId: string,
    active: ActiveSession,
    fps: number,
  ): void {
    const currentSession = (): boolean => this.activeSessions.get(sessionId) === active;
    const sendFrame = (): void => {
      if (!currentSession() || active.waitingForDrain || !active.process.stdin || active.process.stdin.destroyed) {
        return;
      }
      if (!active.process.stdin.write(active.currentFrame)) {
        active.waitingForDrain = true;
      }
    };

    active.process.stdin?.on('drain', () => {
      active.waitingForDrain = false;
    });
    active.process.stdin?.on('error', error => {
      this.log.debug('FFmpeg input pipe:', error.message);
    });

    sendFrame();
    active.frameTimer = setInterval(sendFrame, 1000 / fps);
    active.refreshTimer = setInterval(() => {
      if (!currentSession() || active.refreshing) {
        return;
      }

      active.refreshing = true;
      void (async () => {
        const signature = await this.getStorageSignature();
        const currentTime = new Date();
        const currentSecond = Math.floor(currentTime.getTime() / 1000);
        const currentDateKey = String(currentTime.getFullYear()) + '-' + currentTime.getMonth() + '-' + currentTime.getDate();
        const storageChanged = signature !== active.storageSignature;
        const clockChanged = active.hasClock && currentSecond !== active.lastClockSecond;
        const dateChanged = active.hasDate && currentDateKey !== active.lastDateKey;
        const weatherChanged = active.hasWeather && Date.now() - active.lastWeatherRefresh >= active.weatherRefreshInterval;
        if (!storageChanged && !clockChanged && !dateChanged && !weatherChanged) return;

        const [template, variables] = await Promise.all([
          loadDashboardTemplate(this.templateFile, this.cameraId),
          this.variableStore.get(this.cameraId),
        ]);
        const now = new Date();
        const hasWeather = template.elements.some(element => element.type === 'weather' && element.visible !== false);
        const weather = hasWeather ? await getWeatherSnapshot(path.join(this.storageDirectory, 'weather-location.json')) : undefined;
        const frame = await renderTemplateSnapshot(template, active.width, active.height, variables, now, weather);
        if (currentSession()) {
          active.currentFrame = frame;
          active.storageSignature = signature;
          active.hasClock = template.elements.some(element => element.type === 'clock');
          active.lastClockSecond = Math.floor(now.getTime() / 1000);
          active.hasDate = template.elements.some(element => element.type === 'date');
          active.lastDateKey = String(now.getFullYear()) + '-' + now.getMonth() + '-' + now.getDate();
          active.hasWeather = hasWeather;
          if (weatherChanged || storageChanged) {
            const weatherIsFresh = weather?.status === 'ready' && weather.stale !== true;
            active.lastWeatherRefresh = weatherIsFresh ? weather.updatedAt ?? Date.now() : Date.now();
            active.weatherRefreshInterval = weatherIsFresh ? 15 * 60 * 1000 : 5 * 60 * 1000;
          }
        }
      })()
        .catch(error => {
          this.log.debug(
            'Could not refresh dashboard stream frame:',
            error instanceof Error ? error.message : String(error),
          );
        })
        .finally(() => {
          active.refreshing = false;
        });
    }, 500);
  }

  private async startStreamInternal(
    request: StartStreamRequest,
    callback: StreamRequestCallback,
  ): Promise<void> {
    const session = this.pendingSessions.get(request.sessionID);
    if (!session) {
      callback(new Error('No prepared HomeKit streaming session was found.'));
      return;
    }

    const video = request.video;
    const profile = profileNames[video.profile] ?? 'baseline';
    const level = levelNames[video.level] ?? '3.1';
    const targetAddress = session.addressVersion === 'ipv6'
      ? `[${session.address}]`
      : session.address;

    try {
      const storageSignature = await this.getStorageSignature();
      const [template, variables] = await Promise.all([
        loadDashboardTemplate(this.templateFile, this.cameraId),
        this.variableStore.get(this.cameraId),
      ]);
      const streamStartTime = new Date();
      const hasWeather = template.elements.some(element => element.type === 'weather' && element.visible !== false);
      const weather = hasWeather ? await getWeatherSnapshot(path.join(this.storageDirectory, 'weather-location.json')) : undefined;
      const image = await renderTemplateSnapshot(template, video.width, video.height, variables, streamStartTime, weather);
      if (this.pendingSessions.get(request.sessionID) !== session) {
        return;
      }

      const args = [
        '-hide_banner',
        '-loglevel', 'warning',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-framerate', String(video.fps),
        '-analyzeduration', '100000',
        '-i', 'pipe:0',
        '-an', '-sn', '-dn',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-tune', 'zerolatency',
        '-pix_fmt', 'yuv420p',
        '-r', String(video.fps),
        '-g', String(video.fps * 2),
        '-b:v', `${video.max_bit_rate}k`,
        '-profile:v', profile,
        '-level:v', level,
        '-payload_type', String(video.pt),
        '-ssrc', String(session.ssrc),
        '-f', 'rtp',
        '-srtp_out_suite', 'AES_CM_128_HMAC_SHA1_80',
        '-srtp_out_params', session.srtpKeyAndSalt.toString('base64'),
        `srtp://${targetAddress}:${session.videoPort}?rtcpport=${session.videoPort}&localrtcpport=${session.localPort}&pkt_size=${video.mtu}`,
      ];

      const child = spawn(this.ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let callbackSent = false;
      const complete = (error?: Error): void => {
        if (!callbackSent) {
          callbackSent = true;
          callback(error);
        }
      };

      const active: ActiveSession = {
        localPort: session.localPort,
        process: child,
        currentFrame: image,
        width: video.width,
        height: video.height,
        storageSignature,
        hasClock: template.elements.some(element => element.type === 'clock'),
        lastClockSecond: Math.floor(streamStartTime.getTime() / 1000),
        hasDate: template.elements.some(element => element.type === 'date'),
        lastDateKey: String(streamStartTime.getFullYear()) + '-' + streamStartTime.getMonth() + '-' + streamStartTime.getDate(),
        hasWeather,
        lastWeatherRefresh: weather?.status === 'ready' && weather.stale !== true ? weather.updatedAt ?? Date.now() : Date.now(),
        weatherRefreshInterval: weather?.status === 'ready' && weather.stale !== true ? 15 * 60 * 1000 : 5 * 60 * 1000,
        refreshing: false,
        waitingForDrain: false,
      };

      child.once('spawn', () => {
        complete();
        this.startSessionFrameDelivery(request.sessionID, active, video.fps);
      });
      let stderrBuffer = '';
      child.stderr?.on('data', data => {
        stderrBuffer += String(data);
        const lines = stderrBuffer.split(/\r?\n/);
        stderrBuffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) {
            this.log.debug('FFmpeg:', line.trim());
          }
        }
      });
      child.once('error', error => {
        complete(new Error(`Unable to start FFmpeg (${this.ffmpegPath}): ${error.message}`));
        this.stopSession(request.sessionID);
      });
      child.once('exit', (code, signal) => {
        if (code !== 0 && code !== null) {
          this.log.error(`FFmpeg stream exited with code ${code} (signal: ${signal ?? 'none'}).`);
        }
        if (!callbackSent && code !== 0) {
          complete(new Error('FFmpeg exited before the video stream started.'));
        }
        this.clearSessionTimers(active);
        this.activeSessions.delete(request.sessionID);
        allocatedPorts.delete(session.localPort);
      });

      this.activeSessions.set(request.sessionID, active);
      this.pendingSessions.delete(request.sessionID);
    } catch (error) {
      this.stopSession(request.sessionID);
      callback(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private clearSessionTimers(active: ActiveSession): void {
    if (active.frameTimer) {
      clearInterval(active.frameTimer);
      active.frameTimer = undefined;
    }
    if (active.refreshTimer) {
      clearInterval(active.refreshTimer);
      active.refreshTimer = undefined;
    }
  }

  private async prepareStreamInternal(
    request: PrepareStreamRequest,
    callback: PrepareStreamCallback,
  ): Promise<void> {
    try {
      const hap = this.api.hap;
      if (request.video.srtpCryptoSuite !== hap.SRTPCryptoSuites.AES_CM_128_HMAC_SHA1_80) {
        throw new Error('The requested HomeKit SRTP crypto suite is not supported.');
      }

      const localPort = await allocateUdpPort(request.addressVersion === 'ipv6');
      const ssrc = hap.CameraController.generateSynchronisationSource();
      const session: PendingSession = {
        address: request.targetAddress,
        addressVersion: request.addressVersion,
        videoPort: request.video.port,
        localPort,
        srtpKeyAndSalt: Buffer.concat([request.video.srtp_key, request.video.srtp_salt]),
        ssrc,
      };

      this.pendingSessions.set(request.sessionID, session);
      const response: PrepareStreamResponse = {
        video: {
          port: localPort,
          ssrc,
          srtp_key: request.video.srtp_key,
          srtp_salt: request.video.srtp_salt,
        },
      };
      callback(undefined, response);
    } catch (error) {
      callback(error instanceof Error ? error : new Error(String(error)));
    }
  }

  prepareStream(request: PrepareStreamRequest, callback: PrepareStreamCallback): void {
    void this.prepareStreamInternal(request, callback);
  }

  private stopSession(sessionId: string): void {
    const active = this.activeSessions.get(sessionId);
    if (active) {
      this.clearSessionTimers(active);
      active.process.stdin?.end();
      active.process.kill('SIGTERM');
      allocatedPorts.delete(active.localPort);
      this.activeSessions.delete(sessionId);
    }
    const pending = this.pendingSessions.get(sessionId);
    if (pending) {
      allocatedPorts.delete(pending.localPort);
      this.pendingSessions.delete(sessionId);
    }
  }
}
