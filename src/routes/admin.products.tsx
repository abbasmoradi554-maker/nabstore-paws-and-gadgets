import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import {
  CheckCircle2, Eye, EyeOff, ImagePlus, LoaderCircle, LogOut, Package,
  Plus, RefreshCw, Save, Search, ShieldCheck, Archive, X, Download,
} from "lucide-react";
import { toast } from "sonner";
import { toCsv } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { optimizedProductImage } from "@/lib/catalog";
import { archiveAdminProduct, listAdminProducts, saveAdminProduct } from "@/lib/products-admin.functions";

export const Route = createFileRoute("/admin/products")({
  // Redirect before rendering so a direct URL never falls through to the
  // order dashboard or depends on a client-side effect during hydration.
  beforeLoad: () => {
    throw redirect({ to: "/admin", search: { tab: "products", recovery: false } });
  },
  component: LegacyProductsAdminRedirect,
  head: () => ({ meta: [{ title: "مدیریت محصولات | ناب استور" }, { name: "robots", content: "noindex,nofollow" }] }),
});

type Localized = { fa: string; en: string };
type Product = {
  id: string; name: Localized; price: number; old_price: number | null; stock_quantity: number | null;
  category: string; subcategory: string | null; short: Localized; description: Localized;
  specs: Array<{ label: Localized; value: Localized }>;
  options: Array<{ type: "model" | "color" | "size" | "design"; values: Localized[] }>;
  tags: Array<"trending" | "pick" | "recommended">;
  added_order: number; images: string[]; active: boolean;
};

const categories = [
  ["phone-cases", "قاب و لوازم جانبی"], ["food-water", "غذا و آبخوری"],
  ["toys", "اسباب‌بازی"], ["collars", "قلاده و اکسسوری"],
  ["hygiene", "بهداشت"], ["beds-carriers", "تخت و حمل"], ["gadgets", "گجت‌ها"],
];
const LOW_STOCK_THRESHOLD = 5;
const tagLabels: Record<string, string> = {
  trending: "ترند", pick: "انتخاب ناب", recommended: "پیشنهادی",
};
const blank = (): Product => ({
  id: "", name: { fa: "", en: "" }, price: 1, old_price: null, stock_quantity: null,
  category: "phone-cases", subcategory: null,
  short: { fa: "", en: "" }, description: { fa: "", en: "" },
  specs: [], options: [], tags: [], added_order: 0, images: [], active: true,
});
const inputClass = "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10";
const areaClass = "w-full rounded-xl border border-input bg-background p-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10";

function withTimeout<T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> {
  let timer: number | undefined;
  return Promise.race([
    Promise.resolve(promise),
    new Promise<T>((_, reject) => { timer = window.setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => { if (timer !== undefined) window.clearTimeout(timer); });
}

/** Compress new product images in the browser before sending them to Storage.
 * Originals already stored in the bucket are left untouched. */
async function prepareProductImage(file: File): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\\.[^.]+$/, "") || "product-image";
    return new File([blob], `${baseName}.webp`, { type: "image/webp", lastModified: Date.now() });
  } catch {
    // Keep the original if this browser cannot decode or convert the image.
    return file;
  } finally {
    bitmap?.close();
  }
}

