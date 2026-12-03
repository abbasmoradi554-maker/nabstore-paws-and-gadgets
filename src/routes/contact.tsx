import { createFileRoute } from "@tanstack/react-router";
import { siteUrl } from "@/lib/site-config";
import { Instagram, Mail, MapPin, MessageCircleMore, Phone, Send } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { useStoreContent } from "@/lib/store-content";
import { isSet, siteConfig } from "@/lib/site-config";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "تماس با ما | ناب استور" },
      { name: "description", content: "راه‌های ارتباط با پشتیبانی ناب استور: تماس تلفنی، ایمیل، نشانی، اینستاگرام، تلگرام و بله." },
      { property: "og:title", content: "تماس با ناب استور" },
      { property: "og:description", content: "با پشتیبانی ناب استور در ارتباط باشید." },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${siteUrl}/contact` },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "canonical", href: `${siteUrl}/contact` }],
  }),
  component: Contact,
});

function Contact() {
  const { t } = useI18n();
  const content = useStoreContent();
  const store = content.data?.["store"] ?? siteConfig;
  const instagram = typeof store.instagram === "string" ? store.instagram : "";
  const telegram = typeof store.telegram === "string" ? store.telegram : "";
  const instagramHref = isSet(instagram)
    ? (instagram.startsWith("http") ? instagram : `https://instagram.com/${instagram.replace(/^@/, "")}`)
    : "";
  const telegramHref = isSet(telegram) ? `https://t.me/${telegram.replace(/^@/, "")}` : "";
  const items = [
    { Icon: Phone, label: t("phone"), value: store.phone, href: isSet(store.phone) ? `tel:${store.phone}` : "", ltr: true },
    { Icon: Mail, label: "ایمیل پشتیبانی", value: store.email, href: isSet(store.email) ? `mailto:${store.email}` : "", ltr: true },
    { Icon: MapPin, label: t("address"), value: store.address, href: "", ltr: false },
    { Icon: Instagram, label: "Instagram", value: store.instagram, href: instagramHref, ltr: true },
    { Icon: Send, label: "Telegram", value: store.telegram, href: telegramHref, ltr: true },
    { Icon: MessageCircleMore, label: "پشتیبانی", value: "@nab_95", href: "https://ble.ir/nab_95", ltr: true },
  ];
  return (
    <section className="container-page max-w-3xl pt-10">
      <h1 className="text-3xl font-bold">{t("contactTitle")}</h1>
      <p className="mt-3 leading-8 text-muted-foreground">{t("supportText")}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {items.map(({ Icon, label, value, href, ltr }) => {
          const available = isSet(value);
          const shown = available ? value : t("toBeAnnounced");
          return (
            <div key={label} className="group flex items-center gap-4 rounded-2xl border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary transition group-hover:scale-105">
                <Icon className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{label}</p>
                {href ? (
                  <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" dir={ltr ? "ltr" : undefined} className="break-all font-semibold text-primary underline-offset-4 hover:underline">
                    {shown}
                  </a>
                ) : (
                  <p dir={ltr && available ? "ltr" : undefined} className="font-semibold">{shown}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-6 rounded-2xl bg-muted/60 px-5 py-4 text-sm leading-7 text-muted-foreground">
        برای دریافت پاسخ سریع‌تر، می‌توانید از دکمه «پشتیبانی» استفاده کنید. در صورت فعال‌شدن نشانی ایمیل فروشگاه، همین بخش امکان ارسال مستقیم ایمیل را هم فراهم می‌کند.
      </p>
    </section>
  );
}
