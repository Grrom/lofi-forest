/** Records the game canvas (and its sound) to a video file in the browser. */

export const RECORDING_TYPES = [
  { mimeType: 'video/mp4;codecs=avc1.640028,mp4a.40.2', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
] as const;

/** The best format this browser can write: MP4 where it can, which is what social sites want. */
export function pickRecordingType(isSupported: (mimeType: string) => boolean) {
  return RECORDING_TYPES.find((type) => isSupported(type.mimeType)) ?? null;
}

export interface Recording {
  extension: string;
  stop(): Promise<Blob>;
}

export function startRecording(canvas: HTMLCanvasElement, audio: MediaStream | null, fps = 30): Recording {
  const type = pickRecordingType((m) => MediaRecorder.isTypeSupported(m));
  if (!type) throw new Error('This browser cannot record video');
  const video = canvas.captureStream(fps);
  const stream = new MediaStream([...video.getVideoTracks(), ...(audio?.getAudioTracks() ?? [])]);
  const recorder = new MediaRecorder(stream, { mimeType: type.mimeType, videoBitsPerSecond: 12_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  recorder.start(500);
  return {
    extension: type.extension,
    stop: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          video.getTracks().forEach((track) => track.stop());
          resolve(new Blob(chunks, { type: type.mimeType }));
        };
        recorder.stop();
      }),
  };
}
