import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Asyst home">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <path d="M9 22V14M16 22V9M23 22v-5" className="stroke-primary-foreground" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span>Asyst</span>
    </Link>
  );
}
