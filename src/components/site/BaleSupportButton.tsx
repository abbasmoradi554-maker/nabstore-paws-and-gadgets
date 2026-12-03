import { MessageCircle } from "lucide-react";

const BALE_SUPPORT_URL = "https://ble.ir/nab_95";

export function BaleSupportButton() {
  return (
    <a
      href={BALE_SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="ارتباط مستقیم با پشتیبانی ناب استور در پیام‌رسان بله"
      title="پشتیبانی ناب استور در بله"
      className="fixed bottom-5 end-5 z-50 inline-flex min-h-12 items-center gap-2 rounded-full bg-[#1688e8] px-4 py-3 text-sm font-bold text-white shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:bg-[#0878d7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1688e8] focus-visible:ring-offset-2"
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      <span>پشتیبانی در بله</span>
    </a>
  );
}
