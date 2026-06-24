import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api, { formatApiError } from "@/lib/api";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { ArticleBadge } from "@/components/GermanWord";
import { SpeakButton } from "@/components/SpeakButton";
import { articleColor } from "@/lib/articleColors";

/** Render the user's input with mismatched characters highlighted vs the correct base word. */
function DiffText({ user, correct }) {
  const u = (user || "").toLowerCase();
  const c = (correct || "").toLowerCase();
  if (!u) return <span className="text-muted-foreground italic">(no input)</span>;
  const out = [];
  const maxLen = Math.max(u.length, c.length);
  for (let i = 0; i < u.length; i++) {
    const ok = i < c.length && u[i] === c[i];
    out.push(
      <span
        key={i}
        className={ok ? "" : "bg-[#c82936]/15 text-[#c82936] dark:text-[#ff7a82] rounded-sm px-[1px]"}
      >
        {user[i]}
      </span>
    );
  }
  if (u.length < c.length) {
    out.push(
      <span key="missing" className="bg-[#c82936]/15 text-[#c82936] dark:text-[#ff7a82] rounded-sm px-[1px]">
        {"·".repeat(maxLen - u.length)}
      </span>
    );
  }
  return <>{out}</>;
}

function scoreColor(score) {
  if (score >= 85) return "#407531";
  if (score >= 60) return "#0062a3";
  return "#c82936";
}

export default function Results() {
  const { testId } = useParams();
  const navigate = useNavigate();
  const [test, setTest] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get(`/tests/${testId}`);
        setTest(data);
      } catch (e) {
        toast.error(formatApiError(e));
        navigate("/");
      } finally { setLoading(false); }
    })();
  }, [testId, navigate]);

  if (loading || !test) {
    return <Layout><div className="text-muted-foreground text-sm">Loading results…</div></Layout>;
  }

  const answers = test.answers || [];
  const correctCount = answers.filter((a) => a.score >= 85).length;

  return (
    <Layout>
      <div className="space-y-8">
        <div>
          <Link to="/" className="text-xs uppercase tracking-[0.22em] font-bold text-muted-foreground inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="w-3 h-3" /> Back to dashboard
          </Link>
          <h1 className="font-heading font-bold text-4xl sm:text-5xl tracking-tight mt-3">Results</h1>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">Average</p>
            <p className="font-heading font-bold text-4xl mt-2" style={{ color: scoreColor(test.avg_score) }}>
              {test.avg_score}<span className="text-xl text-muted-foreground">/100</span>
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">Questions</p>
            <p className="font-heading font-bold text-4xl mt-2">{answers.length}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">Correct (≥85)</p>
            <p className="font-heading font-bold text-4xl mt-2" style={{ color: "#407531" }}>{correctCount}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="uppercase text-[10px] tracking-[0.22em] font-bold text-muted-foreground">Accuracy</p>
            <p className="font-heading font-bold text-4xl mt-2">
              {answers.length ? Math.round((correctCount / answers.length) * 100) : 0}%
            </p>
            <Progress value={answers.length ? (correctCount / answers.length) * 100 : 0} className="mt-3 h-1.5" />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card overflow-hidden" data-testid="results-list">
          <table className="w-full text-sm">
            <thead className="bg-secondary/50 border-b border-border">
              <tr className="text-left">
                <th className="px-4 py-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Romanian</th>
                <th className="px-4 py-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Correct German</th>
                <th className="px-4 py-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground">Your answer</th>
                <th className="px-4 py-3 font-medium uppercase tracking-[0.18em] text-[10px] text-muted-foreground text-right">Score</th>
              </tr>
            </thead>
            <tbody>
              {answers.map((a, i) => {
                const correctParts = (a.correct_answer || "").split(/\s+/);
                const correctArticle = (a.article || "").toLowerCase();
                const correctBase = correctParts[0]?.toLowerCase() === correctArticle ? correctParts.slice(1).join(" ") : a.correct_answer;
                const userParts = (a.user_input || "").toLowerCase().split(/\s+/);
                const userArticle = userParts[0] && ["der","die","das"].includes(userParts[0]) ? userParts[0] : "";
                const userBase = userArticle ? userParts.slice(1).join(" ") : (a.user_input || "");
                const articleOk = userArticle === correctArticle;
                return (
                  <tr key={i} className="border-b border-border last:border-0" data-testid={`result-row-${i}`}>
                    <td className="px-4 py-4 font-heading font-medium">{a.romanian_translation}</td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <span className="font-heading font-semibold">
                          {correctArticle && (
                            <span style={{ color: articleColor(correctArticle) }}>{correctArticle} </span>
                          )}
                          <span>{correctBase}</span>
                        </span>
                        <SpeakButton text={a.correct_answer} testId={`speak-result-${i}`} />
                      </div>
                    </td>
                    <td className="px-4 py-4 font-mono">
                      {a.skipped ? (
                        <span className="italic text-muted-foreground">skipped</span>
                      ) : (
                        <span>
                          {userArticle && (
                            <span
                              className={articleOk ? "" : "bg-[#c82936]/15 rounded-sm px-1"}
                              style={{ color: articleColor(userArticle) || undefined }}
                            >
                              {userArticle}{" "}
                            </span>
                          )}
                          <DiffText user={userBase} correct={correctBase} />
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right" data-testid={`review-item-score-${i}`}>
                      <span
                        className="inline-flex items-center justify-center min-w-[3.25rem] h-8 rounded-lg font-mono font-bold text-sm"
                        style={{
                          color: scoreColor(a.score),
                          backgroundColor: `${scoreColor(a.score)}15`,
                        }}
                      >
                        {a.score}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" className="h-11 rounded-lg" onClick={() => navigate(`/session/${test.session_id}/test`)}>
            <RotateCcw className="w-4 h-4 mr-2" /> Retake
          </Button>
          <Button className="h-11 rounded-lg" onClick={() => navigate("/")}>Back to dashboard</Button>
        </div>
      </div>
    </Layout>
  );
}
