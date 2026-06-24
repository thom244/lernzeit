import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { X, Send, HelpCircle, Lightbulb } from "lucide-react";
import { articleColor } from "@/lib/articleColors";
import { SpeakButton } from "@/components/SpeakButton";

const MAX_QUESTIONS = 20;

function randomReinsertOffset() {
  return 2 + Math.floor(Math.random() * 4); // 2..5
}

/**
 * Overlay rendered above the invisible input to color text as the user types.
 * - Always: if the user typed der/die/das (followed by space), color that prefix.
 * - Hint mode ON: characters matching the correct word in order are tinted green; wrong ones red.
 */
function TypingOverlay({ value, correctGerman, correctArticle, hintMode }) {
  const v = value;
  if (!v) {
    return <span className="text-muted-foreground/50">Type translation...</span>;
  }

  const lowerV = v.toLowerCase();
  const correct = (correctGerman || "").toLowerCase();

  // detect typed article
  let typedArticle = "";
  let typedArtLen = 0;
  for (const a of ["der", "die", "das"]) {
    if (lowerV.startsWith(a) && (lowerV.length === a.length || lowerV[a.length] === " ")) {
      typedArticle = a;
      typedArtLen = a.length;
      break;
    }
  }

  const chars = [];
  for (let i = 0; i < v.length; i++) {
    let style = {};
    if (typedArtLen > 0 && i < typedArtLen) {
      style.color = articleColor(typedArticle);
      style.fontWeight = 700;
    } else if (hintMode && i < correct.length) {
      if (lowerV[i] === correct[i]) {
        style.color = "#407531";
      } else {
        style.color = "#c82936";
        style.textDecoration = "underline";
        style.textDecorationStyle = "wavy";
        style.textDecorationColor = "#c82936";
      }
    }
    chars.push(
      <span key={i} style={style}>{v[i] === " " ? "\u00A0" : v[i]}</span>
    );
  }
  return <>{chars}</>;
}

