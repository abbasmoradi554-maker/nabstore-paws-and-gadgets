export type LocalizedShippingCopy = { fa: string; en: string };

export function getShippingPolicyCopy(config: unknown): LocalizedShippingCopy {
  const value = config && typeof config === "object" ? config as Record<string, unknown> : {};
  const fee = Number(value["flatFeeToman"]);
  const freeAbove = Number(value["freeAboveToman"]);
  const valid = Number.isSafeInteger(fee) && fee >= 0 &&
    Number.isSafeInteger(freeAbove) && freeAbove >= 0 &&
    typeof value["enabled"] === "boolean";

  if (!valid) {
    return {
      fa: "هزینه نهایی ارسال پیش از ثبت سفارش نمایش داده می‌شود. برای جزئیات بیشتر با پشتیبانی تماس بگیرید.",
      en: "The final shipping cost is shown before placing an order. Contact support for details.",
    };
  }

  if (value["enabled"] === false || fee === 0) {
    return {
      fa: "در حال حاضر هزینه ارسال سفارش‌ها رایگان است. مبلغ نهایی پیش از ثبت سفارش نمایش داده می‌شود.",
      en: "Shipping is currently free. The final amount is shown before you place your order.",
    };
  }

  if (freeAbove > 0) {
    return {
      fa: "هزینه ارسال عادی " + fee.toLocaleString("fa-IR") + " تومان است. برای سفارش‌های " + freeAbove.toLocaleString("fa-IR") + " تومان و بیشتر، ارسال رایگان خواهد بود. مبلغ نهایی پیش از ثبت سفارش نمایش داده می‌شود.",
      en: "Standard shipping is " + fee.toLocaleString("en-US") + " Toman. Orders of " + freeAbove.toLocaleString("en-US") + " Toman or more ship free. The final amount is shown before you place your order.",
    };
  }

  return {
    fa: "هزینه ارسال عادی " + fee.toLocaleString("fa-IR") + " تومان است. مبلغ نهایی پیش از ثبت سفارش نمایش داده می‌شود.",
    en: "Standard shipping is " + fee.toLocaleString("en-US") + " Toman. The final amount is shown before you place your order.",
  };
}
