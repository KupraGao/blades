import { readAvailableStock } from "@/lib/products/sellable-stock";

export type StockColumn = "sellable_stock" | "stock";
export type PurchasableGroup = "available" | "exhausted";

type StockSnapshot = {
  stock?: unknown;
  sellable_stock?: unknown;
};

/**
 * Same gate as the storefront buy button: readAvailableStock > 0.
 * NULL sellable_stock falls back to physical stock. NULL stock is not a
 * positive quantity. A positive physical stock with sellable_stock <= 0
 * stays unavailable.
 */
export function isPubliclyPurchasable(product: StockSnapshot): boolean {
  return readAvailableStock(product) > 0;
}

export function usesAvailabilityGrouping(
  prioritizeAvailable: boolean,
  stock: string | undefined,
): boolean {
  return prioritizeAvailable && stock !== "in-stock" && stock !== "out-of-stock";
}

export function catalogSortColumn(sort: string | undefined): {
  column: string;
  ascending: boolean;
} {
  switch (sort) {
    case "oldest":
      return { column: "created_at", ascending: true };
    case "price-asc":
      return { column: "effective_price", ascending: true };
    case "price-desc":
      return { column: "effective_price", ascending: false };
    case "name-asc":
      return { column: "title", ascending: true };
    case "name-desc":
      return { column: "title", ascending: false };
    default:
      return { column: "created_at", ascending: false };
  }
}

/** Primary catalog sort, plus id so equal keys stay stable across pages. */
export function publicCatalogOrder(
  sort: string | undefined,
  stable: boolean,
): Array<{ column: string; ascending: boolean }> {
  const primary = catalogSortColumn(sort);
  const columns = [{ column: primary.column, ascending: primary.ascending }];
  if (stable) {
    columns.push({ column: "id", ascending: true });
  }
  return columns;
}

/**
 * PostgREST filter equivalent of isPubliclyPurchasable.
 * sellable_stock > 0 is not enough: NULL sellable_stock uses physical stock.
 * Ordering by sellable_stock itself would also reorder available products.
 */
export function purchasableGroupFilter(
  column: StockColumn,
  group: PurchasableGroup,
): { op: "gt"; column: StockColumn } | { op: "or"; value: string } {
  if (column === "stock") {
    if (group === "available") {
      return { op: "gt", column: "stock" };
    }
    return { op: "or", value: "stock.lte.0,stock.is.null" };
  }

  if (group === "available") {
    return {
      op: "or",
      value: "sellable_stock.gt.0,and(sellable_stock.is.null,stock.gt.0)",
    };
  }

  return {
    op: "or",
    value:
      "sellable_stock.lte.0,and(sellable_stock.is.null,stock.lte.0),and(sellable_stock.is.null,stock.is.null)",
  };
}

export type AvailabilityPageSlice = {
  group: PurchasableGroup;
  from: number;
  to: number;
};

export type AvailableCountDecision =
  | { action: "use"; count: number }
  | { action: "count" }
  | { action: "error" };

function isReliableCount(count: number | null | undefined): count is number {
  return typeof count === "number" && Number.isInteger(count) && count >= 0;
}

/**
 * A 416 / PGRST103 body does not include a usable count in supabase-js.
 * A numeric count is accepted even on that status. Any other error is not
 * an empty group and must not be replaced with a zero count.
 */
export function decideAvailableCount(input: {
  errorCode?: string | null;
  status?: number | null;
  count: number | null;
}): AvailableCountDecision {
  const outOfRange = input.errorCode === "PGRST103" || input.status === 416;
  if (input.errorCode && !outOfRange) {
    return { action: "error" };
  }
  if (
    input.status != null &&
    input.status >= 400 &&
    input.status !== 416 &&
    !outOfRange
  ) {
    return { action: "error" };
  }
  if (isReliableCount(input.count)) {
    return { action: "use", count: input.count };
  }
  return { action: "count" };
}

export type GroupedFetchPlan =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "available-only" }
  | { kind: "exhausted-only"; from: number; to: number }
  | { kind: "boundary"; exhaustedFrom: number; exhaustedTo: number };

/** Page window once both totals are known. `to` is inclusive. */
export function planGroupedFetch(
  offset: number,
  limit: number,
  total: number,
  availableCount: number,
): GroupedFetchPlan {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(limit) ||
    !Number.isInteger(total) ||
    !Number.isInteger(availableCount) ||
    offset < 0 ||
    limit < 1 ||
    total < 0 ||
    availableCount < 0 ||
    availableCount > total
  ) {
    return { kind: "invalid" };
  }

  if (offset >= total) {
    return { kind: "empty" };
  }

  const pageEnd = Math.min(offset + limit, total);
  const availableOnPage = Math.max(0, Math.min(pageEnd, availableCount) - offset);
  const exhaustedOnPage = pageEnd - Math.max(offset, availableCount);

  if (availableOnPage > 0 && exhaustedOnPage <= 0) {
    return { kind: "available-only" };
  }

  if (availableOnPage <= 0 && exhaustedOnPage > 0) {
    const from = offset - availableCount;
    return { kind: "exhausted-only", from, to: from + exhaustedOnPage - 1 };
  }

  if (availableOnPage > 0 && exhaustedOnPage > 0) {
    return {
      kind: "boundary",
      exhaustedFrom: 0,
      exhaustedTo: exhaustedOnPage - 1,
    };
  }

  return { kind: "empty" };
}

/**
 * Page window over [available..., exhausted...] without loading either group.
 * `to` is inclusive, matching Supabase range().
 */
export function planAvailabilityPage(
  offset: number,
  limit: number,
  availableCount: number,
): AvailabilityPageSlice[] {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(limit) ||
    !Number.isInteger(availableCount) ||
    offset < 0 ||
    limit < 1 ||
    availableCount < 0
  ) {
    return [];
  }

  const slices: AvailabilityPageSlice[] = [];
  const availableFrom = Math.min(offset, availableCount);
  const availableToExclusive = Math.min(offset + limit, availableCount);

  if (availableToExclusive > availableFrom) {
    slices.push({
      group: "available",
      from: availableFrom,
      to: availableToExclusive - 1,
    });
  }

  const exhaustedNeed = limit - (availableToExclusive - availableFrom);
  if (exhaustedNeed > 0) {
    const exhaustedFrom = offset > availableCount ? offset - availableCount : 0;
    slices.push({
      group: "exhausted",
      from: exhaustedFrom,
      to: exhaustedFrom + exhaustedNeed - 1,
    });
  }

  return slices;
}

export function selectAvailabilityFirstIds(
  rows: Array<{ id?: unknown; stock?: unknown; sellable_stock?: unknown }>,
  limit: number,
  shuffle: (ids: string[]) => string[],
): string[] {
  const available: string[] = [];
  const exhausted: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (row?.id == null) continue;
    const id = String(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (isPubliclyPurchasable(row)) available.push(id);
    else exhausted.push(id);
  }

  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;
  const selected = shuffle(available).slice(0, safeLimit);
  if (selected.length < safeLimit) {
    selected.push(...shuffle(exhausted).slice(0, safeLimit - selected.length));
  }
  return selected;
}
