import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { readAvailableStock } from "@/lib/products/sellable-stock";
import {
  catalogSortColumn,
  decideAvailableCount,
  isPubliclyPurchasable,
  planAvailabilityPage,
  planGroupedFetch,
  publicCatalogOrder,
  purchasableGroupFilter,
  selectAvailabilityFirstIds,
  usesAvailabilityGrouping,
  type PurchasableGroup,
  type StockColumn,
} from "@/lib/products/public-availability-order";

const STOCK_VALUES = [undefined, null, -2, 0, 1, 4] as const;

function matchesGroupFilter(
  column: StockColumn,
  group: PurchasableGroup,
  stock: number | null | undefined,
  sellable: number | null | undefined,
): boolean {
  const filter = purchasableGroupFilter(column, group);
  const sellablePresent = sellable !== undefined && sellable !== null;
  const stockPresent = stock !== undefined && stock !== null;

  if (column === "stock") {
    const positive = stockPresent && stock > 0;
    return group === "available" ? positive : !positive;
  }

  if (filter.op === "gt") {
    return false;
  }

  const available =
    (sellablePresent && sellable > 0) ||
    (!sellablePresent && stockPresent && stock > 0);
  return group === "available" ? available : !available;
}

test("purchasable gate matches the buy button and the PostgREST group filters", () => {
  for (const stock of STOCK_VALUES) {
    for (const sellable of STOCK_VALUES) {
      const product = { stock, sellable_stock: sellable };
      const purchasable = readAvailableStock(product) > 0;
      assert.equal(isPubliclyPurchasable(product), purchasable);
      assert.equal(
        matchesGroupFilter("sellable_stock", "available", stock, sellable),
        purchasable,
      );
      assert.equal(
        matchesGroupFilter("sellable_stock", "exhausted", stock, sellable),
        !purchasable,
      );
    }

    const fallback = { stock };
    const fallbackPurchasable = readAvailableStock(fallback) > 0;
    assert.equal(
      matchesGroupFilter("stock", "available", stock, undefined),
      fallbackPurchasable,
    );
    assert.equal(
      matchesGroupFilter("stock", "exhausted", stock, undefined),
      !fallbackPurchasable,
    );
  }

  assert.equal(isPubliclyPurchasable({ stock: 6, sellable_stock: 0 }), false);
  assert.equal(isPubliclyPurchasable({ stock: 6, sellable_stock: null }), true);
  assert.equal(isPubliclyPurchasable({ stock: null, sellable_stock: null }), false);
  assert.deepEqual(purchasableGroupFilter("sellable_stock", "available"), {
    op: "or",
    value: "sellable_stock.gt.0,and(sellable_stock.is.null,stock.gt.0)",
  });
});

test("a single stock filter keeps one sort group", () => {
  assert.equal(usesAvailabilityGrouping(true, undefined), true);
  assert.equal(usesAvailabilityGrouping(true, "in-stock"), false);
  assert.equal(usesAvailabilityGrouping(true, "out-of-stock"), false);
  assert.equal(usesAvailabilityGrouping(false, undefined), false);
  assert.equal(usesAvailabilityGrouping(false, "in-stock"), false);
});

test("catalog sort columns stay the existing modes, with id only when requested", () => {
  assert.deepEqual(catalogSortColumn(undefined), { column: "created_at", ascending: false });
  assert.deepEqual(catalogSortColumn("newest"), { column: "created_at", ascending: false });
  assert.deepEqual(catalogSortColumn("oldest"), { column: "created_at", ascending: true });
  assert.deepEqual(catalogSortColumn("price-asc"), { column: "effective_price", ascending: true });
  assert.deepEqual(catalogSortColumn("price-desc"), { column: "effective_price", ascending: false });
  assert.deepEqual(catalogSortColumn("name-asc"), { column: "title", ascending: true });
  assert.deepEqual(catalogSortColumn("name-desc"), { column: "title", ascending: false });
  assert.deepEqual(
    publicCatalogOrder("price-asc", false).map((item) => item.column),
    ["effective_price"],
  );
  assert.deepEqual(
    publicCatalogOrder("price-asc", true).map((item) => item.column),
    ["effective_price", "id"],
  );
});

type Fixture = {
  id: string;
  title: string;
  effective_price: number;
  created_at: string;
  stock: number | null;
  sellable_stock: number | null;
};

