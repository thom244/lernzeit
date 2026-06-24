import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { BookOpen } from "lucide-react";

export default function Login() {
  const { login, user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  React.useEffect(() => { if (user) navigate("/", { replace: true }); }, [user, navigate]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    const res = await login(email, password);
    setLoading(false);
    if (!res.ok) toast.error(res.error);
    else navigate("/", { replace: true });
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-background">
      <div
        className="hidden lg:block bg-cover bg-center relative"
        style={{
          backgroundImage:
            "linear-gradient(135deg, rgba(0,98,163,0.85) 0%, rgba(200,41,54,0.55) 60%, rgba(64,117,49,0.75) 100%), url('https://images.pexels.com/photos/6159262/pexels-photo-6159262.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940')",
        }}
      >
        <div className="absolute inset-0 p-12 flex flex-col justify-between text-white">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-lg bg-white text-black grid place-items-center">
              <BookOpen className="w-4 h-4" strokeWidth={2.5} />
            </div>
            <span className="font-heading font-bold text-xl">Lernzeit</span>
          </div>
          <div>
            <p className="uppercase text-xs tracking-[0.25em] font-bold opacity-80 mb-3">
              German · Romanian · Mastery
            </p>
            <h1 className="font-heading font-bold tracking-tight text-4xl lg:text-5xl leading-tight">
              Type. Repeat. Remember.
            </h1>
            <p className="mt-4 max-w-md opacity-90">
              Adaptive vocabulary practice powered by spaced repetition and intelligent typo detection.
            </p>
            <div className="flex gap-2 mt-6">
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest" style={{ backgroundColor: "#0062a3" }}>der</span>
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest" style={{ backgroundColor: "#c82936" }}>die</span>
              <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest" style={{ backgroundColor: "#407531" }}>das</span>
            </div>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center p-8">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-6 animate-fade-in-up">
          <div>
            <p className="uppercase text-xs tracking-[0.25em] font-bold text-muted-foreground mb-2">
              Welcome back
            </p>
            <h2 className="font-heading font-bold text-3xl tracking-tight">Sign in</h2>
          </div>
          <div className="space-y-3">
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} className="h-12 mt-1"
                data-testid="login-email-input" />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" required value={password}
                onChange={(e) => setPassword(e.target.value)} className="h-12 mt-1"
                data-testid="login-password-input" />
            </div>
          </div>
          <Button type="submit" className="w-full h-12 rounded-lg" disabled={loading}
            data-testid="login-submit-button">
            {loading ? "Signing in…" : "Sign in"}
          </Button>
          <p className="text-sm text-muted-foreground text-center">
            No account?{" "}
            <Link to="/register" className="font-medium underline underline-offset-4" data-testid="goto-register">
              Create one
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