async function uploadLargeImageWithTus(
  file: File,
  objectPath: string,
  accessToken: string,
): Promise<void> {
  const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"];
  const apiKey = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!supabaseUrl || !apiKey) throw new Error("storage_configuration_missing");

  const projectUrl = new URL(supabaseUrl);
  const storageHost = projectUrl.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co");
  const endpoint = `${projectUrl.protocol}//${storageHost}/storage/v1/upload/resumable`;
  const encodeMetadata = (value: string) =>
    btoa(Array.from(new TextEncoder().encode(value), (byte) => String.fromCharCode(byte)).join(""));
  const metadata: [string, string][] = [
    ["bucketName", "product-images"],
    ["objectName", objectPath],
    ["contentType", file.type],
    ["cacheControl", "31536000"],
    ["metadata", JSON.stringify({})],
  ];
  const encodedMetadata = metadata.map(([key, value]) => `${key} ${encodeMetadata(value)}`).join(",");

  const headers = {
    apikey: apiKey,
    authorization: `Bearer ${accessToken}`,
    "Tus-Resumable": "1.0.0",
  };
  const request = async (
    url: string,
    method: string,
    extraHeaders: Record<string, string> = {},
    body?: BodyInit,
    timeoutMs = 120000,
  ) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        method,
        headers: { ...headers, ...extraHeaders },
        ...(body !== undefined ? { body } : {}),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timer);
    }
  };

  const created = await request(endpoint, "POST", {
    "Upload-Length": String(file.size),
    "Upload-Metadata": encodedMetadata,
    "x-upsert": "false",
  });
  if (!created.ok) throw new Error(`tus_create_failed_${created.status}: ${(await created.text()).slice(0, 160)}`);
  const location = created.headers.get("Location");
  if (!location) throw new Error("tus_upload_location_missing");
  const uploadUrl = new URL(location, endpoint).toString();

  const chunkSize = 6 * 1024 * 1024;
  let offset = 0;
  while (offset < file.size) {
    const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size));
    let uploaded = false;
    let lastError: unknown;
    for (let attempt = 0; attempt < 5 && !uploaded; attempt += 1) {
      try {
        const response = await request(uploadUrl, "PATCH", {
          "Upload-Offset": String(offset),
          "Content-Type": "application/offset+octet-stream",
        }, chunk);
        if (response.ok) {
          const nextOffset = Number(response.headers.get("Upload-Offset"));
          if (!Number.isFinite(nextOffset) || nextOffset <= offset) throw new Error("tus_invalid_upload_offset");
          offset = nextOffset;
          uploaded = true;
        } else if (response.status === 409 || response.status >= 500 || response.status === 429) {
          lastError = new Error(`tus_chunk_failed_${response.status}`);
        } else {
          throw new Error(`tus_chunk_failed_${response.status}: ${(await response.text()).slice(0, 160)}`);
        }
      } catch (error) {
        lastError = error;
      }
      if (!uploaded && attempt < 4) {
        // Ask the server for its committed offset before retrying a possibly interrupted chunk.
        try {
          const head = await request(uploadUrl, "HEAD");
          if (head.ok) {
            const serverOffset = Number(head.headers.get("Upload-Offset"));
            if (Number.isFinite(serverOffset) && serverOffset >= 0 && serverOffset <= file.size) offset = serverOffset;
          }
        } catch { /* Retry the chunk from the last confirmed offset. */ }
        await new Promise((resolve) => window.setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    if (!uploaded) throw lastError instanceof Error ? lastError : new Error("tus_upload_failed");
  }
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium"><span>{label}</span>{children}{hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}</label>;
}
function formatMoney(value: number) {
  return `${new Intl.NumberFormat("fa-IR").format(value)} تومان`;
}

const ADMIN_PRODUCTS_CACHE_VERSION = 1;
const ADMIN_PRODUCTS_CACHE_MAX_AGE = 14 * 24 * 60 * 60 * 1000;
function adminProductsCacheKey(userId: string) {
  return `nabstore-admin-products-v${ADMIN_PRODUCTS_CACHE_VERSION}:${userId}`;
}
function readAdminProductsCache(userId: string): Product[] | null {
  try {
    const raw = localStorage.getItem(adminProductsCacheKey(userId));
    if (!raw) return null;
    const cached = JSON.parse(raw) as { version?: number; savedAt?: number; products?: Product[] };
    if (cached.version !== ADMIN_PRODUCTS_CACHE_VERSION || !Array.isArray(cached.products) ||
        typeof cached.savedAt !== "number" || Date.now() - cached.savedAt > ADMIN_PRODUCTS_CACHE_MAX_AGE) {
      localStorage.removeItem(adminProductsCacheKey(userId));
      return null;
    }
    return cached.products;
  } catch {
    return null;
  }
}
function writeAdminProductsCache(userId: string, products: Product[]) {
  try {
    localStorage.setItem(adminProductsCacheKey(userId), JSON.stringify({
      version: ADMIN_PRODUCTS_CACHE_VERSION,
      savedAt: Date.now(),
      products,
    }));
  } catch {
    // Storage may be disabled or full; the live server response remains usable.
  }
}
function clearAdminProductsCache(userId: string | null) {
  if (!userId) return;
  try { localStorage.removeItem(adminProductsCacheKey(userId)); } catch { /* Storage may be disabled. */ }
}

function LegacyProductsAdminRedirect() {
  return <main className="container-page flex min-h-40 items-center justify-center text-sm text-muted-foreground">در حال انتقال به داشبورد یکپارچه…</main>;
}

export function AdminProductsPage({ onBack }: { onBack?: () => void } = {}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [items, setItems] = useState<Product[]>([]);
  const [draft, setDraft] = useState<Product>(blank());
  const [specsJson, setSpecsJson] = useState("[]");
  const [optionsJson, setOptionsJson] = useState("[]");
  const [tagsText, setTagsText] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [imagesText, setImagesText] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [productsLoading, setProductsLoading] = useState(true);
  const restoredToken = useRef("");
  const currentUserId = useRef<string | null>(null);

  const load = async (
    token = accessToken,
    userId = currentUserId.current,
    hasCachedProducts = false,
  ) => {
    if (!hasCachedProducts && items.length === 0) setProductsLoading(true);
    try {
      if (!token) throw new Error("admin_session_missing");
      const result = await withTimeout(
        listAdminProducts({ data: { accessToken: token } }),
        9000,
        "products_timeout",
      );
      const freshProducts = (result.products ?? []) as unknown as Product[];
      setItems(freshProducts);
      if (userId) writeAdminProductsCache(userId, freshProducts);
    } finally {
      setProductsLoading(false);
    }
  };

  useEffect(() => {
    let live = true;

    const restoreSession = (session: { access_token: string; user: { id: string } } | null) => {
      if (!live || !session?.access_token || restoredToken.current === session.access_token) return;
      restoredToken.current = session.access_token;
      currentUserId.current = session.user.id;
      setAccessToken(session.access_token);
      // Only hydrate after Supabase has restored a verified user session. The cache
      // is scoped to that user's ID and contains product catalog data, never tokens.
      const cachedProducts = readAdminProductsCache(session.user.id);
      if (cachedProducts) {
        setItems(cachedProducts);
        setProductsLoading(false);
      } else {
        setItems([]);
        setProductsLoading(true);
      }
      // Refresh in the background; cached rows stay visible and are replaced atomically.
      window.setTimeout(() => {
        if (!live) return;
        void load(session.access_token, session.user.id, Boolean(cachedProducts)).catch((error) => {
          console.error("Admin products initial load failed", error);
          if (live) toast.error(cachedProducts
            ? "فهرست ذخیره‌شده نمایش داده شد؛ دریافت آخرین تغییرات ناموفق بود."
            : "ورود انجام شد، اما دریافت محصولات ناموفق بود؛ از تازه‌سازی استفاده کنید.");
        });
      }, 0);
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!live) return;
      if (session?.access_token) {
        restoreSession({ access_token: session.access_token, user: { id: session.user.id } });
      } else if (event === "SIGNED_OUT") {
        restoredToken.current = "";
        currentUserId.current = null;
        setAccessToken("");
        setItems([]);
        setProductsLoading(false);
      }
    });

    // This request is deliberately non-blocking. If storage/auth restoration is slow,
    // the login form remains available instead of leaving the user on an endless spinner.
    void supabase.auth.getSession()
      .then(({ data }) => {
        if (data.session?.access_token) restoreSession({ access_token: data.session.access_token, user: { id: data.session.user.id } });
        else if (live) setProductsLoading(false);
      })
      .catch((error) => {
        console.error("Admin session restore failed", error);
        if (live) setProductsLoading(false);
      });

    return () => {
      live = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return items.filter((p) => {
      const matchesText = !q || [p.id, p.name?.fa, p.name?.en].some((v) => (v ?? "").toLocaleLowerCase().includes(q));
      const matchesCategory = categoryFilter === "all" || p.category === categoryFilter;
      const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? p.active : !p.active);
      const matchesStock = stockFilter === "all" ||
        (stockFilter === "available" && p.stock_quantity !== null && p.stock_quantity > 0) ||
        (stockFilter === "out" && p.stock_quantity === 0) ||
        (stockFilter === "untracked" && p.stock_quantity === null) ||
         (stockFilter === "low" && p.stock_quantity !== null && p.stock_quantity > 0 && p.stock_quantity <= LOW_STOCK_THRESHOLD);
      return matchesText && matchesCategory && matchesStatus && matchesStock;
    }).sort((a, b) => b.added_order - a.added_order);
  }, [items, search, categoryFilter, statusFilter, stockFilter]);

  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(visibleItems.length / pageSize));
  const paginatedItems = visibleItems.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => { setCurrentPage(1); }, [search, categoryFilter, statusFilter, stockFilter]);
  useEffect(() => { setCurrentPage((page) => Math.min(page, pageCount)); }, [pageCount]);

  const exportProducts = () => {
    const columns = ["شناسه", "نام فارسی", "نام انگلیسی", "دسته‌بندی", "زیردسته", "قیمت", "قیمت قبلی", "موجودی", "وضعیت", "برچسب‌ها", "تصاویر"];
    const rows = visibleItems.map((product) => [
      product.id, product.name?.fa ?? "", product.name?.en ?? "", product.category,
      product.subcategory ?? "", product.price, product.old_price ?? "",
      product.stock_quantity ?? "", product.active ? "فعال" : "غیرفعال",
      (product.tags ?? []).join("|"), (product.images ?? []).join("|"),
    ]);
    const csv = toCsv([columns, ...rows]);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "nabstore-products-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("خروجی محصولات آماده شد");
  };

  const activeCount = items.filter((p) => p.active).length;
  const inactiveCount = items.length - activeCount;
  const outOfStockCount = items.filter((p) => p.stock_quantity === 0).length;
  const untrackedStockCount = items.filter((p) => p.stock_quantity === null).length;
  const lowStockCount = items.filter((p) => p.stock_quantity !== null && p.stock_quantity > 0 && p.stock_quantity <= LOW_STOCK_THRESHOLD).length;

  const clearForm = () => {
    setDraft(blank());
    setSpecsJson("[]");
    setOptionsJson("[]");
    setTagsText("");
    setSubcategory("");
    setImagesText("");
  };

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data.session) throw error ?? new Error("login_failed");
      currentUserId.current = data.session.user.id;
      setAccessToken(data.session.access_token);
      restoredToken.current = data.session.access_token;
      const cachedProducts = readAdminProductsCache(data.session.user.id);
      if (cachedProducts) {
        setItems(cachedProducts);
        setProductsLoading(false);
      }
      void load(data.session.access_token, data.session.user.id, Boolean(cachedProducts)).catch((error) => {
        console.error("Admin products login load failed", error);
        toast.error(cachedProducts
          ? "فهرست ذخیره‌شده نمایش داده شد؛ دریافت آخرین تغییرات ناموفق بود."
          : "ورود انجام شد، اما دریافت فهرست محصولات ناموفق بود؛ از تازه‌سازی استفاده کنید.");
      });
      setPassword("");
      toast.success("با موفقیت وارد پنل مدیریت شدید");
    } catch {
      toast.error("ورود ناموفق بود؛ ایمیل مدیر و حساب کاربری تأییدشده را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    try {
      const specs = JSON.parse(specsJson);
      const options = JSON.parse(optionsJson);
      const tags = [...new Set(tagsText.split(",").map((value) => value.trim()).filter(Boolean))];
      const images = [...new Set(imagesText.split(/[\n,]/).map((value) => value.trim()).filter(Boolean))];
      if (!Array.isArray(specs) || !Array.isArray(options) || images.length > 8) throw new Error("invalid_fields");
      if (draft.old_price !== null && draft.old_price <= draft.price) {
        throw new Error("old_price_must_exceed_price");
      }
      await withTimeout(saveAdminProduct({
        data: {
          accessToken, ...draft, oldPrice: draft.old_price,
          subcategory: subcategory.trim() || null, specs, options, tags, images,
          addedOrder: draft.added_order || 0,
        },
      }), 15000, "product_save_timeout");
      clearAdminProductsCache(currentUserId.current);
      await load(accessToken, currentUserId.current, false);
      await queryClient.invalidateQueries({ queryKey: ["public-catalog"] });
      clearForm();
      toast.success("محصول با موفقیت ذخیره شد");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "old_price_must_exceed_price") toast.error("قیمت قبلی باید از قیمت فروش بیشتر باشد.");
      else if (message.includes("JSON")) toast.error("ساختار JSON مشخصات یا گزینه‌ها معتبر نیست.");
      else toast.error("ذخیره انجام نشد؛ شناسه، قیمت، آدرس تصاویر و قالب مشخصات را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  };

  const optimizeCurrentImage = async () => {
    const currentImages = imagesText.split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
    const originalUrl = currentImages[0];
    if (!originalUrl || !accessToken || uploadingImage) return;
    const configuredUrl = import.meta.env["VITE_SUPABASE_URL"];
    if (!configuredUrl) {
      toast.error("تنظیمات فضای ذخیره‌سازی در دسترس نیست.");
      return;
    }
    try {
      const imageUrl = new URL(originalUrl);
      const projectHost = new URL(configuredUrl).hostname;
      if (imageUrl.hostname !== projectHost || !imageUrl.pathname.includes("/storage/v1/object/public/product-images/")) {
        toast.error("این تصویر باید مستقیماً از فضای ذخیره‌سازی ناب استور باشد.");
        return;
      }
      setUploadingImage(true);
      const response = await fetch(originalUrl, { mode: "cors", cache: "force-cache" });
      if (!response.ok) throw new Error("image_download_failed");
      const blob = await response.blob();
      const sourceFile = new File([blob], "product-image.jpg", { type: blob.type || "image/jpeg" });
      const optimizedFile = await prepareProductImage(sourceFile);
      if (optimizedFile.size >= sourceFile.size) {
        toast.info("این تصویر در حال حاضر بهینه است یا مرورگر نتوانست حجم آن را کاهش دهد.");
        return;
      }
      const extension = optimizedFile.type === "image/webp" ? "webp" : "jpg";
      const path = `products/${crypto.randomUUID()}.${extension}`;
      await uploadLargeImageWithTus(optimizedFile, path, accessToken);
      const { data: publicData } = supabase.storage.from("product-images").getPublicUrl(path);
      setImagesText([publicData.publicUrl, ...currentImages.slice(1)].join("\n"));
      toast.success("نسخه کم‌حجم تصویر بارگذاری شد؛ برای ثبت نهایی، ذخیره تغییرات محصول را بزنید.");
    } catch (error) {
      console.error("Admin current image optimization failed", error);
      toast.error("بهینه‌سازی تصویر انجام نشد؛ می‌توانید تصویر را از دستگاه دوباره بارگذاری کنید.");
    } finally {
      setUploadingImage(false);
    }
  };

  const uploadImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const currentImages = imagesText.split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
    if (!draft.id && currentImages.length >= 8) {
      toast.error("حداکثر ۸ تصویر برای هر محصول جدید مجاز است.");
      return;
    }
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];
    if (!allowedTypes.includes(file.type)) {
      toast.error("فرمت تصویر باید JPG، PNG، WEBP یا AVIF باشد.");
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast.error("حجم هر تصویر نباید بیشتر از ۵۰ مگابایت باشد.");
      return;
    }
    if (!accessToken) return;
    setUploadingImage(true);
    try {
      const uploadFile = await prepareProductImage(file);
      const extension = uploadFile.type === "image/webp" ? "webp" : ({ "image/jpeg": "jpg", "image/png": "png", "image/avif": "avif" } as Record<string, string>)[uploadFile.type];
      if (!extension) throw new Error("unsupported_image_type");
      const path = `products/${crypto.randomUUID()}.${extension}`;
      await uploadLargeImageWithTus(uploadFile, path, accessToken);
      const { data: publicData } = supabase.storage.from("product-images").getPublicUrl(path);
      setImagesText((current) => {
        const existing = current.split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
        // Replace the primary image when editing: the storefront renders images[0].
        const next = draft.id && existing.length > 0
          ? [publicData.publicUrl, ...existing.slice(1)]
          : [...existing, publicData.publicUrl];
        return next.slice(0, 8).join("\n");
      });
      toast.success(draft.id ? "تصویر اصلی محصول جایگزین شد؛ برای ثبت نهایی ذخیره تغییرات را بزنید." : "تصویر با موفقیت بارگذاری شد.");
    } catch (error) {
      console.error("Admin product image upload failed", error);
      const message = error instanceof Error ? error.message : "";
      toast.error(message ? `بارگذاری تصویر ناموفق بود: ${message.slice(0, 140)}` : "بارگذاری تصویر ناموفق بود؛ اتصال فضای ذخیره‌سازی را بررسی کنید.");
    } finally {
      setUploadingImage(false);
    }
  };

  const edit = (product: Product) => {
    setDraft({ ...product, images: product.images ?? [] });
    setSpecsJson(JSON.stringify(product.specs ?? [], null, 2));
    setOptionsJson(JSON.stringify(product.options ?? [], null, 2));
    setTagsText((product.tags ?? []).join(", "));
    setSubcategory(product.subcategory ?? "");
    setImagesText((product.images ?? []).join("\n"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (id: string) => {
    if (!window.confirm("این محصول از فروشگاه خارج و بایگانی شود؟ اطلاعات آن حفظ خواهد شد.")) return;
    try {
      await withTimeout(archiveAdminProduct({ data: { accessToken, id } }), 15000, "product_archive_timeout");
      clearAdminProductsCache(currentUserId.current);
      await load(accessToken, currentUserId.current, false);
      await queryClient.invalidateQueries({ queryKey: ["public-catalog"] });
      if (draft.id === id) clearForm();
      toast.success("محصول بایگانی شد؛ اطلاعات آن حفظ شده است.");
    } catch {
      toast.error("حذف محصول انجام نشد.");
    }
  };

  const logout = async () => {
    await supabase.auth.signOut({ scope: "local" });
    setAccessToken("");
    setItems([]);
    setProductsLoading(false);
    currentUserId.current = null;
    restoredToken.current = "";
    clearForm();
  };

  if (!accessToken) {
    return (
      <main className="container-page flex min-h-[65vh] max-w-lg items-center justify-center py-12">
        <form onSubmit={login} className="grid w-full gap-5 rounded-3xl border bg-card p-7 shadow-sm sm:p-9">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><ShieldCheck className="size-7" /></div>
          <div className="text-center"><h1 className="text-2xl font-extrabold">مدیریت ناب استور</h1><p className="mt-2 text-sm text-muted-foreground">برای ورود به پنل خصوصی فروشگاه وارد شوید.</p></div>
          <Field label="ایمیل مدیر"><input required type="email" autoComplete="username" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} /></Field>
          <Field label="رمز عبور"><input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} /></Field>
          <Button type="submit" size="lg" disabled={busy}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />} ورود امن به پنل</Button>
          <a className="text-center text-sm text-primary underline underline-offset-4" href="/admin">رفتن به مدیریت سفارش‌ها</a>
          <p className="text-center text-xs leading-6 text-muted-foreground">دسترسی فقط برای ایمیل مدیر ثبت‌شده در تنظیمات امن سرور مجاز است.</p>
        </form>
      </main>
    );
  }

  return (
    <main className="container-page max-w-7xl py-8">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Package className="size-6" /></div>
          <div><h1 className="text-2xl font-extrabold sm:text-3xl">مدیریت محصولات</h1><p className="mt-1 text-sm text-muted-foreground">کاتالوگ، قیمت، تصاویر و مشخصات NABSTORE</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {onBack ? <Button type="button" variant="outline" onClick={onBack}>بازگشت به سفارش‌ها</Button> : <Button asChild variant="outline"><a href="/admin">مدیریت سفارش‌ها</a></Button>}
          <Button type="button" variant="outline" onClick={() => void load(accessToken)} disabled={busy}><RefreshCw className="size-4" /> تازه‌سازی</Button>
          <Button type="button" variant="ghost" onClick={() => void logout()}><LogOut className="size-4" /> خروج</Button>
        </div>
      </header>

      <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">کل محصولات</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(items.length)}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-emerald-600" /> محصولات فعال</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(activeCount)}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="flex items-center gap-2 text-sm text-muted-foreground"><EyeOff className="size-4" /> محصولات غیرفعال</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(inactiveCount)}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">محصولات ناموجود</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(outOfStockCount)}</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">هشدار موجودی کم (۱ تا ۵)</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(lowStockCount)}</p><p className="mt-1 text-xs text-muted-foreground">نیازمند بررسی و تأمین مجدد</p></div>
        <div className="rounded-2xl border bg-card p-4"><p className="text-sm text-muted-foreground">موجودی ثبت‌نشده</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{new Intl.NumberFormat("fa-IR").format(untrackedStockCount)}</p></div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <form onSubmit={save} className="grid content-start gap-4 rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b pb-4">
            <div><h2 className="text-lg font-bold">{draft.id ? "ویرایش محصول" : "ثبت محصول جدید"}</h2><p className="mt-1 text-xs text-muted-foreground">اطلاعات را دقیق و مطابق کالای واقعی وارد کنید.</p></div>
            {draft.id ? <Button type="button" size="sm" variant="ghost" onClick={clearForm}><X className="size-4" /> انصراف از ویرایش</Button> : <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">محصول جدید</span>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="شناسه انگلیسی محصول" hint="فقط حروف کوچک انگلیسی، عدد و خط تیره">
              <input required pattern="[a-z0-9-]{2,60}" maxLength={60} value={draft.id} disabled={items.some((p) => p.id === draft.id)} onChange={(e) => setDraft({ ...draft, id: e.target.value })} className={inputClass} dir="ltr" placeholder="مثلاً cat-water-bowl" />
            </Field>
            <Field label="دسته‌بندی">
              <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={inputClass}>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="نام فارسی"><input required maxLength={180} value={draft.name.fa} onChange={(e) => setDraft({ ...draft, name: { ...draft.name, fa: e.target.value } })} className={inputClass} /></Field>
            <Field label="نام انگلیسی"><input maxLength={180} dir="ltr" value={draft.name.en} onChange={(e) => setDraft({ ...draft, name: { ...draft.name, en: e.target.value } })} className={inputClass} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="قیمت فروش (تومان)"><input required type="number" min="1" max="1000000000" value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="قیمت قبلی (اختیاری)"><input type="number" min="0" max="1000000000" value={draft.old_price ?? ""} onChange={(e) => setDraft({ ...draft, old_price: e.target.value === "" ? null : Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="ترتیب نمایش"><input type="number" min="0" value={draft.added_order} onChange={(e) => setDraft({ ...draft, added_order: Number(e.target.value) })} className={inputClass} /></Field>
            <Field label="موجودی (عدد)" hint="خالی = کنترل موجودی غیرفعال؛ صفر = ناموجود">
              <input type="number" min="0" max="1000000" step="1" value={draft.stock_quantity ?? ""} onChange={(e) => setDraft({ ...draft, stock_quantity: e.target.value === "" ? null : Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="زیردسته"><input maxLength={80} value={subcategory} onChange={(e) => setSubcategory(e.target.value)} className={inputClass} placeholder="مثلاً ظرف آب اتوماتیک" /></Field>
            <Field label="برچسب‌ها" hint="با ویرگول انگلیسی جدا کنید: trending, pick, recommended"><input value={tagsText} onChange={(e) => setTagsText(e.target.value)} className={inputClass} dir="ltr" placeholder="trending, pick" /></Field>
          </div>

          <div className="grid gap-3 rounded-2xl bg-muted/35 p-4">
            <p className="text-sm font-bold">معرفی محصول</p>
            <Field label="توضیح کوتاه فارسی"><textarea required maxLength={300} rows={2} value={draft.short.fa} onChange={(e) => setDraft({ ...draft, short: { ...draft.short, fa: e.target.value } })} className={areaClass} /></Field>
            <Field label="توضیح کوتاه انگلیسی"><textarea maxLength={300} rows={2} dir="ltr" value={draft.short.en} onChange={(e) => setDraft({ ...draft, short: { ...draft.short, en: e.target.value } })} className={areaClass} /></Field>
            <Field label="توضیحات کامل فارسی"><textarea required maxLength={5000} rows={4} value={draft.description.fa} onChange={(e) => setDraft({ ...draft, description: { ...draft.description, fa: e.target.value } })} className={areaClass} /></Field>
            <Field label="توضیحات کامل انگلیسی"><textarea maxLength={5000} rows={4} dir="ltr" value={draft.description.en} onChange={(e) => setDraft({ ...draft, description: { ...draft.description, en: e.target.value } })} className={areaClass} /></Field>
          </div>

          <Field label="مشخصات فنی (JSON)" hint='نمونه: [{"label":{"fa":"جنس","en":"Material"},"value":{"fa":"استیل","en":"Steel"}}]'>
            <textarea value={specsJson} onChange={(e) => setSpecsJson(e.target.value)} rows={5} dir="ltr" spellCheck={false} className={areaClass + " font-mono text-xs"} />
          </Field>
          <Field label="گزینه‌های قابل انتخاب (JSON)" hint='نوع گزینه: model، color، size یا design'>
            <textarea value={optionsJson} onChange={(e) => setOptionsJson(e.target.value)} rows={5} dir="ltr" spellCheck={false} className={areaClass + " font-mono text-xs"} />
          </Field>
          <Field label="بارگذاری تصویر از دستگاه" hint="JPG، PNG، WEBP یا AVIF؛ حداکثر ۵۰ مگابایت. فایل‌های بزرگ به‌صورت مرحله‌ای بارگذاری می‌شوند.">
            <div className="flex flex-wrap items-center gap-3"><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => void uploadImage(e)} disabled={uploadingImage || (!draft.id && imagesText.split(/[\n,]/).filter((v) => v.trim()).length >= 8)} className="block w-full text-sm file:ml-3 file:rounded-lg file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary disabled:opacity-50" />{draft.id && imagesText.split(/[\n,]/).map((v) => v.trim()).filter(Boolean)[0]?.startsWith(`${import.meta.env["VITE_SUPABASE_URL"]}/storage/v1/object/public/product-images/`) ? <Button type="button" size="sm" variant="outline" onClick={() => void optimizeCurrentImage()} disabled={uploadingImage || !accessToken}>بهینه‌سازی تصویر فعلی</Button> : null}{uploadingImage ? <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> در حال بارگذاری...</span> : null}</div>
          </Field>
          <Field label="آدرس تصاویر (قابل ویرایش)" hint="هر خط یک لینک مستقیم تصویر؛ حداکثر ۸ تصویر.">
            <textarea value={imagesText} onChange={(e) => setImagesText(e.target.value)} rows={3} dir="ltr" className={areaClass} placeholder="https://example.com/product-image.webp" />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} className="size-4 accent-primary" /> نمایش محصول در فروشگاه</label>
            <span className="text-xs text-muted-foreground">{imagesText.split(/[\n,]/).filter((v) => v.trim()).length} از ۸ تصویر</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className="flex-1 sm:flex-none">{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}{draft.id ? "ذخیره تغییرات" : "ثبت محصول"}</Button>
            <Button type="button" variant="outline" onClick={clearForm}>پاک‌کردن فرم</Button>
          </div>
        </form>

        <section className="min-w-0 rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-bold">فهرست محصولات</h2><p className="mt-1 text-xs text-muted-foreground">{productsLoading ? "در حال دریافت اطلاعات از پایگاه داده…" : "مدیریت محصولات ثبت‌شده در پایگاه داده"}</p></div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={exportProducts} disabled={visibleItems.length === 0}><Download className="size-4" /> خروجی CSV</Button>
              <Button type="button" size="sm" onClick={clearForm}><Plus className="size-4" /> محصول جدید</Button>
            </div>
          </div>
          <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr]">
            <div className="relative sm:col-span-4"><Search className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass + " pr-9"} placeholder="جست‌وجوی نام یا شناسه محصول..." /></div>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={inputClass}><option value="all">همه دسته‌ها</option>{categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}><option value="all">همه وضعیت‌ها</option><option value="active">فعال</option><option value="inactive">غیرفعال</option></select>
            <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value)} className={inputClass}><option value="all">همه موجودی‌ها</option><option value="available">موجود</option><option value="out">ناموجود</option><option value="untracked">موجودی ثبت‌نشده</option><option value="low">موجودی کم (۱ تا ۵)</option></select>
            <div className="flex items-center justify-center rounded-xl bg-muted/50 px-3 text-xs text-muted-foreground">{visibleItems.length} مورد</div>
          </div>

          <div className="grid gap-3">
            {productsLoading ? (
              <div role="status" aria-live="polite" className="grid min-h-64 place-items-center rounded-2xl border border-dashed p-6 text-center">
                <div>
                  <LoaderCircle className="mx-auto size-8 animate-spin text-primary" />
                  <p className="mt-3 font-semibold">در حال بارگذاری محصولات…</p>
                  <p className="mt-1 text-sm text-muted-foreground">کمی صبر کنید؛ اطلاعات در حال دریافت از پایگاه داده است.</p>
                </div>
              </div>
            ) : visibleItems.length > 0 ? paginatedItems.map((product) => (
              <article key={product.id} className="flex min-w-0 gap-3 rounded-2xl border p-3 transition hover:border-primary/40">
                <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">
                  {product.images?.[0] ? <img src={optimizedProductImage(product.images[0], 240)} alt={product.name?.fa ?? ""} loading="lazy" decoding="async" width={160} height={160} referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = "/favicon.svg"; }} className="size-full object-cover" /> : <ImagePlus className="size-6 text-muted-foreground" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><p className="truncate font-bold">{product.name?.fa || product.id}</p><span className={product.active ? "rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700" : "rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"}>{product.active ? "فعال" : "غیرفعال"}</span></div>
                  <p className="mt-1 truncate text-xs text-muted-foreground" dir="ltr">{product.id}</p>
                  <p className="mt-2 text-sm font-semibold">{formatMoney(product.price)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{product.stock_quantity === null ? "موجودی ثبت نشده" : product.stock_quantity === 0 ? "ناموجود" : product.stock_quantity <= LOW_STOCK_THRESHOLD ? `هشدار موجودی کم: ${new Intl.NumberFormat("fa-IR").format(product.stock_quantity)} عدد` : `موجودی: ${new Intl.NumberFormat("fa-IR").format(product.stock_quantity)} عدد`}</p>
                  <div className="mt-2 flex flex-wrap gap-1">{(product.tags ?? []).map((tag) => <span key={tag} className="rounded-md bg-primary/8 px-2 py-0.5 text-[10px] text-primary">{tagLabels[tag] ?? tag}</span>)}</div>
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <Button type="button" size="sm" variant="outline" onClick={() => edit(product)}><Eye className="size-3.5" /> ویرایش</Button>
                  <Button type="button" size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void remove(product.id)}><Archive className="size-3.5" /> بایگانی</Button>
                </div>
              </article>
            )) : null}
            {!productsLoading && visibleItems.length === 0 && (
              <div className="grid min-h-64 place-items-center rounded-2xl border border-dashed p-6 text-center">
                <div><Package className="mx-auto size-9 text-muted-foreground" /><p className="mt-3 font-semibold">{items.length ? "محصولی با این فیلتر پیدا نشد" : "هنوز محصولی ثبت نشده است"}</p><p className="mt-1 text-sm text-muted-foreground">{items.length ? "عبارت جست‌وجو یا فیلترها را تغییر دهید." : "اولین کالای واقعی فروشگاه را از فرم کنار صفحه ثبت کنید."}</p></div>
              </div>
            )}
          </div>
          {!productsLoading && visibleItems.length > pageSize && (
            <nav aria-label="صفحه‌بندی محصولات" className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <p className="text-xs text-muted-foreground">
                نمایش {new Intl.NumberFormat("fa-IR").format((currentPage - 1) * pageSize + 1)} تا {new Intl.NumberFormat("fa-IR").format(Math.min(currentPage * pageSize, visibleItems.length))} از {new Intl.NumberFormat("fa-IR").format(visibleItems.length)} محصول
              </p>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={currentPage <= 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>قبلی</Button>
                <span aria-live="polite" className="min-w-20 text-center text-xs font-semibold tabular-nums">صفحه {new Intl.NumberFormat("fa-IR").format(currentPage)} از {new Intl.NumberFormat("fa-IR").format(pageCount)}</span>
                <Button type="button" size="sm" variant="outline" disabled={currentPage >= pageCount} onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}>بعدی</Button>
              </div>
            </nav>
          )}
        </section>
      </div>
    </main>
  );
}