function compare(sort: string | undefined, left: Fixture, right: Fixture): number {
  const spec = catalogSortColumn(sort);
  const leftValue = left[spec.column as "title" | "effective_price" | "created_at"];
  const rightValue = right[spec.column as "title" | "effective_price" | "created_at"];
  if (leftValue < rightValue) return spec.ascending ? -1 : 1;
  if (leftValue > rightValue) return spec.ascending ? 1 : -1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function pageByGroups(items: Fixture[], sort: string | undefined, page: number, limit: number) {
  const available = items
    .filter((item) => isPubliclyPurchasable(item))
    .sort((left, right) => compare(sort, left, right));
  const exhausted = items
    .filter((item) => !isPubliclyPurchasable(item))
    .sort((left, right) => compare(sort, left, right));
  const offset = (page - 1) * limit;
  const slices = planAvailabilityPage(offset, limit, available.length);
  return slices.flatMap((slice) => {
    const source = slice.group === "available" ? available : exhausted;
    return source.slice(slice.from, slice.to + 1);
  });
}

const FIXTURES: Fixture[] = [
  { id: "a", title: "Alpha", effective_price: 20, created_at: "2024-01-02", stock: 5, sellable_stock: 5 },
  { id: "b", title: "Bravo", effective_price: 10, created_at: "2024-01-03", stock: 4, sellable_stock: 0 },
  { id: "c", title: "Charlie", effective_price: 10, created_at: "2024-01-01", stock: 2, sellable_stock: 2 },
  { id: "d", title: "Delta", effective_price: 30, created_at: "2024-01-04", stock: 8, sellable_stock: null },
  { id: "e", title: "Echo", effective_price: 10, created_at: "2024-01-05", stock: null, sellable_stock: null },
  { id: "f", title: "Foxtrot", effective_price: 40, created_at: "2024-01-06", stock: 9, sellable_stock: -1 },
  { id: "g", title: "Golf", effective_price: 15, created_at: "2024-01-07", stock: 1, sellable_stock: 1 },
];

test("mixed pages keep the chosen sort inside each availability group", () => {
  for (const sort of [undefined, "oldest", "price-asc", "price-desc", "name-asc", "name-desc"] as const) {
    const available = FIXTURES.filter((item) => isPubliclyPurchasable(item)).sort((left, right) =>
      compare(sort, left, right),
    );
    const exhausted = FIXTURES.filter((item) => !isPubliclyPurchasable(item)).sort((left, right) =>
      compare(sort, left, right),
    );
    const ordered = [...available, ...exhausted];
    const seen = new Set<string>();

    for (let page = 1; page <= 4; page += 1) {
      const slice = pageByGroups(FIXTURES, sort, page, 2);
      assert.deepEqual(slice.map((item) => item.id), ordered.slice((page - 1) * 2, page * 2).map((item) => item.id));
      for (const item of slice) {
        assert.equal(seen.has(item.id), false);
        seen.add(item.id);
      }
    }

    assert.deepEqual([...seen], ordered.map((item) => item.id));
    const boundary = ordered.findIndex((item) => !isPubliclyPurchasable(item));
    assert.ok(ordered.slice(0, boundary).every((item) => isPubliclyPurchasable(item)));
    assert.ok(ordered.slice(boundary).every((item) => !isPubliclyPurchasable(item)));
  }

  const byPrice = pageByGroups(FIXTURES, "price-asc", 1, 10).map((item) => item.id);
  assert.deepEqual(byPrice, ["c", "g", "a", "d", "b", "e", "f"]);
  assert.ok(byPrice.indexOf("a") < byPrice.indexOf("b"));
});

test("416 without a count is not an empty available group", () => {
  assert.deepEqual(
    decideAvailableCount({ errorCode: "PGRST103", status: 416, count: null }),
    { action: "count" },
  );
  assert.deepEqual(
    decideAvailableCount({ errorCode: null, status: 416, count: null }),
    { action: "count" },
  );
  assert.deepEqual(
    decideAvailableCount({ errorCode: "PGRST103", status: 416, count: 20 }),
    { action: "use", count: 20 },
  );
  assert.deepEqual(
    decideAvailableCount({ errorCode: "PGRST500", status: 500, count: null }),
    { action: "error" },
  );
  assert.deepEqual(
    decideAvailableCount({ errorCode: null, status: 200, count: 0 }),
    { action: "use", count: 0 },
  );

  assert.deepEqual(planGroupedFetch(20, 10, 30, 20), {
    kind: "exhausted-only",
    from: 0,
    to: 9,
  });
  assert.deepEqual(planGroupedFetch(0, 5, 12, 0), {
    kind: "exhausted-only",
    from: 0,
    to: 4,
  });
  assert.deepEqual(planGroupedFetch(10, 5, 20, 12), {
    kind: "boundary",
    exhaustedFrom: 0,
    exhaustedTo: 2,
  });
  assert.deepEqual(planGroupedFetch(50, 10, 30, 20), { kind: "empty" });
  assert.deepEqual(planGroupedFetch(0, 10, 10, 12), { kind: "invalid" });
});

test("grouped pages stay complete for mixed, exhausted, and available catalogs", () => {
  function idsFor(available: number, exhausted: number) {
    return [
      ...Array.from({ length: available }, (_, index) => `a${index}`),
      ...Array.from({ length: exhausted }, (_, index) => `e${index}`),
    ];
  }

  function readPlan(available: number, exhausted: number, limit: number) {
    const total = available + exhausted;
    const ids = idsFor(available, exhausted);
    const seen: string[] = [];
    for (let offset = 0; offset < total; offset += limit) {
      const plan = planGroupedFetch(offset, limit, total, available);
      assert.notEqual(plan.kind, "invalid");
      assert.notEqual(plan.kind, "empty");
      if (plan.kind === "available-only") {
        seen.push(...ids.slice(offset, Math.min(offset + limit, total)));
      } else if (plan.kind === "exhausted-only") {
        seen.push(...ids.slice(available + plan.from, available + plan.to + 1));
      } else if (plan.kind === "boundary") {
        seen.push(...ids.slice(offset, available));
        seen.push(...ids.slice(available + plan.exhaustedFrom, available + plan.exhaustedTo + 1));
      }
    }
    assert.deepEqual(seen, ids);
  }

  readPlan(12, 8, 5);
  readPlan(0, 8, 5);
  readPlan(8, 0, 5);
  readPlan(1, 1, 20);
});

test("page windows cover a full available catalog, a full exhausted catalog, and a split page", () => {
  assert.deepEqual(planAvailabilityPage(0, 10, 25), [{ group: "available", from: 0, to: 9 }]);
  assert.deepEqual(planAvailabilityPage(20, 10, 25), [{ group: "available", from: 20, to: 24 }, { group: "exhausted", from: 0, to: 4 }]);
  assert.deepEqual(planAvailabilityPage(0, 10, 0), [{ group: "exhausted", from: 0, to: 9 }]);
  assert.deepEqual(planAvailabilityPage(30, 10, 4), [{ group: "exhausted", from: 26, to: 35 }]);
  assert.deepEqual(planAvailabilityPage(0, 10, 10), [{ group: "available", from: 0, to: 9 }]);
});

test("restock moves a product back to the purchasable group on the next read", () => {
  const product = { id: "restock", stock: 4, sellable_stock: 0 };
  assert.equal(isPubliclyPurchasable(product), false);
  product.sellable_stock = 4;
  assert.equal(isPubliclyPurchasable(product), true);
});

test("discovery keeps a random draw, but exhausted ids stay after purchasable ids", () => {
  const rows = [
    { id: "a", stock: 1, sellable_stock: 1 },
    { id: "b", stock: 5, sellable_stock: 0 },
    { id: "c", stock: 2, sellable_stock: 2 },
    { id: "d", stock: null, sellable_stock: null },
    { id: "a", stock: 1, sellable_stock: 1 },
  ];
  const reverse = (ids: string[]) => [...ids].reverse();
  assert.deepEqual(selectAvailabilityFirstIds(rows, 10, reverse), ["c", "a", "d", "b"]);
  assert.deepEqual(selectAvailabilityFirstIds(rows, 1, reverse), ["c"]);
  assert.deepEqual(
    selectAvailabilityFirstIds(
      [
        { id: "b", stock: 5, sellable_stock: 0 },
        { id: "d", stock: null, sellable_stock: null },
      ],
      10,
      reverse,
    ),
    ["d", "b"],
  );
});

test("sellable reads share one cached release and client checkout does not import it", () => {
  const root = new URL("../../", import.meta.url);
  const once = readFileSync(new URL("lib/orders/release-expired-holds-once.ts", root), "utf8");
  assert.match(once, /cache\(/);
  assert.match(once, /createAdminClient\(\)/);
  assert.match(once, /releaseExpiredCheckoutHolds/);

  for (const relative of [
    "actions/products/get-products.ts",
    "actions/products/get-home-discovery-products.ts",
    "actions/products/get-sale-slider-products.ts",
  ]) {
    const source = readFileSync(new URL(relative, root), "utf8");
    assert.match(source, /release-expired-holds-once/);
    assert.match(source, /releaseExpiredHoldsBeforeSellableRead\(\)/);
  }

  const checkout = readFileSync(
    new URL("components/checkout/CheckoutPageContent.tsx", root),
    "utf8",
  );
  assert.equal(checkout.includes("release-expired-holds-once"), false);
});

test("storefront lists opt in and the admin product table does not", () => {
  const root = new URL("../../", import.meta.url);
  const admin = readFileSync(new URL("app/admin/(protected)/products/page.tsx", root), "utf8");
  const catalog = readFileSync(new URL("app/(shop)/products/page.tsx", root), "utf8");
  const brand = readFileSync(new URL("app/(shop)/brands/[slug]/page.tsx", root), "utf8");
  const home = readFileSync(new URL("app/(shop)/page.tsx", root), "utf8");

  assert.equal(admin.includes("prioritizeAvailable"), false);
  assert.equal(catalog.includes("prioritizeAvailable: true"), true);
  assert.equal(brand.includes("prioritizeAvailable: true"), true);
  assert.equal(home.includes("prioritizeAvailable: true"), true);
});
