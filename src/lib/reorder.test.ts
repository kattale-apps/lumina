import { expect, test } from "vitest";
import { moveTo } from "./reorder";

test("moves one entry and keeps the rest in order", () => {
  const list = ["a", "b", "c", "d"];
  expect(moveTo(list, "d", 0)).toEqual(["d", "a", "b", "c"]);
  expect(moveTo(list, "a", 2)).toEqual(["b", "c", "a", "d"]);
  expect(moveTo(list, "b", 99)).toEqual(["a", "c", "d", "b"]);
  expect(moveTo(list, "b", -1)).toEqual(["b", "a", "c", "d"]);
  expect(moveTo(list, "x", 0)).toEqual(list);
  expect(list).toEqual(["a", "b", "c", "d"]);
});
