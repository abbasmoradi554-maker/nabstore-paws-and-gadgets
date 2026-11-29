import { useEffect, useState } from "react";
import { ClipboardList, LoaderCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getAdminReturnRequests, updateAdminReturnRequestStatus } from "@/lib/admin.functions";

type ReturnRequest = {
  id: string;
  order_id: string;
  user_id: string;
  reason: string;
  details: string;
  status: string;
  created_at: string;
  updated_at: string;
};

type RelatedOrder = {
  id: string;
  order_code: string;
  customer_name: string;
  mobile: string;
  total_toman: number;
};

const statusLabels: Record<string, string> = {
  pending_review: "در انتظار بررسی",
  approved: "تأیید مرجوعی",
  rejected: "رد درخواست",
  received: "کالای مرجوعی دریافت شد",
  refunded: "بازگشت وجه انجام شد",
  closed: "بسته‌شده",
};

const statusOptions = Object.entries(statusLabels);
const money = (value: number) => new Intl.NumberFormat("fa-IR").format(value) + " تومان";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function AdminReturnsPage({ onBack }: { onBack?: () => void }) {
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [orders, setOrders] = useState<RelatedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.access_token) throw new Error("admin_session_missing");
      const result = await getAdminReturnRequests({ data: { accessToken: data.session.access_token, offset: 0 } });
      setRequests(result.requests as ReturnRequest[]);
      setOrders(result.orders as RelatedOrder[]);
      setLoadError(false);
    } catch (error) {
      console.error("Admin return requests load failed", error);
      setLoadError(true);
      toast.error("دریافت درخواست‌های مرجوعی انجام نشد؛ دوباره تلاش کنید.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const updateStatus = async (requestId: string, status: string) => {
    setUpdatingId(requestId);
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session?.access_token) throw new Error("admin_session_missing");
      const result = await updateAdminReturnRequestStatus({
        data: {
          accessToken: data.session.access_token,
          requestId,
          status: status as "pending_review" | "approved" | "rejected" | "received" | "refunded" | "closed",
        },
      });
      setRequests((current) => current.map((request) =>
        request.id === requestId ? { ...request, status: result.request.status } : request
      ));
      toast.success("وضعیت درخواست مرجوعی به‌روزرسانی شد.");
    } catch (error) {
      console.error("Admin return request update failed", error);
      toast.error("تغییر وضعیت درخواست انجام نشد.");
    } finally {
      setUpdatingId(null);
    }
  };

  const orderById = new Map(orders.map((order) => [order.id, order]));

  return (
    <section className="container-page max-w-6xl py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-primary-soft p-3 text-primary"><ClipboardList className="size-6" /></div>
          <div>
            <h1 className="text-2xl font-bold">مدیریت درخواست‌های مرجوعی</h1>
            <p className="mt-1 text-sm text-muted-foreground">بررسی درخواست مشتری و ثبت نتیجه رسیدگی</p>
          </div>
        </div>
        <div className="flex gap-2">
          {onBack ? <Button type="button" variant="outline" onClick={onBack}>بازگشت به سفارش‌ها</Button> : null}
          <Button type="button" variant="outline" onClick={() => void load(true)} disabled={refreshing}>
            <RefreshCw className={refreshing ? "size-4 animate-spin" : "size-4"} /> تازه‌سازی
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-5 animate-spin" /> در حال دریافت درخواست‌ها…</div>
      ) : loadError ? (
        <div className="rounded-2xl border border-destructive/30 bg-card p-8 text-center text-sm text-destructive">دریافت اطلاعات ناموفق بود. از تازه‌سازی استفاده کنید.</div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <ClipboardList className="mx-auto size-9 text-muted-foreground" />
          <p className="mt-3 font-semibold">درخواستی برای مرجوعی ثبت نشده است.</p>
          <p className="mt-1 text-sm text-muted-foreground">درخواست‌های ثبت‌شده توسط مشتریان در این بخش نمایش داده می‌شوند.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {requests.map((request) => {
            const order = orderById.get(request.order_id);
            return (
              <article key={request.id} className="grid gap-4 rounded-2xl border bg-card p-4 sm:p-5 lg:grid-cols-[1fr_240px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold" dir="ltr">{order?.order_code ?? request.order_id}</span>
                    <span className="rounded-full bg-muted px-2.5 py-1 text-xs">{statusLabels[request.status] ?? request.status}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                    <span>{order?.customer_name ?? "مشتری"}</span>
                    {order?.mobile ? <span dir="ltr">{order.mobile}</span> : null}
                    {order ? <span>{money(order.total_toman)}</span> : null}
                    <span>{formatDate(request.created_at)}</span>
                  </div>
                  <p className="mt-3 text-sm"><b>دلیل درخواست:</b> {request.reason}</p>
                  {request.details ? <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{request.details}</p> : null}
                </div>
                <div className="grid content-start gap-2">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor={"return-status-" + request.id}>وضعیت رسیدگی</label>
                  <select
                    id={"return-status-" + request.id}
                    value={request.status}
                    disabled={updatingId === request.id}
                    onChange={(event) => void updateStatus(request.id, event.target.value)}
                    className="h-11 rounded-xl border bg-background px-3 text-sm"
                  >
                    {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  {updatingId === request.id ? <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin" /> در حال ذخیره…</span> : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-xs leading-6 text-muted-foreground">ثبت وضعیت «بازگشت وجه انجام شد» فقط وضعیت پیگیری را ثبت می‌کند و به‌معنای انجام خودکار تراکنش بانکی نیست.</p>
    </section>
  );
}
