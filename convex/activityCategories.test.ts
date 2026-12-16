import { describe, expect, test } from "vitest";
import { ACTIVITY_CATEGORIES, actionLabel, categoryOf } from "./lib/activityCategories";

describe("activity categories", () => {
  test("each action lands in its category", () => {
    expect(categoryOf("auth.signed_in")).toBe("signins");
    expect(categoryOf("supplier.cost_set")).toBe("products");
    expect(categoryOf("product.discontinued")).toBe("products");
    expect(categoryOf("supplier.location_added")).toBe("stock");
    expect(categoryOf("stock.receipt")).toBe("stock");
    expect(categoryOf("quotation.issued")).toBe("sales");
    expect(categoryOf("shopOrder.source_chosen")).toBe("sales");
    expect(categoryOf("whatsapp.replied")).toBe("sales");
    expect(categoryOf("whatsapp.agents_set")).toBe("settings");
    expect(categoryOf("support.numbers_set")).toBe("settings");
    expect(categoryOf("support.issue_status")).toBe("sales");
    expect(categoryOf("membership.role_changed")).toBe("staff");
    expect(categoryOf("academy.certified")).toBe("academy");
    expect(categoryOf("contact.revealed")).toBe("contacts");
    expect(categoryOf("contact.bulk_reveal_alert")).toBe("contacts");
    expect(categoryOf("something.new")).toBe("other");
    expect(ACTIVITY_CATEGORIES.map((c) => c.key)).toContain("other");
  });
  test("labels read as words", () => {
    expect(actionLabel("supplier.cost_set")).toBe("Cost set");
    expect(actionLabel("auth.signed_in")).toBe("Signed in");
  });
});
