"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** A pause this long ends the owner's turn. Long enough to think mid-sentence. */
const SILENCE_MS = 2200;
/** Giving up when nothing is said at all. */
const NO_SPEECH_MS = 12_000;
/** Microphone level (RMS, 0-1) that counts as speech for the recorder. */
const SPEECH_LEVEL = 0.02;

/* The Web Speech API's recognition half is not in TypeScript's DOM types; this is the part we use. */
type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Text fit for reading aloud: Markdown syntax, code and links' URLs removed. */
export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+\.|>)\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const subscribeNever = () => () => {};

export type VoiceStatus = "idle" | "listening" | "transcribing" | "speaking";

/**
 * Talking with the assistant. `listen` records one turn (it ends after a pause) and resolves with the
 * words, or null when nothing was said. `speak` reads a reply aloud. Either side runs in the browser
 * (Web Speech API) or through the server's configured endpoints (/api/writer/transcribe, /speak).
 */
export function useVoice({ stt, tts }: { stt: "browser" | "server"; tts: "browser" | "server" }) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Ends the current turn early, keeping what was heard. */
  const finishTurn = useRef<(() => void) | null>(null);
  /** Stops the current reply mid-sentence. */
  const cancelSpeech = useRef<(() => void) | null>(null);

  // Browser support is known on the client only; the server (and hydration) render without the buttons.
  const canListen = useSyncExternalStore(
    subscribeNever,
    () => (stt === "browser" ? recognitionCtor() !== null : typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices),
    () => false,
  );

  const listenBrowser = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        const Ctor = recognitionCtor();
        if (!Ctor) return resolve(null);
        const rec = new Ctor();
        rec.lang = navigator.language || "en-US";
        rec.continuous = true;
        rec.interimResults = true;
        let heard = "";
        let timer = setTimeout(() => rec.stop(), NO_SPEECH_MS);
        rec.onresult = (e) => {
          let pending = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) heard += r[0].transcript;
            else pending += r[0].transcript;
          }
          setInterim((heard + pending).trim());
          clearTimeout(timer);
          timer = setTimeout(() => rec.stop(), SILENCE_MS);
        };
        rec.onerror = (e) => {
          if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("Microphone access was refused.");
          else if (e.error !== "no-speech" && e.error !== "aborted") setError(`Speech recognition failed (${e.error}).`);
        };
        rec.onend = () => {
          clearTimeout(timer);
          finishTurn.current = null;
          resolve(heard.trim() || null);
        };
        finishTurn.current = () => rec.stop();
        rec.start();
      }),
    [],
  );

  const listenServer = useCallback(async (): Promise<string | null> => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Microphone access was refused.");
      return null;
    }
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    // Turn-taking: watch the level and stop after a pause that follows some speech.
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let lastSpeech = 0;
    let frame = 0;
    const watch = () => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
      const now = performance.now();
      if (rms > SPEECH_LEVEL) lastSpeech = now;
      if ((lastSpeech && now - lastSpeech > SILENCE_MS) || (!lastSpeech && now - started > NO_SPEECH_MS)) recorder.stop();
      else frame = requestAnimationFrame(watch);
    };
    const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
    finishTurn.current = () => recorder.state !== "inactive" && recorder.stop();
    recorder.start();
    frame = requestAnimationFrame(watch);
    await stopped;
    cancelAnimationFrame(frame);
    finishTurn.current = null;
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    if (!lastSpeech) return null;

    setStatus("transcribing");
    const form = new FormData();
    form.set("audio", new Blob(chunks, { type: recorder.mimeType }), "speech.webm");
    const res = await fetch("/api/writer/transcribe", { method: "POST", body: form }).catch(() => null);
    if (!res?.ok) {
      setError("Transcription failed.");
      return null;
    }
    const { text } = (await res.json()) as { text: string };
    return text || null;
  }, []);

  const listen = useCallback(async (): Promise<string | null> => {
    cancelSpeech.current?.();
    setError(null);
    setInterim("");
    setStatus("listening");
    try {
      return await (stt === "browser" ? listenBrowser() : listenServer());
    } finally {
      setStatus("idle");
      setInterim("");
    }
  }, [stt, listenBrowser, listenServer]);

  const speakBrowser = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        const synth = window.speechSynthesis;
        // One utterance per sentence: Chrome cuts off long ones after about 15 seconds.
        const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
        let left = sentences.length;
        const done = () => {
          cancelSpeech.current = null;
          resolve();
        };
        cancelSpeech.current = () => {
          synth.cancel();
          done();
        };
        for (const s of sentences) {
          const u = new SpeechSynthesisUtterance(s.trim());
          u.lang = navigator.language || "en-US";
          u.onend = u.onerror = () => {
            if (--left === 0) done();
          };
          synth.speak(u);
        }
      }),
    [],
  );

  const speakServer = useCallback(async (text: string) => {
    const res = await fetch("/api/writer/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 4000) }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Speech failed.");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    await new Promise<void>((resolve) => {
      const done = () => {
        cancelSpeech.current = null;
        URL.revokeObjectURL(url);
        resolve();
      };
      cancelSpeech.current = () => {
        audio.pause();
        done();
      };
      audio.onended = audio.onerror = done;
      audio.play().catch(done);
    });
  }, []);

  const speak = useCallback(
    async (markdown: string) => {
      const text = speakable(markdown);
      if (!text) return;
      setStatus("speaking");
      try {
        await (tts === "browser" ? speakBrowser(text) : speakServer(text));
      } finally {
        setStatus("idle");
      }
    },
    [tts, speakBrowser, speakServer],
  );

  const stopAll = useCallback(() => {
    finishTurn.current?.();
    cancelSpeech.current?.();
  }, []);

  // Never leave the microphone open or a voice talking after the panel goes away.
  useEffect(() => stopAll, [stopAll]);

  return { status, interim, error, canListen, listen, finishTurn: () => finishTurn.current?.(), speak, stopAll };
}
