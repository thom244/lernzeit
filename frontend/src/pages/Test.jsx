import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { X, Send, HelpCircle } from "lucide-react";

const MAX_QUESTIONS = 20;

function randomReinsertOffset() {
  return 2 + Math.floor(Math.random() * 4); // 2..5
}

export default function Test() {
  const { sessionId } = useParams();
  const navigate = useNavigate();

  const [testId, setTestId] = useState(null);
  const [sessionName, setSessionName] = useState("");
  const [wordsMap, setWordsMap] = useState({}); // id -> word object
  const [queue, setQueue] = useState([]); // array of word ids (can repeat)
  const [askedCount, setAskedCount] = useState(0); // questions answered so far
  const [currentIdx, setCurrentIdx] = useState(0); // index into queue
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedbackFlash, setFeedbackFlash] = useState(null); // 'correct' | 'incorrect' | null (no text per spec)
  const [loading, setLoading] = useState(true);
  const [finished, setFinished] = useState(false);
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
  }, [sessionId]);

  const currentWord = useMemo(() => {
    const wid = queue[currentIdx];
    return wid ? wordsMap[wid] : null;
  }, [queue, currentIdx, wordsMap]);

  const totalUnique = Object.keys(wordsMap).length;
  const questionNumber = askedCount + 1;
  const progressPct = totalUnique === 0 ? 0 : Math.round((askedCount / Math.min(MAX_QUESTIONS, totalUnique * 2)) * 100);

  useEffect(() => { inputRef.current?.focus(); }, [currentIdx]);

  const advanceOrFinish = async (wasIncorrect) => {
    const nextAsked = askedCount + 1;

    let newQueue = queue.slice();
    if (wasIncorrect && nextAsked < MAX_QUESTIONS) {
      // Reinsert current word 2-5 positions after current
      const offset = randomReinsertOffset();
      const insertPos = Math.min(newQueue.length, currentIdx + 1 + offset);
      newQueue.splice(insertPos, 0, queue[currentIdx]);
    }

    setQueue(newQueue);
    setAskedCount(nextAsked);
    setInput("");
    setFeedbackFlash(null);

    if (nextAsked >= MAX_QUESTIONS || currentIdx + 1 >= newQueue.length) {
      // Finish
      try {
        await api.post(`/tests/${testId}/finish`);
      } catch { /* ignore */ }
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
      setFeedbackFlash(wasIncorrect ? "incorrect" : "correct");
      setTimeout(() => advanceOrFinish(wasIncorrect), 380);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Layout>
        <div className="text-muted-foreground text-sm">Preparing test…</div>
      </Layout>
    );
  }
  if (finished || !currentWord) {
    return (
      <Layout>
        <div className="text-muted-foreground text-sm">Finishing…</div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-10">
        {/* Top progress */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => navigate("/")} data-testid="quit-test-btn">
              <X className="w-4 h-4 mr-1" /> Quit
            </Button>
            <span className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">{sessionName}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm tabular-nums" data-testid="test-progress">
              {questionNumber}/{Math.min(MAX_QUESTIONS, totalUnique * 2)} · {totalUnique} unique
            </span>
          </div>
        </div>
        <Progress value={progressPct} className="h-1" />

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
          <h2
            className="font-heading font-bold tracking-tight text-5xl sm:text-6xl leading-none"
            data-testid="test-romanian-word"
          >
            {currentWord.romanian_translation || <span className="text-muted-foreground">(no translation)</span>}
          </h2>

          <div className="mt-10 max-w-md mx-auto">
            <Input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="der …"
              className="h-14 text-xl text-center font-heading"
              disabled={submitting}
              onKeyDown={(e) => { if (e.key === "Enter") submit(false); }}
              data-testid="test-german-input"
              autoFocus
            />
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
          Feedback is shown only at the end. Wrong answers will reappear later in this test.
        </p>
      </div>
    </Layout>
  );
}
