// PROTOTYPE — throwaway. Floating bottom-centre bar for flipping between
// prototype variants with ?variant=. Arrow keys cycle too. Dev builds only.

import { useEffect, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function PrototypeSwitcher({
  variants,
  current,
  cookieName,
  children,
}: {
  variants: { key: string; name: string }[];
  current: string;
  /** Remembers the variant across navigations that drop ?variant=. */
  cookieName?: string;
  children?: ReactNode;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const index = Math.max(
    0,
    variants.findIndex((v) => v.key === current)
  );

  function go(delta: number) {
    const next = variants[(index + delta + variants.length) % variants.length];
    if (cookieName) {
      document.cookie = `${cookieName}=${next.key}; path=/; SameSite=Lax`;
    }
    const params = new URLSearchParams(searchParams);
    params.set("variant", next.key);
    setSearchParams(params, { replace: true, preventScrollReset: true });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const el = document.activeElement as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      )
        return;
      go(e.key === "ArrowLeft" ? -1 : 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!import.meta.env.DEV) return null;

  const v = variants[index];
  return (
    <div className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-full bg-zinc-900 px-2 py-1.5 text-sm text-white shadow-2xl ring-1 ring-white/10">
      <button
        onClick={() => go(-1)}
        aria-label="Previous variant"
        className="rounded-full p-1 hover:bg-white/15"
      >
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-56 text-center">
        <span className="font-bold">{v.key}</span>{" "}
        <span className="text-white/80">({v.name})</span>
      </span>
      <button
        onClick={() => go(1)}
        aria-label="Next variant"
        className="rounded-full p-1 hover:bg-white/15"
      >
        <ChevronRight className="size-4" />
      </button>
      {children && (
        <span className="flex items-center gap-3 border-l border-white/20 pr-2 pl-3">
          {children}
        </span>
      )}
    </div>
  );
}
