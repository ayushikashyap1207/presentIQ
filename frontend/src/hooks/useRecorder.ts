import { useCallback, useRef, useState } from "react";

interface UseRecorderOptions {
  onAudioChunk?: (chunk: Blob) => void;
  /** Set false for audio-only practice (roleplay) so a camera is not required. */
  requestVideo?: boolean;
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export const useRecorder = ({ onAudioChunk, requestVideo = true }: UseRecorderOptions = {}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopResolversRef = useRef<((blob: Blob) => void)[]>([]);
  const onChunkRef = useRef(onAudioChunk);
  onChunkRef.current = onAudioChunk;

  const startRecording = useCallback(async (): Promise<MediaStream> => {
    const mediaStream = await navigator.mediaDevices.getUserMedia({
      video: requestVideo
        ? { width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 24 } }
        : false,
      audio: { echoCancellation: true, noiseSuppression: true },
    });

    streamRef.current = mediaStream;
    setStream(mediaStream);
    setIsRecording(true);
    chunksRef.current = [];
    stopResolversRef.current = [];

    // Record only the audio track; the video stream is used for live on-device tracking.
    const audioStream = new MediaStream(mediaStream.getAudioTracks());
    const mimeType = pickMimeType();
    const recorder = mimeType
      ? new MediaRecorder(audioStream, { mimeType })
      : new MediaRecorder(audioStream);

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
        onChunkRef.current?.(event.data);
      }
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      const resolvers = stopResolversRef.current;
      stopResolversRef.current = [];
      resolvers.forEach((resolve) => resolve(blob));
    };

    mediaRecorderRef.current = recorder;
    recorder.start(1000);
    return mediaStream;
  }, [requestVideo]);

  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.pause();
    }
  }, []);

  const resumeRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "paused") {
      mediaRecorderRef.current.resume();
    }
  }, []);

  const stopRecording = useCallback(async (): Promise<Blob> => {
    const recorder = mediaRecorderRef.current;
    const mediaStream = streamRef.current;

    if (recorder && recorder.state !== "inactive") {
      const blobPromise = new Promise<Blob>((resolve) => {
        stopResolversRef.current.push(resolve);
      });
      recorder.stop();
      const blob = await blobPromise;
      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop());
      }
      streamRef.current = null;
      setStream(null);
      setIsRecording(false);
      return blob;
    }

    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
    }
    setIsRecording(false);
    return new Blob([], { type: "audio/webm" });
  }, []);

  return {
    isRecording,
    stream,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
  };
};
