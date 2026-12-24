import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const ADMIN_EMAIL = "abbasmoradi554@gmail.com";

async function admin(accessToken: string) {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("supabase_configuration_missing");

  const db = createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // Verify the access-token signature from cached JWKS where supported.
  // Unlike getUser(), getClaims() avoids a separate Auth API round-trip on every admin request.
  const { data, error } = await db.auth.getClaims(accessToken);
  const email = String(data?.claims?.email ?? "").trim().toLowerCase();
  if (error || !data?.claims?.sub || email !== ADMIN_EMAIL) {
    throw new Error("admin_forbidden");
  }
  return db;
}


const tokenSchema = z.object({
  accessToken: z.string().min(20).max(4096),
});

const ordersInputSchema = tokenSchema.extend({
  offset: z.number().int().min(0).max(100000).default(0),
});

const updateSchema = tokenSchema.extend({
  orderId: z.string().uuid(),
  status: z.enum(["pending_review", "pending", "confirmed", "processing", "shipped", "delivered", "cancelled"]),
});

const returnRequestsInputSchema = tokenSchema.extend({
  offset: z.number().int().min(0).max(100000).default(0),
});

const updateReturnRequestSchema = tokenSchema.extend({
  requestId: z.string().uuid(),
  status: z.enum(["pending_review", "approved", "rejected", "received", "refunded", "closed"]),
});

async function requireAdmin(accessToken: string) {
  return admin(accessToken);
}

export const getAdminOrderSummary = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await requireAdmin(data.accessToken);
    const { data: summary, error } = await db.rpc("admin_order_summary");
    if (error || !summary || typeof summary !== "object") {
      console.error("getAdminOrderSummary failed", error?.message);
      throw new Error("admin_order_summary_failed");
    }
    return { summary: summary as {
      orders_total: number;
      pending_orders: number;
      processing_orders: number;
      delivered_orders: number;
      cancelled_orders: number;
      non_cancelled_total_toman: number;
      orders_last_30_days: number;
    } };
  });

export const getAdminOrders = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => ordersInputSchema.parse(input))
  .handler(async ({ data }) => {
    const supabaseAdmin = await requireAdmin(data.accessToken);
    const { data: orders, error } = await supabaseAdmin
      .from("orders")
      .select("id, order_code, customer_name, mobile, province, city, address, postal_code, notes, items, total_toman, shipping_toman, status, created_at")
      .order("created_at", { ascending: false })
      .range(data.offset, data.offset + 49);

    if (error) {
      console.error("getAdminOrders failed", error.message);
      throw new Error("admin_orders_failed");
    }

    return { orders: orders ?? [] };
  });

export const getAdminReturnRequests = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => returnRequestsInputSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await requireAdmin(data.accessToken);
    const { data: requests, error } = await db
      .from("return_requests")
      .select("id, order_id, user_id, reason, details, status, created_at, updated_at")
      .order("created_at", { ascending: false })
      .range(data.offset, data.offset + 49);

    if (error) {
      console.error("getAdminReturnRequests failed", error.message);
      throw new Error("admin_return_requests_failed");
    }

    const orderIds = [...new Set((requests ?? []).map((request) => request.order_id))];
    let orders: Array<{
      id: string; order_code: string; customer_name: string; mobile: string; total_toman: number;
    }> = [];
    if (orderIds.length > 0) {
      const { data: relatedOrders, error: ordersError } = await db
        .from("orders")
        .select("id, order_code, customer_name, mobile, total_toman")
        .in("id", orderIds);
      if (ordersError) {
        console.error("getAdminReturnRequests order lookup failed", ordersError.message);
        throw new Error("admin_return_orders_failed");
      }
      orders = relatedOrders ?? [];
    }

    return { requests: requests ?? [], orders };
  });

export const updateAdminReturnRequestStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => updateReturnRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await requireAdmin(data.accessToken);
    const { data: request, error } = await db
      .from("return_requests")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.requestId)
      .select("id, status")
      .single();

    if (error || !request) {
      console.error("updateAdminReturnRequestStatus failed", error?.message);
      throw new Error("admin_return_update_failed");
    }

    return { request };
  });

export const updateAdminOrderStatus = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => updateSchema.parse(input))
  .handler(async ({ data }) => {
    const supabaseAdmin = await requireAdmin(data.accessToken);
    const { data: order, error } = await supabaseAdmin.rpc("admin_update_order_status", {
      p_order_id: data.orderId,
      p_status: data.status,
    });

    if (error || !order || typeof order !== "object" || !("id" in order) || !("status" in order)) {
      console.error("updateAdminOrderStatus failed", error?.message);
      throw new Error(error?.message?.includes("insufficient_stock") ? "insufficient_stock" : error?.message?.includes("product_not_available") ? "product_not_available" : "admin_update_failed");
    }

    return { order: order as { id: string; status: string } };
  });


const analyticsInputSchema = tokenSchema.extend({
  days: z.number().int().min(1).max(90).default(30),
});

export const getAdminSiteAnalytics = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => analyticsInputSchema.parse(input))
  .handler(async ({ data }) => {
    const db = await requireAdmin(data.accessToken);
    const { data: analytics, error } = await db.rpc("admin_site_analytics", { p_days: data.days });
    if (error || !analytics || typeof analytics !== "object") {
      console.error("getAdminSiteAnalytics failed", error?.message);
      throw new Error("admin_site_analytics_failed");
    }
    return { analytics };
  });
