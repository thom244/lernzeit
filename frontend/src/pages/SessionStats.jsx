import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { ArrowLeft, Award, Target, Play, Plus, BookOpen, ClipboardCheck } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";
import { articleColor } from "@/lib/articleColors";
import { SpeakButton } from "@/components/SpeakButton";

function Stat({ icon: Icon, label, value, color }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4" style={color ? { color } : undefined} />
        <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">{label}</p>
      </div>
      <p className="font-heading font-bold text-3xl mt-2" style={color ? { color } : undefined}>{value}</p>
    </div>
  );
}

function scoreColor(score) {
  if (score >= 85) return "#407531";
  if (score >= 60) return "#0062a3";
  return "#c82936";
}

export default function SessionStats() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get(`/sessions/${sessionId}/stats`);
        setData(res.data);
      } catch (e) { toast.error(formatApiError(e)); navigate("/"); }
      finally { setLoading(false); }
    })();
  }, [sessionId, navigate]);

  if (loading || !data) {
    return <Layout><div className="text-muted-foreground text-sm">Loading…</div></Layout>;
  }

  const { session, totals, score_history, per_word } = data;
  const chartData = (score_history || []).map((p, i) => ({
    i: i + 1,
    score: p.score,
  }));

  return (
    <Layout>
      <div className="space-y-10">
        <div>
          <Link to="/" className="text-xs uppercase tracking-[0.22em] font-bold text-muted-foreground inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="w-3 h-3" /> Back to dashboard
          </Link>
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mt-3">
            <div>
              <p className="uppercase text-xs tracking-[0.25em] font-bold text-muted-foreground mb-1">Session insights</p>
              <h1 className="font-heading font-bold text-4xl sm:text-5xl tracking-tight">{session.name}</h1>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 rounded-lg" onClick={() => navigate(`/session/${sessionId}/add-word`)} data-testid="ss-add-word-btn">
                <Plus className="w-4 h-4 mr-2" /> Add words
              </Button>
              <Button className="h-11 rounded-lg" onClick={() => navigate(`/session/${sessionId}/test`)} disabled={totals.words === 0} data-testid="ss-start-test-btn">
                <Play className="w-4 h-4 mr-2" /> Start test
              </Button>
            </div>
          </div>
        </div>

        <section className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="ss-totals">
          <Stat icon={BookOpen} label="Words" value={totals.words} />
          <Stat icon={Award} label="Mastered" value={totals.mastered} color="#407531" />
          <Stat icon={Target} label="Accuracy" value={`${totals.accuracy}%`} color="#0062a3" />
          <Stat icon={ClipboardCheck} label="Tests taken" value={totals.tests_taken} />
          <Stat icon={Target} label="Avg score" value={totals.avg_score} color={scoreColor(totals.avg_score)} />
        </section>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-heading font-semibold text-xl tracking-tight">Score trend</h2>
          <p className="text-xs text-muted-foreground">Every answer in chronological order</p>
          <div className="mt-6" style={{ minHeight: 280 }}>
            {chartData.length === 0 ? (
              <div className="h-[280px] grid place-items-center text-sm text-muted-foreground">
                Practice this session to see your trend.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={chartData} margin={{ top: 10, right: 12, bottom: 0, left: -16 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                  <XAxis dataKey="i" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} domain={[0, 100]} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--popover))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "0.5rem",
                      fontSize: "12px",
                    }}
                  />
                  <Line type="monotone" dataKey="score" stroke="#0062a3" strokeWidth={2.5} dot={{ r: 3, fill: "#0062a3" }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-6" data-testid="ss-per-word">
          <h2 className="font-heading font-semibold text-xl tracking-tight">Word breakdown</h2>
          <p className="text-xs text-muted-foreground">Sorted by lowest average score</p>
          {per_word.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6">No words yet.</p>
          ) : (
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-border">
                    <th className="py-2 pr-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">German</th>
                    <th className="py-2 px-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Romanian</th>
                    <th className="py-2 px-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Attempts</th>
                    <th className="py-2 px-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Avg</th>
                    <th className="py-2 px-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Mastery</th>
                  </tr>
                </thead>
                <tbody>
                  {per_word.map((w) => {
                    const mastered = w.repetitions >= 3 && w.last_score >= 80;
                    const masteryPct = Math.min(100, (w.repetitions / 5) * 100);
                    return (
                      <tr key={w.id} className="border-b border-border last:border-0" data-testid={`ss-word-${w.id}`}>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-heading font-semibold">
                              {w.article && (
                                <span style={{ color: articleColor(w.article) }}>{w.article} </span>
                              )}
                              {w.base_word || w.german_word.replace(new RegExp(`^${w.article}\\s+`, "i"), "")}
                            </span>
                            <SpeakButton text={w.german_word} testId={`ss-speak-${w.id}`} />
                          </div>
                        </td>
                        <td className="py-3 px-3 text-muted-foreground truncate max-w-[180px]">{w.romanian_translation}</td>
                        <td className="py-3 px-3 font-mono">{w.attempts}</td>
                        <td className="py-3 px-3">
                          {w.attempts > 0 ? (
                            <span className="font-mono font-bold" style={{ color: scoreColor(w.avg_score) }}>
                              {w.avg_score}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 min-w-[140px]">
                          <div className="flex items-center gap-2">
                            <Progress value={masteryPct} className="h-1.5 flex-1" />
                            {mastered && <Award className="w-4 h-4 shrink-0" style={{ color: "#407531" }} />}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </Layout>
  );
}
