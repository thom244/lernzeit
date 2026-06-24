import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus, Play, Trash2, BarChart3, BookOpen, Sparkles, LineChart } from "lucide-react";

function StatBlock({ label, value, accent }) {
  return (
    <div className="flex-1 min-w-[140px] p-5 rounded-xl border border-border bg-card">
      <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">{label}</p>
      <p className="font-heading font-bold text-3xl mt-2" style={accent ? { color: accent } : undefined}>{value}</p>
    </div>
  );
}

function SessionCard({ session, onDelete, onStart, onAdd, onStats }) {
  const pct = Math.min(100, session.word_count === 0 ? 0 : Math.round((session.mastered_count / session.word_count) * 100));
  return (
    <div className="rounded-xl border border-border bg-card p-6 lift-on-hover" data-testid="session-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-heading font-semibold text-xl tracking-tight">{session.name}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            {session.word_count} {session.word_count === 1 ? "word" : "words"}
            {session.avg_score > 0 && ` · avg ${session.avg_score}/100`}
          </p>
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" data-testid={`delete-session-${session.id}`}>
              <Trash2 className="w-4 h-4 text-muted-foreground" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete session?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the session &ldquo;{session.name}&rdquo; and all its words.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => onDelete(session.id)}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="mt-5">
        <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
          <span className="uppercase tracking-[0.2em] font-bold">Mastery</span>
          <span className="font-mono">{pct}%</span>
        </div>
        <Progress value={pct} className="h-2" />
        <p className="text-xs text-muted-foreground mt-1">
          {session.mastered_count}/{session.word_count} mastered
        </p>
      </div>
      <div className="flex gap-2 mt-5">
        <Button
          className="flex-1 h-10 rounded-lg"
          onClick={() => onStart(session.id)}
          disabled={session.word_count === 0}
          data-testid={`start-test-${session.id}`}
        >
          <Play className="w-4 h-4 mr-1" /> Start test
        </Button>
        <Button
          variant="outline"
          className="h-10 rounded-lg"
          onClick={() => onAdd(session.id)}
          data-testid={`add-word-${session.id}`}
        >
          <Plus className="w-4 h-4 mr-1" /> Add word
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-10 w-10 rounded-lg"
          onClick={() => onStats(session.id)}
          title="Session insights"
          data-testid={`session-stats-${session.id}`}
        >
          <LineChart className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

export default function Home() {
  const [sessions, setSessions] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newSessionName, setNewSessionName] = useState("");
  const [creating, setCreating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const navigate = useNavigate();

  const load = async () => {
    try {
      const [s, st] = await Promise.all([api.get("/sessions"), api.get("/stats/overview")]);
      setSessions(s.data);
      setStats(st.data);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const createSession = async (e) => {
    e?.preventDefault?.();
    if (!newSessionName.trim()) return;
    setCreating(true);
    try {
      const { data } = await api.post("/sessions", { name: newSessionName.trim() });
      toast.success("Session created");
      setNewSessionName("");
      setDialogOpen(false);
      navigate(`/session/${data.id}/add-word`);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setCreating(false);
    }
  };

  const deleteSession = async (id) => {
    try {
      await api.delete(`/sessions/${id}`);
      toast.success("Session deleted");
      load();
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  const startTest = async (id) => navigate(`/session/${id}/test`);
  const addWord = (id) => navigate(`/session/${id}/add-word`);
  const goStats = (id) => navigate(`/session/${id}/stats`);

  return (
    <Layout>
      <div className="space-y-12">
        {/* Header / hero */}
        <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div>
            <p className="uppercase text-xs tracking-[0.25em] font-bold text-muted-foreground mb-3">
              Dashboard
            </p>
            <h1 className="font-heading font-bold text-4xl sm:text-5xl tracking-tight leading-none">
              Was lernen wir heute?
            </h1>
            <p className="text-muted-foreground mt-3 max-w-xl">
              Pick a session to practice or create a new one. Adaptive repetition will resurface tricky words automatically.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-11 rounded-lg" onClick={() => navigate("/statistics")} data-testid="dashboard-stats-btn">
              <BarChart3 className="w-4 h-4 mr-2" /> Statistics
            </Button>
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button className="h-11 rounded-lg px-6" data-testid="dashboard-add-session-btn">
                  <Plus className="w-4 h-4 mr-2" /> New session
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Start a new session</DialogTitle>
                  <DialogDescription>Give it a memorable name. Then add the words you want to practice.</DialogDescription>
                </DialogHeader>
                <form onSubmit={createSession} className="space-y-4">
                  <div>
                    <Label htmlFor="session-name">Session name</Label>
                    <Input
                      id="session-name"
                      value={newSessionName}
                      onChange={(e) => setNewSessionName(e.target.value)}
                      placeholder="e.g. Kitchen Vocabulary"
                      className="mt-1 h-12"
                      data-testid="new-session-name-input"
                    />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={creating || !newSessionName.trim()} className="h-11 rounded-lg" data-testid="create-session-submit">
                      {creating ? "Creating…" : "Create & add words"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </section>

        {/* Stats overview */}
        {stats && (
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="stats-summary">
            <StatBlock label="Total words" value={stats.total_words} />
            <StatBlock label="Mastered" value={stats.mastered} accent="#407531" />
            <StatBlock label="Accuracy" value={`${stats.accuracy}%`} accent="#0062a3" />
            <StatBlock label="Streak" value={`${stats.streak_days}d`} accent="#c82936" />
          </section>
        )}

        {/* Sessions */}
        <section data-testid="dashboard-sessions">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-muted-foreground" />
              <h2 className="font-heading font-semibold text-2xl tracking-tight">Your sessions</h2>
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-6 h-44 animate-pulse" />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-12 text-center" data-testid="empty-state">
              <Sparkles className="w-8 h-8 mx-auto text-muted-foreground" />
              <h3 className="font-heading font-semibold text-xl mt-4">No sessions yet</h3>
              <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto">
                Create your first session to start adding German words and practicing.
              </p>
              <Button className="mt-5 h-11 rounded-lg" onClick={() => setDialogOpen(true)}>
                <Plus className="w-4 h-4 mr-2" /> Create your first session
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {sessions.map((s) => (
                <SessionCard key={s.id} session={s} onDelete={deleteSession} onStart={startTest} onAdd={addWord} onStats={goStats} />
              ))}
            </div>
          )}
        </section>
      </div>
    </Layout>
  );
}
