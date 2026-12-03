import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Sparkles } from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { Header } from "@/components/site/Header";
import { Footer } from "@/components/site/Footer";
import { BaleSupportButton } from "@/components/site/BaleSupportButton";
import { I18nProvider } from "@/lib/i18n";
import { CartProvider } from "@/lib/cart";
import { WishlistProvider } from "@/lib/wishlist";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Each content route, / included, sets its own head(). Never add og:image here.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ناب استور | NABSTORE" },
      { name: "description", content: "ناب استور؛ فروشگاه آنلاین قاب و لوازم جانبی گوشی، محصولات گربه و سگ و گجت‌های ترند." },
      { name: "author", content: "NABSTORE" },
      { name: "theme-color", content: "#1f5f68" },
      { property: "og:site_name", content: "NABSTORE" },
      { property: "og:title", content: "ناب استور | NABSTORE" },
      { property: "og:description", content: "قاب و لوازم جانبی گوشی، محصولات گربه و سگ و گجت‌های ترند." },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "fa_IR" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: import.meta.env["VITE_SUPABASE_URL"], crossOrigin: "anonymous" },
      { rel: "preconnect", href: "https://images.weserv.nl", crossOrigin: "anonymous" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        id: "nabstore-fonts",
        rel: "stylesheet",
        media: "print",
        href: "https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap",
      },
      { rel: "dns-prefetch", href: "//images.weserv.nl" },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: "(()=>{const l=document.getElementById('nabstore-fonts');if(!l)return;const apply=()=>{l.media='all'};if(l.sheet)apply();else l.addEventListener('load',apply,{once:true})})()" }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const isAdminRoute = useRouterState({ select: (state) => state.location.pathname.startsWith("/admin") });

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        {isAdminRoute ? (
          <main className="min-h-screen">
            <Outlet />
          </main>
        ) : (
          <WishlistProvider>
            <CartProvider>
              <div className="flex min-h-screen flex-col">
                <Header />
                <div
                  role="status"
                  aria-live="polite"
                  className="relative isolate overflow-hidden border-y border-[#c6e7e5] bg-gradient-to-l from-[#e7f7f5] via-[#f2fbfa] to-[#e8f1fb] px-4 py-3.5 text-[#164b50] shadow-sm"
                >
                  <div className="pointer-events-none absolute -left-8 -top-10 size-28 rounded-full bg-[#70c8bd]/20 blur-2xl" />
                  <div className="container-page relative flex items-center justify-center gap-3 sm:gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-white/80 text-[#16827d] shadow-sm ring-1 ring-[#b9e2dd]">
                      <Sparkles className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 text-center sm:text-right">
                      <p className="text-sm font-extrabold leading-6 sm:text-base">
                        ناب استور در حال آماده‌سازی تجربه‌ای بهتر برای شماست
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-[#477174] sm:text-sm">
                        به‌زودی با امکانات کامل‌تر در کنار شما هستیم؛ از شکیبایی‌تان سپاسگزاریم.
                      </p>
                    </div>
                    <span className="hidden shrink-0 rounded-full border border-[#a9d8d1] bg-white/75 px-3 py-1 text-xs font-bold text-[#26746e] sm:inline-flex">
                      به‌زودی
                    </span>
                  </div>
                </div>
                <main className="flex-1">
                  <Outlet />
                </main>
                <Footer />
                <BaleSupportButton />
              </div>
            </CartProvider>
          </WishlistProvider>
        )}
        <Toaster position="bottom-center" />
      </I18nProvider>
    </QueryClientProvider>
  );
}
