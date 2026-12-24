import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

type EventName = "page_view" | "product_view" | "click" | "add_to_cart" | "checkout_start";

function getSessionId() {
  try {
    let id = sessionStorage.getItem("nabstore-analytics-session");
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem("nabstore-analytics-session", id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function getDeviceType(): "mobile" | "tablet" | "desktop" {
  const ua = navigator.userAgent;
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobile|android|iphone|ipod/i.test(ua)) return "mobile";
  return "desktop";
}

function cleanPath(path: string) {
  return path.split("?")[0].split("#")[0].slice(0, 240) || "/";
}

function recordEvent(
  eventName: EventName,
  pagePath: string,
  properties: Record<string, string> = {},
  referrerHost: string | null = null,
) {
  const safeProperties = Object.fromEntries(
    Object.entries(properties).filter(([key, value]) =>
      ["product_id", "product_name", "label", "element", "href", "action"].includes(key)
      && typeof value === "string"
    ).map(([key, value]) => [key, value.slice(0, 160)]),
  );
  void (supabase as any).from("analytics_events").insert({
    session_id: getSessionId(),
    event_name: eventName,
    page_path: cleanPath(pagePath),
    referrer_host: referrerHost?.slice(0, 120) ?? null,
    device_type: getDeviceType(),
    properties: safeProperties,
  }).then(({ error }: { error: unknown }) => {
    if (error && import.meta.env.DEV) console.debug("Analytics event skipped", error);
  });
}

export function AnalyticsTracker() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    if (pathname.startsWith("/admin")) return;

    let referrerHost: string | null = null;
    try {
      const referrer = document.referrer ? new URL(document.referrer) : null;
      if (referrer && referrer.hostname !== window.location.hostname) referrerHost = referrer.hostname;
    } catch {
      referrerHost = null;
    }

    recordEvent("page_view", pathname, {}, referrerHost);

    if (/^\/product\//.test(pathname)) {
      const productId = decodeURIComponent(pathname.split("/").filter(Boolean).at(-1) ?? "");
      recordEvent("product_view", pathname, { product_id: productId, product_name: document.title.split("|")[0].trim() });
    }
    if (pathname === "/checkout") {
      recordEvent("checkout_start", pathname);
    }

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const element = target?.closest("a,button,[role='button'],[data-analytics-event]") as HTMLElement | null;
      if (!element || element.closest("[data-analytics-ignore]")) return;

      const label = (element.getAttribute("aria-label")
        || element.getAttribute("title")
        || element.innerText
        || "").replace(/\s+/g, " ").replace(/[0-9۰-۹]{5,}/g, "").trim().slice(0, 100);
      const href = element instanceof HTMLAnchorElement ? element.getAttribute("href") : null;
      const safeHref = href && !href.startsWith("javascript:") ? cleanPath(href) : "";
      const action = element.dataset.analyticsEvent;
      const isAddToCart = action === "add_to_cart" || /افزودن.{0,12}سبد|add.{0,12}cart/i.test(label);
      const eventName: EventName = isAddToCart ? "add_to_cart" : "click";

      recordEvent(eventName, pathname, {
        label,
        element: element.tagName.toLowerCase(),
        ...(safeHref ? { href: safeHref } : {}),
        ...(action ? { action } : {}),
      });
    };

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pathname]);

  return null;
}
