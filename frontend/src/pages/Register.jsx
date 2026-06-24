import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { BookOpen } from "lucide-react";

export default function Register() {
  const { register, user } = useAuth();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  React.useEffect(() => { if (user) navigate("/", { replace: true }); }, [user, navigate]);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 6) { toast.error("Password must be at least 6 characters"); return; }
    setLoading(true);
    const res = await register(email, password, name);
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
            "linear-gradient(135deg, rgba(64,117,49,0.85), rgba(0,98,163,0.6) 60%, rgba(200,41,54,0.7)), url('https://images.pexels.com/photos/6159262/pexels-photo-6159262.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940')",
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
              Start your journey
            </p>
            <h1 className="font-heading font-bold tracking-tight text-4xl lg:text-5xl leading-tight">
              Articles. Mastered.
            </h1>
            <p className="mt-4 max-w-md opacity-90">
              Learn German vocabulary with Romanian translations, intelligent scoring and adaptive repetition.
            </p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center p-8">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-6 animate-fade-in-up">
          <div>
            <p className="uppercase text-xs tracking-[0.25em] font-bold text-muted-foreground mb-2">
              New account
            </p>
            <h2 className="font-heading font-bold text-3xl tracking-tight">Create account</h2>
          </div>
          <div className="space-y-3">
            <div>
              <Label htmlFor="name">Name (optional)</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)}
                className="h-12 mt-1" data-testid="register-name-input" />
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} className="h-12 mt-1"
                data-testid="register-email-input" />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" required value={password} minLength={6}
                onChange={(e) => setPassword(e.target.value)} className="h-12 mt-1"
                data-testid="register-password-input" />
            </div>
          </div>
          <Button type="submit" className="w-full h-12 rounded-lg" disabled={loading}
            data-testid="register-submit-button">
            {loading ? "Creating…" : "Create account"}
          </Button>
          <p className="text-sm text-muted-foreground text-center">
            Already have an account?{" "}
            <Link to="/login" className="font-medium underline underline-offset-4" data-testid="goto-login">
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
