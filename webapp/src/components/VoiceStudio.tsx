"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import {
  analyzeVoice,
  convertBufferToWavFile,
  decodeAudioBlob,
  humanFileSize,
  VoiceAnalysis
} from "@/lib/audio";

interface Recording {
  id: string;
  userName: string;
  createdAt: number;
  durationSec: number;
  sourceBlob: Blob;
  wavFile: File;
  downloadUrl: string;
  analysis: VoiceAnalysis;
  sizeBytes: number;
}

type PermissionState = "idle" | "granted" | "denied";

const formatDuration = (seconds: number) => {
  const wholeSeconds = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(wholeSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (wholeSeconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
};

const categoryBadgeStyles: Record<Recording["analysis"]["category"], string> = {
  Low: "bg-emerald-500/10 text-emerald-300 border border-emerald-400/30",
  Medium: "bg-sky-500/10 text-sky-200 border border-sky-400/30",
  High: "bg-rose-500/10 text-rose-200 border border-rose-400/30",
  Unclear: "bg-slate-500/10 text-slate-200 border border-slate-400/30"
};

export default function VoiceStudio() {
  const [userName, setUserName] = useState("Guest");
  const [permission, setPermission] = useState<PermissionState>("idle");
  const [isRecording, setIsRecording] = useState(false);
  const [liveDuration, setLiveDuration] = useState(0);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [error, setError] = useState<string | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const ensureInputDevice = useCallback(async () => {
    if (mediaStreamRef.current) {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1
        }
      });
      mediaStreamRef.current = stream;
      setPermission("granted");
    } catch (err) {
      console.error(err);
      setPermission("denied");
      setError("Microphone access denied. Enable it in your browser settings.");
      throw err;
    }
  }, []);

  const stopTimer = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    const tick = () => {
      if (startTimeRef.current) {
        const elapsed = (performance.now() - startTimeRef.current) / 1000;
        setLiveDuration(elapsed);
        animationFrameRef.current = requestAnimationFrame(tick);
      }
    };
    animationFrameRef.current = requestAnimationFrame(tick);
  }, []);

  const startRecording = useCallback(async () => {
    if (isRecording) {
      return;
    }

    try {
      await ensureInputDevice();
      const stream = mediaStreamRef.current;

      if (!stream) {
        throw new Error("Missing audio stream");
      }

      const mimeType =
        MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ?
          "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4") ?
          "audio/mp4"
        : "audio/webm";

      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stopTimer();
        const stopTime = performance.now();
        const durationSec =
          startTimeRef.current !== null
            ? (stopTime - startTimeRef.current) / 1000
            : 0;

        try {
          const compositeBlob = new Blob(chunks, { type: recorder.mimeType });
          const audioBuffer = await decodeAudioBlob(compositeBlob);
          const wavFile = convertBufferToWavFile(
            audioBuffer,
            `voice-${Date.now()}.wav`
          );
          const analysis = analyzeVoice(audioBuffer);
          const downloadUrl = URL.createObjectURL(wavFile);

          setRecordings((prev) => [
            {
              id: crypto.randomUUID(),
              userName: userName.trim() || "Guest",
              createdAt: Date.now(),
              durationSec,
              sourceBlob: compositeBlob,
              wavFile,
              downloadUrl,
              analysis,
              sizeBytes: wavFile.size
            },
            ...prev
          ]);
        } catch (err) {
          console.error(err);
          setError("Unable to process recording. Please try again.");
        } finally {
          setIsRecording(false);
          setLiveDuration(0);
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      startTimeRef.current = performance.now();
      setIsRecording(true);
      setLiveDuration(0);
      startTimer();
      setError(null);
    } catch (err) {
      console.error(err);
    }
  }, [ensureInputDevice, isRecording, startTimer, stopTimer, userName]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
      recorderRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopTimer();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordings.forEach((recording) => {
        URL.revokeObjectURL(recording.downloadUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions) {
      return;
    }

    let canceled = false;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!canceled) {
          setPermission(status.state === "denied" ? "denied" : "idle");
        }
      })
      .catch(() => {
        /* noop */
      });

    return () => {
      canceled = true;
    };
  }, []);

  const voiceProfiles = useMemo(() => {
    const latestByUser = new Map<string, Recording>();
    for (const recording of recordings) {
      if (!latestByUser.has(recording.userName)) {
        latestByUser.set(recording.userName, recording);
      }
    }
    return Array.from(latestByUser.values());
  }, [recordings]);

  const peakConfidenceRecording = useMemo(
    () =>
      recordings.reduce<Recording | null>((best, current) => {
        if (!best) return current;
        return current.analysis.pitchConfidence > best.analysis.pitchConfidence
          ? current
          : best;
      }, null),
    [recordings]
  );

  const lastRecording = recordings[0];

  return (
    <section className="flex flex-col gap-10 rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl shadow-blue-500/10 backdrop-blur">
      <div className="flex flex-col gap-6 rounded-2xl border border-white/10 bg-slate-900/60 p-6 shadow-inner shadow-blue-500/20">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-1 flex-col gap-2">
            <label
              htmlFor="user-name"
              className="text-sm font-medium text-slate-200"
            >
              Who&apos;s speaking?
            </label>
            <input
              id="user-name"
              value={userName}
              onChange={(event) => setUserName(event.target.value)}
              placeholder="Add a label to group recordings"
              className="w-full rounded-xl border border-white/10 bg-slate-950/80 px-4 py-3 text-base text-slate-100 shadow-inner shadow-slate-950/40 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
          <div className="flex flex-col items-center justify-center gap-2">
            <span className="text-xs uppercase tracking-[0.3em] text-slate-400">
              Live Timer
            </span>
            <span className="font-mono text-3xl text-blue-200">
              {formatDuration(liveDuration)}
            </span>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-[1.2fr_1fr] md:items-center">
          <div className="relative flex flex-col items-center justify-center gap-4 rounded-2xl border border-blue-400/20 bg-gradient-to-br from-blue-500/15 via-blue-500/5 to-transparent p-6 text-center">
            <div
              className={clsx(
                "absolute -inset-1 rounded-[30px] border border-blue-500/40 opacity-0 transition-opacity duration-500",
                isRecording && "animate-pulse opacity-100"
              )}
            />
            <div className="relative flex h-32 w-32 items-center justify-center rounded-full border border-blue-400/30 bg-blue-500/10 shadow-lg shadow-blue-500/20">
              <div
                className={clsx(
                  "absolute h-full w-full rounded-full border border-blue-400/30 transition-all duration-500",
                  isRecording ? "animate-ping" : "scale-75 opacity-60"
                )}
              />
              <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-blue-500 text-slate-50 shadow-lg shadow-blue-500/40">
                <svg
                  className="h-10 w-10"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 1 0 6 0V6a3 3 0 0 0-3-3Zm-8 9a1 1 0 0 1 2 0 6 6 0 1 0 12 0 1 1 0 0 1 2 0 8 8 0 0 1-7 7.93V22h-2v-2.07A8 8 0 0 1 4 12Z" />
                </svg>
              </div>
            </div>
            <p className="max-w-sm text-sm text-slate-300">
              Start capturing a quick note. We convert everything to WAV and
              classify the voice profile automatically.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={startRecording}
                disabled={isRecording || permission === "denied"}
                className={clsx(
                  "rounded-full px-6 py-3 text-base font-semibold transition",
                  isRecording
                    ? "cursor-not-allowed bg-slate-600 text-slate-300"
                    : "bg-blue-500 text-blue-50 shadow-lg shadow-blue-500/30 hover:bg-blue-400"
                )}
              >
                {permission === "denied" ? "Permission Needed" : "Start"}
              </button>
              <button
                type="button"
                onClick={stopRecording}
                disabled={!isRecording}
                className={clsx(
                  "rounded-full px-6 py-3 text-base font-semibold transition",
                  isRecording
                    ? "bg-rose-500 text-rose-50 shadow-lg shadow-rose-500/30 hover:bg-rose-400"
                    : "cursor-not-allowed bg-slate-700 text-slate-400"
                )}
              >
                Stop
              </button>
            </div>
            {error ? (
              <p className="text-sm text-rose-300">{error}</p>
            ) : (
              <p className="text-xs uppercase tracking-[0.3em] text-slate-400">
                {isRecording ? "Recording…" : "Standby"}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-4 rounded-2xl border border-white/5 bg-slate-950/50 p-5 shadow-inner shadow-blue-900/30">
            <h3 className="text-sm font-medium uppercase tracking-[0.3em] text-slate-400">
              Latest Capture
            </h3>
            {lastRecording ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold text-slate-100">
                    {lastRecording.userName}
                  </span>
                  <span
                    className={clsx(
                      "rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide",
                      categoryBadgeStyles[lastRecording.analysis.category]
                    )}
                  >
                    {lastRecording.analysis.category}
                  </span>
                </div>
                <div className="text-sm text-slate-400">
                  <p>
                    Pitch:{" "}
                    <span className="text-slate-200">
                      {lastRecording.analysis.averagePitchHz > 0
                        ? `${Math.round(
                            lastRecording.analysis.averagePitchHz
                          )} Hz`
                        : "Not detected"}
                    </span>
                  </p>
                  <p>
                    Confidence:{" "}
                    <span className="text-slate-200">
                      {(lastRecording.analysis.pitchConfidence * 100).toFixed(
                        0
                      )}
                      %
                    </span>
                  </p>
                  <p>
                    Volume:{" "}
                    <span className="text-slate-200">
                      {lastRecording.analysis.averageVolumeDb.toFixed(1)} dB
                    </span>
                  </p>
                  <p>
                    Size:{" "}
                    <span className="text-slate-200">
                      {humanFileSize(lastRecording.sizeBytes)}
                    </span>
                  </p>
                </div>
                <audio
                  controls
                  src={lastRecording.downloadUrl}
                  className="w-full rounded-xl border border-white/10 bg-slate-950/60"
                />
              </div>
            ) : (
              <p className="text-sm text-slate-400">
                Your recordings will show here with quick stats and playback.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-400">
            Voice Profiles
          </h3>
          {voiceProfiles.length === 0 ? (
            <p className="text-sm text-slate-400">
              Save a few recordings to build labeled speaker profiles.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {voiceProfiles.map((recording) => (
                <div
                  key={recording.id}
                  className="flex flex-col gap-2 rounded-xl border border-white/10 bg-slate-950/40 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-semibold text-slate-100">
                      {recording.userName}
                    </span>
                    <span
                      className={clsx(
                        "rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide",
                        categoryBadgeStyles[recording.analysis.category]
                      )}
                    >
                      {recording.analysis.category}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm text-slate-300">
                    <p>
                      Pitch:{" "}
                      <span className="text-slate-100">
                        {recording.analysis.averagePitchHz > 0
                          ? `${Math.round(
                              recording.analysis.averagePitchHz
                            )} Hz`
                          : "Unknown"}
                      </span>
                    </p>
                    <p>
                      Confidence:{" "}
                      <span className="text-slate-100">
                        {(recording.analysis.pitchConfidence * 100).toFixed(0)}%
                      </span>
                    </p>
                    <p className="col-span-2">
                      Avg. Volume:{" "}
                      <span className="text-slate-100">
                        {recording.analysis.averageVolumeDb.toFixed(1)} dB
                      </span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5">
          <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-400">
            Confidence Leaderboard
          </h3>
          {peakConfidenceRecording ? (
            <div className="flex flex-col gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4">
              <div className="flex items-center justify-between">
                <span className="text-lg font-semibold text-emerald-100">
                  {peakConfidenceRecording.userName}
                </span>
                <span className="text-sm font-semibold text-emerald-300">
                  {(peakConfidenceRecording.analysis.pitchConfidence * 100).toFixed(0)}{" "}
                  % confidence
                </span>
              </div>
              <p className="text-sm text-emerald-200">
                {peakConfidenceRecording.analysis.category} vocal profile with an
                estimated pitch of{" "}
                {peakConfidenceRecording.analysis.averagePitchHz > 0
                  ? `${Math.round(
                      peakConfidenceRecording.analysis.averagePitchHz
                    )} Hz`
                  : "unknown pitch"}
                .
              </p>
              <audio
                controls
                src={peakConfidenceRecording.downloadUrl}
                className="w-full rounded-lg border border-emerald-400/30 bg-slate-950/40"
              />
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              Build a set of recordings to discover the most confidently
              categorized speaker.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-400">
            Recording Library
          </h3>
          {recordings.length > 0 && (
            <span className="text-xs text-slate-400">
              {recordings.length} saved
            </span>
          )}
        </div>
        {recordings.length === 0 ? (
          <p className="text-sm text-slate-400">
            Your converted audio files will collect here. Re-download or review
            vocal stats anytime.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {recordings.map((recording) => (
              <article
                key={recording.id}
                className="flex flex-col gap-3 rounded-xl border border-white/10 bg-slate-950/40 p-4 md:flex-row md:items-center md:gap-6"
              >
                <div className="flex flex-col gap-1 md:w-40">
                  <span className="text-sm font-semibold text-slate-100">
                    {recording.userName}
                  </span>
                  <span className="text-xs uppercase tracking-[0.3em] text-slate-500">
                    {new Date(recording.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="flex flex-1 flex-col gap-1 text-sm text-slate-300">
                  <div className="flex items-center gap-3">
                    <span
                      className={clsx(
                        "rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide",
                        categoryBadgeStyles[recording.analysis.category]
                      )}
                    >
                      {recording.analysis.category}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      {formatDuration(recording.durationSec)}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      {humanFileSize(recording.sizeBytes)}
                    </span>
                  </div>
                  <div className="grid gap-1 text-xs sm:grid-cols-3">
                    <p>
                      Pitch:{" "}
                      <span className="text-slate-100">
                        {recording.analysis.averagePitchHz > 0
                          ? `${Math.round(
                              recording.analysis.averagePitchHz
                            )} Hz`
                          : "Unknown"}
                      </span>
                    </p>
                    <p>
                      Confidence:{" "}
                      <span className="text-slate-100">
                        {(recording.analysis.pitchConfidence * 100).toFixed(0)}%
                      </span>
                    </p>
                    <p>
                      Volume:{" "}
                      <span className="text-slate-100">
                        {recording.analysis.averageVolumeDb.toFixed(1)} dB
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-stretch gap-2 md:w-48">
                  <audio
                    controls
                    src={recording.downloadUrl}
                    className="w-full rounded-lg border border-white/10 bg-slate-950/40"
                  />
                  <a
                    href={recording.downloadUrl}
                    download={recording.wavFile.name}
                    className="rounded-lg border border-white/10 bg-blue-500/10 px-3 py-2 text-center text-xs font-semibold uppercase tracking-[0.2em] text-blue-200 transition hover:bg-blue-500/20"
                  >
                    Download WAV
                  </a>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
