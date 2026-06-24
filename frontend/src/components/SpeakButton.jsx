import React, { useCallback, useRef, useState } from "react";
import { Volume2, Loader2 } from "lucide-react";

export function SpeakButton({ text, voice = "", size = "sm", className = "", title = "Hear pronunciation", testId }) {
  const [playing, setPlaying] = useState(false);
  const utteranceRef = useRef(null);

  const play = useCallback((e) => {
    e?.stopPropagation?.();
    e?.preventDefault?.();
    if (!text?.trim()) return;
    if (playing) {
      window.speechSynthesis.cancel();
      setPlaying(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "de-DE";
    utterance.rate = 0.85;
    utterance.pitch = 1;
    utteranceRef.current = utterance;
    utterance.onstart = () => setPlaying(true);
    utterance.onend = () => setPlaying(false);
    utterance.onerror = () => setPlaying(false);
    window.speechSynthesis.speak(utterance);
  }, [text, playing]);

  const dim = size === "lg" ? "w-10 h-10" : size === "md" ? "w-9 h-9" : "w-7 h-7";
  const icon = size === "lg" ? "w-5 h-5" : "w-4 h-4";

  return (
    <button
      type="button"
      onClick={play}
      disabled={!text?.trim()}
      title={title}
      data-testid={testId || "speak-btn"}
      className={`${dim} inline-flex items-center justify-center rounded-full border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50 ${
        playing ? "ring-2 ring-[#0062a3]" : ""
      } ${className}`}
    >
      {playing ? <Loader2 className={`${icon} animate-spin`} /> : <Volume2 className={icon} strokeWidth={2.2} />}
    </button>
  );
}
