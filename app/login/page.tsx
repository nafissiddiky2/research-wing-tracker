"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { supabase } from "@/hooks/use-work-session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteHeader } from "@/components/site-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { FieldPair, SELECT_CLASS } from "@/components/fields/field-select";
import type { ResearchField } from "@/lib/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function LoginPage() {
  const router = useRouter();
  const [isSignUp, setIsSignUp] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [primary, setPrimary] = useState<ResearchField | "">("");
  const [secondary, setSecondary] = useState<ResearchField | "">("");
  const [requestedRole, setRequestedRole] = useState<"RA" | "RE" | "RP">("RA");
  const [submitting, setSubmitting] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) {
        router.replace("/dashboard");
      }
    });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSignUp && !primary) {
      toast.error("Choose at least one research field.");
      return;
    }
    setSubmitting(true);

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName,
              primary_field: primary,
              secondary_field: secondary || null,
              requested_role: requestedRole,
            },
          },
        });
        if (error) throw error;

        if (data.session) {
          toast.success("Account created! Redirecting to dashboard…");
          router.replace("/dashboard");
        } else {
          setVerifyEmail(email);
          setIsSignUp(false);
          setPassword("");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        router.replace("/dashboard");
      }
    } catch (err) {
      toast.error((err as Error).message || "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgot() {
    if (!email) {
      toast.error("Enter your email first.");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) toast.error(error.message);
    else toast.success("Password reset link sent. Check your email.");
  }

  return (
    <>
      <SiteHeader />
      <div className="flex min-h-[70vh] items-center justify-center p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm space-y-4 rounded-lg border p-6 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold">
                {isSignUp ? "Create account" : "Sign in"}
              </h1>
              <p className="text-sm text-muted-foreground">Research Wing Work Tracker</p>
            </div>
            <ThemeToggle />
          </div>

          {isSignUp && (
            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full name</Label>
              <Input
                id="fullName"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {isSignUp && (
            <div className="space-y-1.5">
              <Label htmlFor="role">Role you are applying for</Label>
              <select
                id="role"
                className={SELECT_CLASS}
                value={requestedRole}
                onChange={(e) => setRequestedRole(e.target.value as "RA" | "RE" | "RP")}
              >
                <option value="RA">Research Assistant</option>
                <option value="RE">Research Engineer</option>
                <option value="RP">Principal Researcher</option>
              </select>
              <p className="text-xs text-muted-foreground">
                An executive must approve this. Until then you start as Research Assistant.
              </p>
            </div>
          )}

          {isSignUp && (
            <FieldPair
              primary={primary}
              secondary={secondary}
              onChange={(p, s) => {
                setPrimary(p);
                setSecondary(s);
              }}
            />
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "Please wait…" : isSignUp ? "Sign up" : "Sign in"}
          </Button>

          <button
            type="button"
            onClick={() => setIsSignUp((prev) => !prev)}
            className="w-full text-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {isSignUp ? "Already have an account? Sign in" : "Need an account? Sign up"}
          </button>

          {!isSignUp && (
            <button
              type="button"
              onClick={handleForgot}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Forgot password?
            </button>
          )}
        </form>
      </div>

      <Dialog open={verifyEmail !== null} onOpenChange={(open) => !open && setVerifyEmail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify your email</DialogTitle>
            <DialogDescription>
              We sent a verification link to <strong>{verifyEmail}</strong>. Go to your email, open
              the message, and follow the link to activate your account. Then come back here and
              sign in.
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Can&apos;t find it? Check your spam or junk folder. It can take a minute or two to
            arrive.
          </p>
          <DialogFooter>
            <Button onClick={() => setVerifyEmail(null)}>OK, I&apos;ll check my email</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}