import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ArrowLeft, Check, Plus, Loader2 } from "lucide-react";
import { GermanWord, ArticleBadge } from "@/components/GermanWord";
import { SpeakButton } from "@/components/SpeakButton";

export default function AddWord() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [german, setGerman] = useState("");
  const [translation, setTranslation] = useState("");
  const [translating, setTranslating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [words, setWords] = useState([]);
  const translateTimer = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const [s, w] = await Promise.all([
          api.get(`/sessions/${sessionId}`),
          api.get(`/sessions/${sessionId}/words`),
        ]);
        setSession(s.data);
        setWords(w.data);
      } catch (e) { toast.error(formatApiError(e)); }
    })();
  }, [sessionId]);

  // Debounced translation
  useEffect(() => {
    if (translateTimer.current) clearTimeout(translateTimer.current);
    const text = german.trim();
    if (!text || text.length < 2) { setTranslation(""); return; }
    translateTimer.current = setTimeout(async () => {
      setTranslating(true);
      try {
        const { data } = await api.post("/translate", { text });
        setTranslation(data.translation || "");
      } catch (e) {
        setTranslation("");
      } finally { setTranslating(false); }
    }, 500);
    return () => translateTimer.current && clearTimeout(translateTimer.current);
  }, [german]);

  const save = async (keepGoing = true) => {
    if (!german.trim()) {
      if (!keepGoing) { navigate("/"); }
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post("/words", {
        session_id: sessionId,
        german_word: german.trim(),
        romanian_translation: translation || null,
      });
      setWords((w) => [data, ...w]);
      toast.success("Word saved");
      if (keepGoing) {
        setGerman("");
        setTranslation("");
        inputRef.current?.focus();
      } else {
        navigate("/");
      }
    } catch (e) {
      toast.error(formatApiError(e));
    } finally { setSaving(false); }
  };

  return (
    <Layout>
      <div className="space-y-8">
        <div>
          <Link to="/" className="text-xs uppercase tracking-[0.22em] font-bold text-muted-foreground inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="w-3 h-3" /> Back to dashboard
          </Link>
          <h1 className="font-heading font-bold text-4xl tracking-tight mt-3">
            Add words {session && <span className="text-muted-foreground">· {session.name}</span>}
          </h1>
          <p className="text-muted-foreground mt-2">Type the German word with its article (e.g. <span className="font-mono">der Tisch</span>). We&apos;ll auto-translate to Romanian.</p>
        </div>

        <div className="grid lg:grid-cols-2 gap-8">
          <div className="rounded-xl border border-border bg-card p-6 space-y-5">
            <div>
              <Label htmlFor="german">German word</Label>
              <Input
                id="german"
                ref={inputRef}
                value={german}
                onChange={(e) => setGerman(e.target.value)}
                placeholder="der Tisch"
                className="h-14 text-lg mt-1 font-heading"
                autoFocus
                data-testid="add-word-german-input"
                onKeyDown={(e) => { if (e.key === "Enter" && translation) save(true); }}
              />
            </div>
            <div>
              <Label>Romanian translation</Label>
              <div
                className="mt-1 h-14 px-4 rounded-lg border border-border bg-secondary/40 flex items-center text-lg font-heading"
                data-testid="add-word-romanian-preview"
              >
                {translating ? (
                  <span className="text-muted-foreground flex items-center gap-2 text-base"><Loader2 className="w-4 h-4 animate-spin" /> Translating…</span>
                ) : translation ? (
                  <span>{translation}</span>
                ) : (
                  <span className="text-muted-foreground text-base">Auto-translated as you type</span>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                onClick={() => save(true)}
                disabled={saving || !german.trim()}
                className="flex-1 h-12 rounded-lg"
                data-testid="add-word-save-and-another"
              >
                <Plus className="w-4 h-4 mr-2" /> Save & add another
              </Button>
              <Button
                variant="outline"
                onClick={() => save(false)}
                disabled={saving}
                className="flex-1 h-12 rounded-lg"
                data-testid="add-word-save-session"
              >
                <Check className="w-4 h-4 mr-2" /> Finish session
              </Button>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-heading font-semibold text-xl">Words in this session</h2>
              <span className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">{words.length} total</span>
            </div>
            {words.length === 0 ? (
              <p className="text-sm text-muted-foreground py-10 text-center">Nothing yet — add your first word.</p>
            ) : (
              <ul className="divide-y divide-border max-h-[420px] overflow-y-auto" data-testid="added-words-list">
                {words.map((w) => (
                  <li key={w.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ArticleBadge article={w.article} />
                      <GermanWord word={w.german_word} article={w.article} baseWord={w.base_word} size="md" />
                      <SpeakButton text={w.german_word} testId={`speak-${w.id}`} />
                    </div>
                    <span className="text-sm text-muted-foreground truncate max-w-[40%] text-right">{w.romanian_translation}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}
