import { Link } from "@tanstack/react-router";
import { Heart, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getCategory, discountPercent, hasDiscount, type Product } from "@/data/products";
import { useCart } from "@/lib/cart";
import { useWishlist } from "@/lib/wishlist";
import { useI18n } from "@/lib/i18n";
import { optimizedProductImage } from "@/lib/catalog";
import { cn } from "@/lib/utils";

export function ProductCard({ product, className, priority = false }: { product: Product; className?: string; priority?: boolean }) {
  const { l, t, price, num } = useI18n();
  const cart = useCart();
  const wishlist = useWishlist();
  const isSaved = wishlist.has(product.id);
  const category = getCategory(product.category);
  const discount = discountPercent(product);
  const needsOptions = product.options.length > 0;

  return (
    <article
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border bg-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lift",
        className,
      )}
    >
      <Link to="/product/$id" params={{ id: product.id }} className="relative block aspect-square overflow-hidden bg-sand">
        <img
          src={optimizedProductImage(product.images[0] ?? "/favicon.svg", 480)}
          onError={(event) => {
            const image = event.currentTarget;
            if (image.dataset["originalFallback"] !== "true" && product.images[0]) {
              image.dataset["originalFallback"] = "true";
              image.src = product.images[0];
              return;
            }
            image.onerror = null;
            image.src = "/favicon.svg";
          }}
          referrerPolicy="no-referrer"
          alt={l(product.name)}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
          width={480}
          height={1024}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
        />
        <div className="absolute start-3 top-3 flex flex-col items-start gap-1.5">
          {discount > 0 && (
            <span className="rounded-full bg-highlight px-2.5 py-1 text-xs font-bold text-highlight-foreground">
              {num(discount)}٪ {t("off")}
            </span>
          )}
        </div>
      </Link>
      <Button
        type="button"
        disabled={!wishlist.ready}
        size="icon"
        variant="secondary"
        aria-label={isSaved ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
        aria-pressed={isSaved}
        title={isSaved ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
        onClick={() => wishlist.toggle(product.id)}
        className="absolute end-3 top-3 z-10 size-9 rounded-full bg-card/95 text-foreground shadow-sm hover:bg-card"
      >
        <Heart className={cn("size-4", isSaved && "fill-rose-500 text-rose-500")} />
      </Button>

      <div className="flex flex-1 flex-col gap-1 p-4">
        {category && <span className="text-xs font-medium text-muted-foreground">{l(category.name)}</span>}
        <h3 className="line-clamp-2 text-[0.95rem] font-semibold leading-snug text-foreground">
          <Link to="/product/$id" params={{ id: product.id }} className="hover:text-primary">
            {l(product.name)}
          </Link>
        </h3>
        <p className="line-clamp-1 text-xs text-muted-foreground">{l(product.short)}</p>

        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          <div className="flex flex-col">
            {hasDiscount(product) && product.oldPrice && (
              <span className="text-xs text-muted-foreground line-through">{price(product.oldPrice)}</span>
            )}
            <span className="text-base font-bold text-foreground">{price(product.price)}</span>
          </div>
          {needsOptions ? (
            <Button asChild size="icon" variant="soft" className="rounded-xl" aria-label={t("chooseOptions")}>
              <Link to="/product/$id" params={{ id: product.id }}>
                <SlidersHorizontal />
              </Link>
            </Button>
          ) : (
            <Button
              size="icon"
              variant="soft"
              aria-label={t("addToCart")}
              onClick={() => {
                cart.add(product.id, {});
                toast.success(t("addedToCart"));
              }}
              className="rounded-xl"
            >
              <ShoppingBag />
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ products, className, priorityFirstRow = true }: { products: Product[]; className?: string; priorityFirstRow?: boolean }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4", className)}>
      {products.map((p, index) => (
        <ProductCard key={p.id} product={p} priority={priorityFirstRow && index < 4} />
      ))}
    </div>
  );
}

export function ProductRail({ products }: { products: Product[] }) {
  return (
    <div className="scrollbar-none -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:gap-5 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} className="w-[46%] shrink-0 snap-start sm:w-[32%] lg:w-auto" />
      ))}
    </div>
  );
}
