import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes fields and escapes embedded quotes", () => {
    expect(toCsv([["نام", 'اسباب‌بازی "ویژه"']])).toBe('\\uFEFF"نام","اسباب‌بازی ""ویژه"""');
  });

  it("prefixes formula-like text to prevent spreadsheet execution", () => {
    expect(toCsv([["=1+1", "  @SUM(A1:A2)", "+cmd", "-cmd"]])).toBe('\\uFEFF"\'=1+1","\'  @SUM(A1:A2)","\'+cmd","\'-cmd"');
  });

  it("preserves numeric values and separates rows with CRLF", () => {
    expect(toCsv([["قیمت", 125000], ["موجودی", 3]])).toBe('\\uFEFF"قیمت", "125000"'.replace(', ', ',') + "\\r\\n" + '"موجودی","3"');
  });
});
