import { describe, expect, it } from "vitest";
import { getShippingPolicyCopy } from "./shipping-policy";

describe("getShippingPolicyCopy", () => {
  it("uses the configured shipping fee and free-shipping threshold", () => {
    expect(getShippingPolicyCopy({ enabled: true, flatFeeToman: 250000, freeAboveToman: 5000000 })).toEqual({
      fa: "هزینه ارسال عادی ۲۵۰٬۰۰۰ تومان است. برای سفارش‌های ۵٬۰۰۰٬۰۰۰ تومان و بیشتر، ارسال رایگان خواهد بود. مبلغ نهایی پیش از ثبت سفارش نمایش داده می‌شود.",
      en: "Standard shipping is 250,000 Toman. Orders of 5,000,000 Toman or more ship free. The final amount is shown before you place your order.",
    });
  });

  it("explains when shipping is disabled", () => {
    expect(getShippingPolicyCopy({ enabled: false, flatFeeToman: 250000, freeAboveToman: 5000000 }).fa)
      .toContain("رایگان");
  });

  it("does not publish a stale price when configuration is invalid", () => {
    expect(getShippingPolicyCopy({ enabled: true, flatFeeToman: -1, freeAboveToman: 0 }).fa)
      .toContain("هزینه نهایی ارسال");
  });
});
