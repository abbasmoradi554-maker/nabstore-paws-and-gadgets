import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Public catalog reader.
 * Uses only the publishable key; RLS limits this query to active products.
 * Admin/service-role credentials are intentionally not required for storefront reads.
 */
export const listActiveProducts = createServerFn({ method: "GET" }).handler(async () => {
  const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"];
  const publishableKey = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!supabaseUrl || !publishableKey) {
    console.error("[catalog] Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY at build time");
    throw new Error("products_configuration_missing");
  }

  // Cache only the public active-products REST response at the Cloudflare edge.
  // A 30-second TTL limits price/stock staleness. Requests carrying any other
  // Authorization value, non-product endpoints, and non-GET requests bypass it.
  const workerCache = (globalThis as typeof globalThis & {
    caches?: CacheStorage & { default?: Cache };
  }).caches?.default;
  const supabaseOrigin = new URL(supabaseUrl).origin;

  const catalogFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const isPublicCatalogRequest =
      request.method === "GET" &&
      url.origin === supabaseOrigin &&
      url.pathname === "/rest/v1/products" &&
      url.searchParams.get("active") === "eq.true" &&
      request.headers.get("authorization") === `Bearer ${publishableKey}`;

    if (!workerCache || !isPublicCatalogRequest) {
      return fetch(request);
    }

    // Use this site's own zone for the synthetic cache key. The query string
    // distinguishes catalog selections without putting credentials in the key.
    const cacheKey = new Request(
      `https://nab-store.ir/__nabstore_catalog_cache__/products?${url.searchParams.toString()}`,
    );

    try {
      const cached = await workerCache.match(cacheKey);
      if (cached) return cached;
    } catch {
      // Cache is an optimization only; a cache error must never break checkout
      // or prevent the storefront from loading its catalog.
    }

    const response = await fetch(request);
    if (response.ok && !response.headers.has("set-cookie")) {
      try {
        const headers = new Headers(response.headers);
        headers.set("Cache-Control", "public, max-age=30");
        const cacheableResponse = new Response(response.clone().body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
        await workerCache.put(cacheKey, cacheableResponse);
      } catch {
        // Fail open and return the live Supabase response if edge caching fails.
      }
    }

    return response;
  };

  const supabase = createClient<Database>(supabaseUrl, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: catalogFetch,
    },
  });

  const { data, error } = await supabase
    .from("products")
    .select("id,name,price,old_price,stock_quantity,category,subcategory,short,description,specs,options,images,tags,added_order,updated_at")
    .eq("active", true)
    .order("added_order", { ascending: false })
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("listActiveProducts failed", error.message);
    throw new Error("products_load_failed");
  }

  return { products: data ?? [] };
});
