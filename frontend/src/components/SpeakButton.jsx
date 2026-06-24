import React, { useCallback, useRef, useState } from "react";
import { Volume2, Loader2 } from "lucide-react";
import api from "@/lib/api";

/** Play German TTS audio for given text. Caches audio per text+voice in component state. */
export function SpeakButton({ text, voice = "alloy", size = "sm", className = "", title = "Hear pronunciation", testId }) {
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const cacheRef = useRef(new Map()); // text -> objectURL

  const play = useCallback(async (e) => {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    if (!text?.trim()) return;
    const key = `${voice}:${text}`;
    let url = cacheRef.current.get(key);
    try {
      if (!url) {
        setLoading(true);
        const { data } = await api.post("/tts", { text, voice });
        const bin = atob(data.audio_base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: data.mime || "audio/mpeg" });
        url = URL.createObjectURL(blob);
        cacheRef.current.set(key, url);
      }
      const audio = new Audio(url);
      setPlaying(true);
      audio.onended = () => setPlaying(false);
      audio.onerror = () => setPlaying(false);
      await audio.play();
    } catch {
      setPlaying(false);
    } finally {
      setLoading(false);
    }
  }, [text, voice]);

  const dim = size === "lg" ? "w-10 h-10" : size === "md" ? "w-9 h-9" : "w-7 h-7";
  const icon = size === "lg" ? "w-5 h-5" : "w-4 h-4";

  return (
    <button
      type="button"
      onClick={play}
      disabled={loading || !text?.trim()}
      title={title}
      data-testid={testId || "speak-btn"}
      className={`${dim} inline-flex items-center justify-center rounded-full border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50 ${
        playing ? "ring-2 ring-[#0062a3]" : ""
      } ${className}`}
    >
      {loading ? <Loader2 className={`${icon} animate-spin`} /> : <Volume2 className={icon} strokeWidth={2.2} />}
    </button>
  );
}
