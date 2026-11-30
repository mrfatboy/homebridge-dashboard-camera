import type {
  API,
  CameraStreamingDelegate,
  Logging,
  PrepareStreamCallback,
  PrepareStreamRequest,
  PrepareStreamResponse,
  SnapshotRequest,
  SnapshotRequestCallback,
  StreamingRequest,
  StreamRequestCallback,
} from 'homebridge';

import { spawn, type ChildProcess } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { Buffer } from 'node:buffer';
import sharp from 'sharp';
import pathToFfmpeg from 'ffmpeg-for-homebridge';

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

  constructor(
    private readonly log: Logging,
    private readonly api: API,
  ) {
    this.ffmpegPath = pathToFfmpeg || 'ffmpeg';
    if (!pathToFfmpeg) {
      this.log.warn('Bundled FFmpeg is unavailable; using FFmpeg from the system PATH.');
    }
  }

  handleSnapshotRequest(request: SnapshotRequest, callback: SnapshotRequestCallback): void {
    const width = Math.max(1, Math.min(1920, Math.floor(request.width)));
    const height = Math.max(1, Math.min(1080, Math.floor(request.height)));
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <rect width="100%" height="100%" fill="#18212f"/>
        <rect x="3%" y="7%" width="94%" height="86%" rx="18" fill="#26364a"/>
        <text x="50%" y="43%" fill="#ffffff" font-family="Arial,sans-serif" font-size="${Math.max(18, Math.floor(height / 12))}" text-anchor="middle">Dashboard Camera</text>
        <text x="50%" y="57%" fill="#9fc5e8" font-family="Arial,sans-serif" font-size="${Math.max(12, Math.floor(height / 24))}" text-anchor="middle">Camera proof of concept</text>
      </svg>`,
    );

    void sharp(svg)
      .jpeg({ quality: 85 })
      .toBuffer()
      .then(buffer => callback(undefined, buffer))
      .catch(error => callback(error instanceof Error ? error : new Error(String(error))));
  }

  handleStreamRequest(request: StreamingRequest, callback: StreamRequestCallback): void {
    if (request.type === 'stop') {
      this.stopSession(request.sessionID);
      callback();
      return;
    }

    if (request.type === 'reconfigure') {
      callback();
      return;
    }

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

    const args = [
      '-hide_banner',
      '-loglevel', 'warning',
      '-re',
      '-f', 'lavfi',
      '-i', `testsrc=size=${video.width}x${video.height}:rate=${video.fps}`,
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
    });

    this.activeSessions.set(request.sessionID, { localPort: session.localPort, process: child });
    this.pendingSessions.delete(request.sessionID);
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
