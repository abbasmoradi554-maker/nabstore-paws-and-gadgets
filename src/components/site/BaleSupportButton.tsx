import { Mail, MessageCircleMore, Sparkles } from "lucide-react";

const BALE_SUPPORT_URL = "https://ble.ir/nab_95";
const SUPPORT_EMAIL = "abbasmoradi554@gmail.com";

export function BaleSupportButton() {
  return (
    <details className="group fixed bottom-5 end-5 z-50">
      <summary
        aria-label="راه‌های ارتباط با پشتیبانی ناب استور"
        title="پشتیبانی ناب استور"
        className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 rounded-full border border-white/25 bg-gradient-to-br from-[#27a5f5] via-[#1688e8] to-[#0867c7] px-4 py-2.5 text-sm font-extrabold text-white shadow-[0_8px_28px_rgba(22,136,232,0.38)] ring-1 ring-[#1688e8]/20 transition duration-200 hover:-translate-y-1 hover:shadow-[0_12px_34px_rgba(22,136,232,0.48)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1688e8] focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden"
      >
        <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-white/20 shadow-inner ring-1 ring-white/35 transition-transform duration-200 group-hover:scale-105">
          <MessageCircleMore className="size-[21px] stroke-[2.4]" aria-hidden="true" />
          <Sparkles className="absolute -end-1 -top-1 size-3.5 fill-white text-white drop-shadow" aria-hidden="true" />
        </span>
        <span className="leading-none">پشتیبانی</span>
        <span className="ms-0.5 size-2 rounded-full bg-emerald-300 shadow-[0_0_0_3px_rgba(255,255,255,0.16)]" aria-hidden="true" />
      </summary>

      <div className="absolute bottom-[calc(100%+12px)] end-0 grid min-w-56 gap-2 rounded-2xl border bg-card p-2.5 text-card-foreground shadow-xl ring-1 ring-black/5">
        <a
          href={BALE_SUPPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-sky-100 text-sky-700"><MessageCircleMore className="size-5" /></span>
          <span>پیام در بله</span>
        </a>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-emerald-100 text-emerald-700"><Mail className="size-5" /></span>
          <span>ارسال ایمیل</span>
        </a>
      </div>
    </details>
  );
}
