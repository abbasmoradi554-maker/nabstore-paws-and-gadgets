import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Activity, BarChart3, MousePointerClick, Package, RefreshCw, ShoppingCart, Users, Eye, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

type AnalyticsData = {
  totals: { sessions: number; page_views: number; clicks: number; product_views: number; add_to_cart: number; checkout_starts: number };
  daily: Array<{ day: string; sessions: number; page_views: number; clicks: number }>;
  top_pages: Array<{ page_path: string; views: number }>;
  top_clicks: Array<{ label: string; target: string; clicks: number }>;
  top_products: Array<{ product: string; views: number; add_to_cart: number }>;
  sources: Array<{ source: string; sessions: number }>;
  devices: Array<{ device_type: string; sessions: number }>;
};

const fa = (value: number) => new Intl.NumberFormat("fa-IR").format(value || 0);
const deviceLabels: Record<string, string> = { mobile: "موبایل", tablet: "تبلت", desktop: "دسکتاپ", unknown: "نامشخص" };

function Metric({ label, value, hint, icon: Icon }: { label: string; value: number; hint: string; icon: typeof Eye }) {
  return <div className="rounded-2xl border bg-card p-4">
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span>{label}</span><Icon className="size-4" /></div>
    <p className="mt-3 text-2xl font-extrabold tabular-nums">{fa(value)}</p>
    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
  </div>;
}

