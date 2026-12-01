import Link from "next/link";
import { redirect } from "next/navigation";
import { siteConfig } from "../../../../site.config";
import { claimAdmin, signOut } from "../actions";
import { supabaseServer } from "@/lib/supabase/server";

/** Everything under /admin except the login page: signed-in admins only. */
export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/admin/login");
  const { data: status } = await supabase.rpc("admin_status");

  if (!status?.is_admin) {
    return (
      <main className="mx-auto max-w-sm px-4 py-16">
        <h1 className="display text-3xl">Admin</h1>
        {status?.setup_open ? (
          <form action={claimAdmin} className="card mt-4 space-y-3 p-4">
            <p className="text-sm text-muted">No admin exists yet. Enter the one-time setup code to make this account the admin.</p>
            <input name="code" required autoComplete="off" placeholder="Setup code" className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono outline-none focus:border-foreground" />
            <button type="submit" className="w-full rounded-full bg-ink px-4 py-2 font-semibold text-on-ink">Become admin</button>
          </form>
        ) : (
          <p className="card mt-4 p-4 text-sm text-muted">This account is not an admin.</p>
        )}
        <form action={signOut} className="mt-3"><button type="submit" className="text-sm text-muted underline-offset-2 hover:underline">Sign out</button></form>
      </main>
    );
  }

  const links = [["/admin", "Find an entity"], ["/admin/categories", "Categories and weights"], ["/admin/labels", "Labels"], ["/admin/corrections", "Corrections"]];
  return (
    <div className="mx-auto max-w-5xl px-4 py-5">
      <header className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border pb-3">
        <Link href="/admin" className="text-lg font-extrabold uppercase tracking-tight">{siteConfig.name} <span className="font-light">admin</span></Link>
        <nav className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
          {links.map(([href, label]) => <Link key={href} href={href} className="text-muted hover:text-foreground">{label}</Link>)}
          <Link href="/en" className="text-muted hover:text-foreground">View site ↗</Link>
        </nav>
        <form action={signOut}><button type="submit" className="text-sm text-muted hover:text-foreground">Sign out</button></form>
      </header>
      {children}
    </div>
  );
}
