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
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createSocket } from 'node:dgram';
import { Buffer } from 'node:buffer';
import pathToFfmpeg from 'ffmpeg-for-homebridge';

import { renderTemplateSnapshot } from './template-renderer.js';
import { loadDashboardTemplate } from './template-storage.js';
import { DashboardVariableStore } from './variable-engine.js';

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
  imagePath: string;
  process: ChildProcess;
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
      return renderTemplateSnapshot(template, width, height, variables);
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
    let imagePath: string | undefined;

    try {
      const [template, variables] = await Promise.all([
        loadDashboardTemplate(this.templateFile, this.cameraId),
        this.variableStore.get(this.cameraId),
      ]);
      const image = await renderTemplateSnapshot(template, video.width, video.height, variables);
      if (this.pendingSessions.get(request.sessionID) !== session) {
        return;
      }

      await mkdir(this.storageDirectory, { recursive: true, mode: 0o700 });
      const streamImagePath = path.join(this.storageDirectory, `stream-${randomUUID()}.jpg`);
      imagePath = streamImagePath;
      await writeFile(streamImagePath, image, { mode: 0o600, flag: 'wx' });
      if (this.pendingSessions.get(request.sessionID) !== session) {
        await rm(streamImagePath, { force: true });
        return;
      }

      const args = [
        '-hide_banner',
        '-loglevel', 'warning',
        '-loop', '1',
        '-framerate', String(video.fps),
        '-i', streamImagePath,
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

      const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let callbackSent = false;
      const complete = (error?: Error): void => {
        if (!callbackSent) {
          callbackSent = true;
          callback(error);
        }
      };

      child.once('spawn', () => complete());
      child.stderr?.on('data', data => {
        this.log.debug('FFmpeg:', String(data).trim());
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
        this.activeSessions.delete(request.sessionID);
        allocatedPorts.delete(session.localPort);
        void rm(streamImagePath, { force: true }).catch(() => {});
      });

      this.activeSessions.set(request.sessionID, {
        localPort: session.localPort,
        imagePath: streamImagePath,
        process: child,
      });
      this.pendingSessions.delete(request.sessionID);
    } catch (error) {
      if (imagePath) {
        await rm(imagePath, { force: true }).catch(() => {});
      }
      this.stopSession(request.sessionID);
      callback(error instanceof Error ? error : new Error(String(error)));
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
      active.process.kill('SIGTERM');
      void rm(active.imagePath, { force: true }).catch(() => {});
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
