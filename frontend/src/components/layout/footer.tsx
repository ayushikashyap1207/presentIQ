import { Link } from "@tanstack/react-router";
import { ShieldCheck, Sparkles } from "lucide-react";
import { APP_NAME } from "@/constants";

export function Footer() {
  return (
    <footer className="mt-24 border-t bg-card/30 backdrop-blur">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
        <div>
          <div className="flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-md [background-image:var(--gradient-primary)]">
              <Sparkles className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="font-semibold">{APP_NAME}</span>
          </div>
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            Account-isolated AI coaching. Your recordings, reports, and progress stay private to your account.
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-[color:var(--success)]" /> JWT-protected · password hashed
          </p>
        </div>
        {[
          { title: "Product", links: [["Dashboard", "/dashboard"], ["Solo practice", "/recorder"], ["Progress", "/analytics"], ["Sessions", "/sessions"], ["Reports", "/reports"]] },
          { title: "Account", links: [["Profile", "/profile"], ["Settings", "/settings"], ["Sign in", "/login"], ["Create account", "/register"]] },
          { title: "How it works", links: [["Record a session", "/recorder"], ["Gap analysis", "/dashboard"], ["Improvement tracking", "/analytics"]] },
        ].map((col) => (
          <div key={col.title}>
            <h4 className="text-sm font-semibold">{col.title}</h4>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {col.links.map(([label, href]) => (
                <li key={label}>
                  <Link to={href} className="hover:text-foreground">{label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-5 sm:flex-row sm:px-6 lg:px-8">
          <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} {APP_NAME}. All rights reserved.</p>
          <p className="text-xs text-muted-foreground">Signals scored, not personalities judged.</p>
        </div>
      </div>
    </footer>
  );
}