export default function Test() {
  const { sessionId } = useParams();
  const navigate = useNavigate();

  const [testId, setTestId] = useState(null);
  const [sessionName, setSessionName] = useState("");
  const [wordsMap, setWordsMap] = useState({});
  const [queue, setQueue] = useState([]);
  const [askedCount, setAskedCount] = useState(0);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedbackFlash, setFeedbackFlash] = useState(null);
  const [correctAnswer, setCorrectAnswer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [finished, setFinished] = useState(false);
  const [hintMode, setHintMode] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.post("/tests/start", { session_id: sessionId });
        setTestId(data.test_id);
        setSessionName(data.session_name);
        const map = {};
        data.words.forEach((w) => { map[w.id] = w; });
        setWordsMap(map);
        setQueue(data.words.map((w) => w.id));
      } catch (e) {
        toast.error(formatApiError(e));
        navigate("/");
      } finally { setLoading(false); }
    })();
  }, [sessionId, navigate]);

  const currentWord = useMemo(() => {
    const wid = queue[currentIdx];
    return wid ? wordsMap[wid] : null;
  }, [queue, currentIdx, wordsMap]);

  const totalUnique = Object.keys(wordsMap).length;
  const questionNumber = askedCount + 1;
  const progressPct = Math.round((askedCount / MAX_QUESTIONS) * 100);

  useEffect(() => { inputRef.current?.focus(); }, [currentIdx]);

  const advanceOrFinish = async (wasIncorrect) => {
    const nextAsked = askedCount + 1;

    let newQueue = queue.slice();
    if (wasIncorrect && nextAsked < MAX_QUESTIONS) {
      const offset = randomReinsertOffset();
      const insertPos = Math.min(newQueue.length, currentIdx + 1 + offset);
      newQueue.splice(insertPos, 0, queue[currentIdx]);
    }

    setQueue(newQueue);
    setAskedCount(nextAsked);
    setInput("");
    setFeedbackFlash(null);

    if (nextAsked >= MAX_QUESTIONS || currentIdx + 1 >= newQueue.length) {
      try { await api.post(`/tests/${testId}/finish`); } catch { /* ignore */ }
      setFinished(true);
      navigate(`/test/${testId}/results`);
      return;
    }
    setCurrentIdx((i) => i + 1);
  };

  const submit = async (skip = false) => {
    if (submitting || !currentWord) return;
    if (!skip && !input.trim()) return;
    setSubmitting(true);
    try {
      const { data } = await api.post("/tests/submit", {
        test_id: testId,
        word_id: currentWord.id,
        user_input: input,
        skipped: skip,
      });
      const wasIncorrect = skip || !data.is_correct;
      setCorrectAnswer(wasIncorrect ? currentWord.german_word : null);
      setFeedbackFlash(wasIncorrect ? "incorrect" : "correct");
      setTimeout(() => {
        setCorrectAnswer(null);
        advanceOrFinish(wasIncorrect);
      }, wasIncorrect ? 1800 : 380);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <Layout><div className="text-muted-foreground text-sm">Preparing test…</div></Layout>;
  }
  if (finished || !currentWord) {
    return <Layout><div className="text-muted-foreground text-sm">Finishing…</div></Layout>;
  }

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-8">
        {/* Top progress */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => navigate("/")} data-testid="quit-test-btn">
              <X className="w-4 h-4 mr-1" /> Quit
            </Button>
            <span className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">{sessionName}</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Lightbulb className={`w-4 h-4 ${hintMode ? "text-[#0062a3]" : "text-muted-foreground"}`} />
              <Label htmlFor="hint-mode" className="text-xs uppercase tracking-[0.18em] font-bold cursor-pointer">
                Hint
              </Label>
              <Switch
                id="hint-mode"
                checked={hintMode}
                onCheckedChange={setHintMode}
                data-testid="hint-mode-toggle"
              />
            </div>
            <span className="font-mono text-sm tabular-nums" data-testid="test-progress">
              {questionNumber}/{MAX_QUESTIONS} · {totalUnique} unique
            </span>
          </div>
        </div>
        <Progress value={progressPct} className="h-1" />

        {correctAnswer && (
          <div className="rounded-xl border border-[#c82936]/30 bg-[#c82936]/5 p-4 text-center animate-fade-in-up">
            <p className="text-xs uppercase tracking-[0.2em] font-bold text-muted-foreground mb-1">Correct answer</p>
            <p className="font-heading font-bold text-2xl">{correctAnswer}</p>
          </div>
        )}

        {/* Main test area */}
        <div
          key={`${currentWord.id}-${currentIdx}`}
          className={`rounded-2xl border border-border bg-card p-10 sm:p-14 text-center animate-fade-in-up ${
            feedbackFlash === "correct" ? "ring-2 ring-[#407531] pulse-success" :
            feedbackFlash === "incorrect" ? "ring-2 ring-[#c82936]" : ""
          }`}
          data-testid="test-card"
        >
          <p className="uppercase text-[10px] tracking-[0.3em] font-bold text-muted-foreground mb-4">
            Translate to German (with article)
          </p>
          <div className="flex items-center justify-center gap-3">
            <h2
              className="font-heading font-bold tracking-tight text-5xl sm:text-6xl leading-none"
              data-testid="test-romanian-word"
            >
              {currentWord.romanian_translation || <span className="text-muted-foreground">(no translation)</span>}
            </h2>
            <SpeakButton text={currentWord.german_word} size="md" testId="test-speak-btn" />
          </div>

          {/* Custom typing area with overlay for live colorization */}
          <div className="mt-10 max-w-md mx-auto">
            <div className="relative">
              <div
                aria-hidden
                className="absolute inset-0 h-14 px-4 flex items-center justify-center text-xl font-heading pointer-events-none whitespace-pre overflow-hidden"
              >
                <TypingOverlay
                  value={input}
                  correctGerman={currentWord.german_word}
                  correctArticle={currentWord.article}
                  hintMode={hintMode}
                />
              </div>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder=""
                className="w-full h-14 px-4 rounded-lg border border-input bg-transparent text-xl text-center font-heading text-transparent caret-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                disabled={submitting}
                onKeyDown={(e) => { if (e.key === "Enter") submit(false); }}
                data-testid="test-german-input"
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <p className="text-[11px] uppercase tracking-[0.2em] font-bold text-muted-foreground mt-3">
              {hintMode
                ? "Hint mode: correct chars highlighted live"
                : "Articles auto-color as you type"}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 mt-6 max-w-md mx-auto">
            <Button
              variant="outline"
              className="flex-1 h-12 rounded-lg"
              onClick={() => submit(true)}
              disabled={submitting}
              data-testid="test-dont-know-btn"
            >
              <HelpCircle className="w-4 h-4 mr-2" /> Don&apos;t know
            </Button>
            <Button
              className="flex-1 h-12 rounded-lg"
              onClick={() => submit(false)}
              disabled={submitting || !input.trim()}
              data-testid="test-verify-btn"
            >
              <Send className="w-4 h-4 mr-2" /> Verify
            </Button>
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Full feedback comes at the end. Wrong answers reappear later in this test.
        </p>
      </div>
    </Layout>
  );
}
