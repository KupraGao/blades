import assert from "node:assert/strict";
import test from "node:test";
import { stripExactBrandPrefix } from "./strip-exact-brand-prefix";

test("removes only an exact leading brand name and keeps the remaining title intact", () => {
  assert.equal(
    stripExactBrandPrefix("Cheburkov Voron Engraved Ti", "Cheburkov"),
    "Voron Engraved Ti",
  );
});

test("accepts case differences and explicit punctuation separators", () => {
  assert.equal(
    stripExactBrandPrefix("CHEBURKOV: Voron", "Cheburkov"),
    "Voron",
  );
});

test("does not remove a brand found mid-title or inside another word", () => {
  assert.equal(
    stripExactBrandPrefix("Custom Cheburkov Voron", "Cheburkov"),
    "Custom Cheburkov Voron",
  );
  assert.equal(
    stripExactBrandPrefix("Cheburkovian Voron", "Cheburkov"),
    "Cheburkovian Voron",
  );
});

test("does not split the remaining title when the structured model is absent", () => {
  assert.equal(
    stripExactBrandPrefix("Maker Model Series Edition", "Maker"),
    "Model Series Edition",
  );
});
