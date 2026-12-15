import { useCallback, useEffect, useRef, useState } from "react";

const FILLER_REGEX = /\b(um+|uh+|like|actually|basically|literally|you know|i mean)\b/gi;

export interface LiveSpeech {
  supported: boolean;
  listening: boolean;
  wordCount: number;
  wpm: number | null;
  fillerCount: number;
  transcript: string;
  error: string | null;
}

export function useSpeechRecognition() {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [wordCount, setWordCount] = useState(0);
  const [wpm, setWpm] = useState<number | null>(null);
  const [fillerCount, setFillerCount] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const activeRef = useRef(false);
  const startTimeRef = useRef<number | null>(null);
  const finalTextRef = useRef("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setSupported(!!SR);
  }, []);

  const recompute = useCallback((fullText: string) => {
    const words = fullText.trim() ? fullText.trim().split(/\s+/).length : 0;
    setWordCount(words);
    setTranscript(fullText);
    const fillers = (fullText.match(FILLER_REGEX) || []).length;
    setFillerCount(fillers);
    if (startTimeRef.current) {
      const minutes = (Date.now() - startTimeRef.current) / 60000;
      if (minutes > 0.12) {
        setWpm(Math.round(words / minutes));
      } else {
        setWpm(null);
      }
    }
  }, []);

  const start = useCallback(() => {
    if (typeof window === "undefined") return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const recognition = new SR();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-US";

      finalTextRef.current = "";
      startTimeRef.current = Date.now();
      activeRef.current = true;
      setTranscript("");
      setWordCount(0);
      setFillerCount(0);
      setWpm(null);
      setError(null);

      recognition.onresult = (event: any) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            finalTextRef.current += " " + result[0].transcript;
          } else {
            interim += " " + result[0].transcript;
          }
        }
        recompute((finalTextRef.current + " " + interim).trim());
      };

      recognition.onerror = (event: any) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setError("Microphone permission is required for live transcription.");
          activeRef.current = false;
          setListening(false);
        } else if (event.error !== "no-speech" && event.error !== "aborted") {
          setError(`Live transcription stopped (${event.error}). Post-recording analysis will still run.`);
        }
      };

      recognition.onend = () => {
        if (activeRef.current) {
          try {
            recognition.start();
          } catch {
            // ignore restart race
          }
        } else {
          setListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);

      timerRef.current = window.setInterval(() => {
        recompute((finalTextRef.current || "").trim());
      }, 1000);
    } catch (e: any) {
      setError("Live transcription is unavailable in this browser.");
    }
  }, [recompute]);

  const stop = useCallback(() => {
    activeRef.current = false;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {}
    setListening(false);
  }, []);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      if (timerRef.current) window.clearInterval(timerRef.current);
      try {
        recognitionRef.current?.stop();
      } catch {}
    };
  }, []);

  return {
    live: { supported, listening, wordCount, wpm, fillerCount, transcript, error } as LiveSpeech,
    start,
    stop,
  };
}
