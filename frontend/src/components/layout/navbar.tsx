import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { LogOut, Menu, Moon, Sun, Sparkles, X, WifiOff } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { NAV_LINKS, APP_NAME } from "@/constants";
import { useAuthStore, useThemeStore } from "@/store";
import { cn } from "@/lib/utils";

function initials(name?: string | null, email?: string) {
  const source = (name || email || "U").trim();
  if (source.includes(" ")) {
    return source
      .split(/\s+/)
      .slice(0, 2)
      .map((n) => n[0]?.toUpperCase() || "")
      .join("");
  }
  return source.slice(0, 2).toUpperCase();
}

export function Navbar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const { theme, toggle } = useThemeStore();
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const backendOnline = useAuthStore((s) => s.backendOnline);
  const logout = useAuthStore((s) => s.logout);
  const [open, setOpen] = useState(false);

  const authenticated = status === "authenticated" && !!user;
  const displayName = user?.full_name || user?.email || "Account";
  const avatar = initials(user?.full_name, user?.email);

  const handleLogout = () => {
    logout();
    setOpen(false);
    navigate({ to: "/" });
  };

  return (
    <header className="sticky top-0 z-50">
      <div className="glass-strong border-b">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to={authenticated ? "/dashboard" : "/"} className="group flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg [background-image:var(--gradient-primary)] shadow-glow">
              <Sparkles className="h-4 w-4 text-primary-foreground" />
            </div>
            <span className="text-lg font-semibold tracking-tight">{APP_NAME}</span>
            {backendOnline === false && authenticated && (
              <span className="ml-1 hidden items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive sm:inline-flex">
                <WifiOff className="h-3 w-3" /> Offline
              </span>
            )}
          </Link>

          {authenticated && (
            <nav className="hidden items-center gap-1 md:flex">
              {NAV_LINKS.map((l) => {
                const active = pathname === l.to || pathname.startsWith(l.to + "/");
                return (
                  <Link
                    key={l.to}
                    to={l.to}
                    className={cn(
                      "relative rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                      active && "text-foreground",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-active"
                        className="absolute inset-0 -z-10 rounded-md bg-accent/60"
                        transition={{ type: "spring", stiffness: 400, damping: 30 }}
                      />
                    )}
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={toggle}>
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            {authenticated ? (
              <>
                <Link to="/profile" aria-label="Profile" className="hidden sm:block" title={displayName}>
                  <div className="grid h-8 w-8 place-items-center rounded-full [background-image:var(--gradient-violet)] text-xs font-semibold text-primary-foreground ring-2 ring-background">
                    {avatar}
                  </div>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sign out"
                  title="Sign out"
                  className="hidden sm:inline-flex"
                  onClick={handleLogout}
                >
                  <LogOut className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="md:hidden"
                  onClick={() => setOpen((o) => !o)}
                  aria-label="Open menu"
                >
                  {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                  <Link to="/login">Sign in</Link>
                </Button>
                <Button asChild variant="hero" size="sm">
                  <Link to="/register">Get started</Link>
                </Button>
              </>
            )}
          </div>
        </div>

        {open && authenticated && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="border-t md:hidden"
          >
            <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3">
              {[...NAV_LINKS, { to: "/profile", label: "Profile" }, { to: "/settings", label: "Settings" }].map(
                (l) => (
                  <Link
                    key={l.to}
                    to={l.to}
                    onClick={() => setOpen(false)}
                    className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    {l.label}
                  </Link>
                ),
              )}
              <button
                onClick={handleLogout}
                className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-destructive hover:bg-destructive/10"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </header>
  );
}
