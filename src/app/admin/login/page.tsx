"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

/** Sign in, or create the account the first time. Becoming the admin needs the one-time setup code on the next screen. */
export default function AdminLogin() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage(null);
    const supabase = supabaseBrowser();
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMessage(error.message);
      else { router.push("/admin"); router.refresh(); }
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) setMessage(error.message);
      else if (data.session) { router.push("/admin"); router.refresh(); }
      else { setMessage("Account created. Open the confirmation email from Supabase and click the link (it may land on an error page; that is fine), then sign in here."); setMode("signin"); }
    }
    setBusy(false);
  }

  const input = "w-full rounded-xl border border-border bg-surface px-3 py-2 text-base outline-none focus:border-foreground";
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4">
      <h1 className="display text-3xl">Admin</h1>
      <form onSubmit={submit} className="card mt-4 space-y-3 p-4">
        <label className="block text-sm font-medium">Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${input} mt-1`} /></label>
        <label className="block text-sm font-medium">Password<input type="password" required minLength={10} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} mt-1`} /></label>
        <button type="submit" disabled={busy} className="w-full rounded-full bg-ink px-4 py-2 font-semibold text-on-ink disabled:opacity-50">{mode === "signin" ? "Sign in" : "Create account"}</button>
        {message && <p role="status" className="text-sm text-muted">{message}</p>}
      </form>
      <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(null); }} className="mt-3 text-sm text-muted underline-offset-2 hover:underline">
        {mode === "signin" ? "First time here? Create the admin account" : "Already have an account? Sign in"}
      </button>
    </main>
  );
}
