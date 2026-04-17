import { APP_NAME, APP_TAGLINE } from "@/lib/constants";

export function NewsForgeHeader() {
  return (
    <header className="w-full border-b border-nf-border" style={{ borderBottomColor: "var(--nf-accent)" }}>
      <div className="max-w-[860px] mx-auto px-4 py-6">
        <div className="flex items-center gap-2.5">
          {/* Red square logo mark */}
          <div
            className="w-5 h-5 rounded-sm flex-shrink-0"
            style={{ backgroundColor: "var(--nf-accent)" }}
            aria-hidden="true"
          />
          <span
            className="text-2xl font-bold tracking-tight"
            style={{ color: "var(--nf-text-primary)" }}
          >
            {APP_NAME}
          </span>
        </div>
        <p
          className="text-[13px] mt-1 ml-[30px]"
          style={{ color: "var(--nf-text-secondary)" }}
        >
          {APP_TAGLINE}
        </p>
      </div>
    </header>
  );
}
