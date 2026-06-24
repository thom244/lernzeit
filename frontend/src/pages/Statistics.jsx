import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { toast } from "sonner";
import { ArrowLeft, Award, Target, Flame, BookOpen } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";
import { articleColor } from "@/lib/articleColors";

function Stat({ icon: Icon, label, value, color }) {
  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4" style={color ? { color } : { color: "var(--muted-foreground)" }} />
        <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">{label}</p>
      </div>
      <p className="font-heading font-bold text-4xl mt-3" style={color ? { color } : undefined}>{value}</p>
    </div>
  );
}

export default function Statistics() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/stats/overview");
        setStats(data);
      } catch (e) { toast.error(formatApiError(e)); }
      finally { setLoading(false); }
    })();
  }, []);

  if (loading || !stats) {
    return <Layout><div className="text-muted-foreground text-sm">Loading statistics…</div></Layout>;
  }

  const chartData = (stats.score_history || []).map((p, i) => ({
    i: i + 1,
    score: p.score,
    when: p.timestamp?.slice(5, 10) || "",
  }));

  return (
    <Layout>
      <div className="space-y-10">
        <div>
          <Link to="/" className="text-xs uppercase tracking-[0.22em] font-bold text-muted-foreground inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="w-3 h-3" /> Back to dashboard
          </Link>
          <h1 className="font-heading font-bold text-4xl sm:text-5xl tracking-tight mt-3">Statistics</h1>
          <p className="text-muted-foreground mt-2">Track your progress and find words to focus on.</p>
        </div>

        <section className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="stats-grid">
          <Stat icon={BookOpen} label="Total words" value={stats.total_words} />
          <Stat icon={Award} label="Mastered" value={stats.mastered} color="#407531" />
          <Stat icon={Target} label="Accuracy" value={`${stats.accuracy}%`} color="#0062a3" />
          <Stat icon={Flame} label="Streak" value={`${stats.streak_days}d`} color="#c82936" />
        </section>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-heading font-semibold text-xl tracking-tight">Score history</h2>
          <p className="text-xs text-muted-foreground">Last {chartData.length} answers</p>
          <div className="h-72 mt-6" style={{ minHeight: 280 }}>
            {chartData.length === 0 ? (
              <div className="h-full grid place-items-center text-sm text-muted-foreground">
                No data yet — finish a test to see your trend.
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
                    labelFormatter={(l) => `#${l}`}
                  />
                  <Line type="monotone" dataKey="score" stroke="#0062a3" strokeWidth={2.5} dot={{ r: 3, fill: "#0062a3" }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="font-heading font-semibold text-xl tracking-tight">Hardest words</h2>
          <p className="text-xs text-muted-foreground">Words with the lowest average score</p>
          {stats.hardest_words?.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6">Practice more to see your hardest words here.</p>
          ) : (
            <ul className="divide-y divide-border mt-4" data-testid="hardest-words-list">
              {stats.hardest_words.map((w) => (
                <li key={w.word_id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-3">
                    <span className="font-heading font-semibold">
                      {w.article && (
                        <span style={{ color: articleColor(w.article) }}>{w.article} </span>
                      )}
                      {w.correct_answer.replace(new RegExp(`^${w.article}\\s+`, "i"), "")}
                    </span>
                    <span className="text-sm text-muted-foreground truncate">— {w.romanian_translation}</span>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono font-bold text-sm" style={{ color: w.avg_score >= 60 ? "#0062a3" : "#c82936" }}>
                      {w.avg_score}/100
                    </span>
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest">{w.attempts} attempts</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Layout>
  );
}