function Ranking({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  return <section className="rounded-2xl border bg-card p-4">
    <h3 className="mb-3 font-bold">{title}</h3>
    {children || <p className="text-sm text-muted-foreground">{empty}</p>}
  </section>;
}

export function AdminAnalyticsPage({ onBack }: { onBack: () => void }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error("session_missing");
      const rpcRequest = (supabase as any).rpc("admin_site_analytics", { p_days: days }) as Promise<{ data: unknown; error: { message?: string } | null }>;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const result = await Promise.race([
        rpcRequest,
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error("analytics_timeout")), 12000);
        }),
      ]).finally(() => { if (timeoutId) clearTimeout(timeoutId); });
      if (result.error || !result.data || typeof result.data !== "object") {
        throw new Error(result.error?.message || "analytics_response_invalid");
      }
      setData(result.data as AnalyticsData);
    } catch (err) {
      console.error("Admin analytics load failed", err);
      setError(err instanceof Error && err.message === "analytics_timeout"
        ? "پاسخ سرویس آمار در ۱۲ ثانیه نرسید. اتصال شبکه یا سرویس گزارش‌گیری را بررسی کنید."
        : "گزارش آمار دریافت نشد. نشست مدیر یا اتصال سرویس را بررسی و دوباره تلاش کنید.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  const maxDaily = useMemo(() => Math.max(1, ...(data?.daily ?? []).map((item) => Number(item.page_views))), [data]);
  const totals = data?.totals;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><BarChart3 className="size-5 text-primary" /><h1 className="text-2xl font-bold">آمار و رفتار بازدیدکنندگان</h1></div>
        <p className="mt-1 text-sm text-muted-foreground">گزارش اختصاصی رفتار بازدیدکنندگان ناب استور؛ بدون ثبت اطلاعات تماس و فرم‌ها</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="بازه گزارش" value={days} onChange={(event) => setDays(Number(event.target.value))} className="h-10 rounded-xl border bg-background px-3 text-sm">
          <option value={7}>۷ روز اخیر</option><option value={30}>۳۰ روز اخیر</option><option value={90}>۹۰ روز اخیر</option>
        </select>
        <Button type="button" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} /> به‌روزرسانی</Button>
        <Button type="button" variant="ghost" onClick={onBack}><ArrowRight className="size-4" /> بازگشت به سفارش‌ها</Button>
      </div>
    </div>

    {error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</div> : null}
    {loading && !data ? <div className="rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground">در حال دریافت آمار…</div> : null}
    {data && totals ? <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric label="نشست‌های تقریبی" value={totals.sessions} hint="شناسه موقت هر تب مرورگر؛ نه تعداد قطعی افراد" icon={Users} />
        <Metric label="بازدید صفحات" value={totals.page_views} hint="بازدید صفحات فروشگاه" icon={Eye} />
        <Metric label="کلیک‌های ثبت‌شده" value={totals.clicks} hint="روی لینک‌ها و دکمه‌های قابل کلیک" icon={MousePointerClick} />
        <Metric label="مشاهده محصول" value={totals.product_views} hint="ورود به صفحه جزئیات محصول" icon={Package} />
        <Metric label="افزودن به سبد" value={totals.add_to_cart} hint="کلیک روی دکمه افزودن به سبد" icon={ShoppingCart} />
        <Metric label="شروع تسویه‌حساب" value={totals.checkout_starts} hint="ورود به صفحه تسویه‌حساب" icon={Activity} />
      </div>

      <section className="rounded-2xl border bg-card p-4">
        <h3 className="mb-4 font-bold">روند روزانه بازدید</h3>
        {data.daily.length ? <div className="flex min-h-44 items-end gap-1 overflow-x-auto pb-2">
          {data.daily.map((item) => <div key={item.day} className="flex min-w-7 flex-1 flex-col items-center gap-1" title={`${item.day}: ${fa(Number(item.page_views))} بازدید`}>
            <span className="text-[10px] tabular-nums text-muted-foreground">{fa(Number(item.page_views))}</span>
            <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${Math.max(3, Number(item.page_views) / maxDaily * 112)}px` }} />
            <span className="text-[9px] text-muted-foreground">{new Date(item.day).toLocaleDateString("fa-IR", { day: "numeric", month: "short" })}</span>
          </div>)}
        </div> : <p className="text-sm text-muted-foreground">هنوز داده‌ای ثبت نشده است؛ پس از ورود بازدیدکنندگان، نمودار اینجا نمایش داده می‌شود.</p>}
      </section>

      <section className="rounded-2xl border bg-card p-4">
        <h3 className="mb-3 font-bold">قیف خرید</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            { label: "مشاهده محصول", value: totals.product_views },
            { label: "افزودن به سبد", value: totals.add_to_cart },
            { label: "شروع تسویه‌حساب", value: totals.checkout_starts },
          ].map((item, index) => <div key={item.label} className="rounded-xl bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">{item.label}</p><p className="mt-1 text-xl font-bold tabular-nums">{fa(item.value)}</p>
            {index > 0 ? <p className="mt-1 text-xs text-muted-foreground">{fa(index === 1 ? (totals.product_views ? Math.round(item.value / totals.product_views * 100) : 0) : (totals.add_to_cart ? Math.round(item.value / totals.add_to_cart * 100) : 0))}٪ نسبت به مرحله قبل</p> : null}
          </div>)}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">این نسبت‌ها بر پایه تعداد رویدادها هستند، نه کاربران یکتای عبورکرده از هر مرحله. تا زمانی که داده کافی جمع نشود، برای تصمیم قطعی استفاده نکن.</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Ranking title="پربازدیدترین صفحات" empty="هنوز بازدید صفحه‌ای ثبت نشده است.">
          {data.top_pages.length ? <div className="space-y-2">{data.top_pages.map((item) => <div key={item.page_path} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0"><span dir="ltr" className="min-w-0 truncate text-left">{item.page_path}</span><b className="tabular-nums">{fa(Number(item.views))}</b></div>)}</div> : null}
        </Ranking>
        <Ranking title="بیشترین کلیک‌ها" empty="هنوز کلیکی ثبت نشده است.">
          {data.top_clicks.length ? <div className="space-y-2">{data.top_clicks.map((item, index) => <div key={`${item.label}-${item.target}-${index}`} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0"><div className="min-w-0"><p className="truncate">{item.label}</p><p dir="ltr" className="truncate text-left text-xs text-muted-foreground">{item.target}</p></div><b className="tabular-nums">{fa(Number(item.clicks))}</b></div>)}</div> : null}
        </Ranking>
        <Ranking title="عملکرد محصولات" empty="با ثبت بازدید صفحات محصول، گزارش اینجا ظاهر می‌شود.">
          {data.top_products.length ? <div className="space-y-2">{data.top_products.map((item) => <div key={item.product} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0"><span className="min-w-0 truncate">{item.product}</span><span className="shrink-0 text-xs text-muted-foreground">بازدید {fa(Number(item.views))} · سبد {fa(Number(item.add_to_cart))}</span></div>)}</div> : null}
        </Ranking>
        <Ranking title="منابع ورود" empty="منبع ورودی هنوز مشخص نشده است.">
          {data.sources.length ? <div className="space-y-2">{data.sources.map((item) => <div key={item.source} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0"><span dir="ltr" className="truncate text-left">{item.source}</span><b className="tabular-nums">{fa(Number(item.sessions))}</b></div>)}</div> : null}
        </Ranking>
      </div>

      <section className="rounded-2xl border bg-card p-4">
        <h3 className="mb-3 font-bold">نوع دستگاه</h3>
        <div className="flex flex-wrap gap-3">{data.devices.map((item) => <div key={item.device_type} className="rounded-xl bg-muted/50 px-4 py-3"><span className="text-sm text-muted-foreground">{deviceLabels[item.device_type] ?? item.device_type}</span><b className="mr-3 tabular-nums">{fa(Number(item.sessions))}</b></div>)}</div>
      </section>
    </> : null}
    <p className="text-xs leading-6 text-muted-foreground">آمار از زمان انتشار این قابلیت شروع به جمع‌آوری می‌شود و اطلاعات گذشته را بازسازی نمی‌کند. داده‌ها تقریبی‌اند و ممکن است به‌دلیل مسدودکننده‌های تبلیغاتی، محدودیت مرورگر یا شبکه ثبت نشوند. اطلاعات شخصی مشتریان در این گزارش ذخیره نمی‌شود.</p>
  </div>;
}
