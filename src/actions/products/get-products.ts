"use server";

import { releaseExpiredHoldsBeforeSellableRead } from "@/lib/orders/release-expired-holds-once";
import { productSearchOrFilter } from "@/lib/products/product-search-filter";
import {
  decideAvailableCount,
  planGroupedFetch,
  publicCatalogOrder,
  purchasableGroupFilter,
  usesAvailabilityGrouping,
  type PurchasableGroup,
  type StockColumn,
} from "@/lib/products/public-availability-order";
import { isMissingColumnError } from "@/lib/products/sellable-stock";
import { PRODUCT_IMAGES_NESTED_ORDER } from "@/lib/products/sort-product-images";
import { createClient } from "@/lib/supabase/server";

type GetProductsOptions = {
  categoryId?: string;
  onSale?: boolean;
  brandId?: string;
  stock?: string;
  search?: string;
  sort?: string;
  page?: number;
  limit?: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  prioritizeAvailable?: boolean;
};

type CatalogProduct = {
  id: string;
  title: string;
  knife_type: string | null;
  price: number;
  sale_price?: number | null;
  stock: number;
  sellable_stock?: number | null;
  product_images: Array<{
    id: number;
    image_url: string;
    is_main: boolean;
    sort_order?: number | null;
    variant_widths?: unknown;
  }>;
  product_categories: Array<{
    categories: {
      id: string;
      name_ka: string;
      name_en: string;
    } | null;
  }>;
};

type ProductListQuery = {
  eq(column: string, value: string | number): ProductListQuery;
  not(column: string, operator: string, value: null): ProductListQuery;
  gt(column: string, value: number): ProductListQuery;
  gte(column: string, value: number): ProductListQuery;
  lte(column: string, value: number): ProductListQuery;
  or(filters: string): ProductListQuery;
  order(
    column: string,
    options?: { ascending?: boolean; referencedTable?: string },
  ): ProductListQuery;
  range(from: number, to: number): ProductListQuery;
};

type ProductQueryResult = {
  data: CatalogProduct[] | null;
  error: { code?: string | null; message?: string | null } | null;
  count: number | null;
  status?: number;
};

function productListSelect(categoryId?: string, onSale?: boolean) {
  const applyCategoryJoin = Boolean(categoryId) && !onSale;
  const categoryEmbed = applyCategoryJoin
    ? "product_categories!inner(category_id,categories(id,name_ka,name_en))"
    : "product_categories(category_id,categories(id,name_ka,name_en))";

  return `
      *,
      brands(id,name,slug,logo),
      product_images(id,image_url,is_main,sort_order,variant_widths),
      ${categoryEmbed}
    `;
}

function applyProductListFilters(
  query: ProductListQuery,
  options: GetProductsOptions,
  stockColumn: StockColumn,
  group: PurchasableGroup | "all",
) {
  const { categoryId, onSale = false, brandId, stock, search, minPrice, maxPrice } = options;
  let next = query;

  if (onSale) {
    next = next.not("sale_price", "is", null);
  } else if (categoryId) {
    next = next.eq("product_categories.category_id", categoryId);
  }

  if (brandId) {
    next = next.eq("brand_id", brandId);
  }

  if (group === "all") {
    if (stock === "in-stock") {
      next = next.gt(stockColumn, 0);
    }
    if (stock === "out-of-stock") {
      next = next.eq(stockColumn, 0);
    }
  } else {
    const filter = purchasableGroupFilter(stockColumn, group);
    next = filter.op === "gt" ? next.gt(filter.column, 0) : next.or(filter.value);
  }

  if (minPrice !== null && minPrice !== undefined && Number.isFinite(minPrice)) {
    next = next.gte("effective_price", minPrice);
  }

  if (maxPrice !== null && maxPrice !== undefined && Number.isFinite(maxPrice)) {
    next = next.lte("effective_price", maxPrice);
  }

  if (search) {
    const searchFilter = productSearchOrFilter(search);
    if (searchFilter) {
      next = next.or(searchFilter);
    }
  }

  return next;
}

function orderProductList(
  query: ProductListQuery,
  sort: string | undefined,
  stable: boolean,
) {
  let next = query;
  for (const item of publicCatalogOrder(sort, stable)) {
    next = next.order(item.column, { ascending: item.ascending });
  }
  return next.order("sort_order", PRODUCT_IMAGES_NESTED_ORDER);
}

async function readProductQuery(query: ProductListQuery): Promise<ProductQueryResult> {
  return query as unknown as Promise<ProductQueryResult>;
}

export async function getProducts({
  categoryId,
  onSale = false,
  brandId,
  stock,
  search,
  sort,
  page = 1,
  limit = 20,
  minPrice = null,
  maxPrice = null,
  prioritizeAvailable = false,
}: GetProductsOptions = {},
  stockColumn: StockColumn = "sellable_stock",
) {
  // Expired prepared holds must not shrink sellable until a Checkout RPC runs.
  try {
    await releaseExpiredHoldsBeforeSellableRead();
  } catch {
    // Catalog read still proceeds; ensure/begin remain a second release path.
  }

  const supabase = await createClient();
  const options: GetProductsOptions = {
    categoryId,
    onSale,
    brandId,
    stock,
    search,
    sort,
    page,
    limit,
    minPrice,
    maxPrice,
    prioritizeAvailable,
  };

  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeLimit = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 20;

  function baseQuery(mode: "page" | "count" | "rows") {
    const selectOptions =
      mode === "rows"
        ? undefined
        : { count: "exact" as const, head: mode === "count" };

    return supabase
      .from("products")
      .select(productListSelect(categoryId, onSale), selectOptions) as unknown as ProductListQuery;
  }

  if (usesAvailabilityGrouping(prioritizeAvailable, stock)) {
    const grouped = await fetchAvailabilityGroups(
      (mode) => baseQuery(mode),
      options,
      stockColumn,
      safePage,
      safeLimit,
    );

    if (grouped.status === "missing_column") {
      if (stockColumn === "sellable_stock") {
        return getProducts(options, "stock");
      }
      console.error("Products query failed", { code: "missing_column" });
      return null;
    }

    if (grouped.status === "error") {
      console.error("Products query failed", { code: grouped.code ?? "incomplete_result" });
      return null;
    }

    return grouped.page;
  }

  let query = orderProductList(
    applyProductListFilters(baseQuery("page"), options, stockColumn, "all"),
    sort,
    prioritizeAvailable,
  );

  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;
  query = query.range(from, to);

  let { data, error, count } = await readProductQuery(query);

  // An offset beyond the last row is a paging issue, e.g. a bookmarked
  // page after products were removed. Read the count for the same filters
  // so the storefront can redirect to the first page.
  if (error?.code === "PGRST103" && safePage > 1) {
    const firstPage = await readProductQuery(query.range(0, 0));
    data = [];
    error = firstPage.error;
    count = firstPage.count;
  }

  if (error || !data || count === null) {
    if (stockColumn === "sellable_stock" && isMissingColumnError(error, "sellable_stock")) {
      return getProducts(options, "stock");
    }

    console.error("Products query failed", { code: error?.code ?? "incomplete_result" });
    return null;
  }

  return {
    products: data,
    total: count,
    totalPages: Math.ceil(count / safeLimit),
  };
}

type GroupOutcome =
  | { status: "ok"; page: { products: CatalogProduct[]; total: number; totalPages: number } }
  | { status: "missing_column" }
  | { status: "error"; code?: string | null };

function countSignals(result: ProductQueryResult) {
  return {
    errorCode: result.error?.code ?? null,
    status: result.status ?? null,
    count: result.count,
  };
}

function missingSellableColumn(result: ProductQueryResult, stockColumn: StockColumn) {
  return stockColumn === "sellable_stock" && isMissingColumnError(result.error, "sellable_stock");
}

async function fetchAvailabilityGroups(
  queryFor: (mode: "page" | "count" | "rows") => ProductListQuery,
  options: GetProductsOptions,
  stockColumn: StockColumn,
  safePage: number,
  safeLimit: number,
): Promise<GroupOutcome> {
  const offset = (safePage - 1) * safeLimit;
  const to = offset + safeLimit - 1;

  const availableProbe = orderProductList(
    applyProductListFilters(queryFor("page"), options, stockColumn, "available"),
    options.sort,
    true,
  ).range(offset, to);
  const totalProbe = applyProductListFilters(queryFor("count"), options, stockColumn, "all");

  const [availableResult, totalResult] = await Promise.all([
    readProductQuery(availableProbe),
    readProductQuery(totalProbe),
  ]);

  if (missingSellableColumn(availableResult, stockColumn) || missingSellableColumn(totalResult, stockColumn)) {
    return { status: "missing_column" };
  }

  const totalRead = await resolveExactCount(totalResult, stockColumn, () =>
    readProductQuery(applyProductListFilters(queryFor("count"), options, stockColumn, "all")),
  );
  if (totalRead.status !== "ok") return totalRead;
  const total = totalRead.count;
  const totalPages = Math.ceil(total / safeLimit);

  if (offset >= total) {
    return { status: "ok", page: { products: [], total, totalPages } };
  }

  const availableDecision = decideAvailableCount(countSignals(availableResult));
  if (availableDecision.action === "error") {
    return { status: "error", code: availableResult.error?.code ?? null };
  }

  let availableCount = availableDecision.action === "use" ? availableDecision.count : null;
  if (availableCount === null) {
    const extraResult = await readProductQuery(
      applyProductListFilters(queryFor("count"), options, stockColumn, "available"),
    );
    if (missingSellableColumn(extraResult, stockColumn)) {
      return { status: "missing_column" };
    }
    const extraDecision = decideAvailableCount(countSignals(extraResult));
    if (extraDecision.action !== "use") {
      return {
        status: "error",
        code: extraResult.error?.code ?? availableResult.error?.code ?? "PGRST103",
      };
    }
    availableCount = extraDecision.count;
  }

  const plan = planGroupedFetch(offset, safeLimit, total, availableCount);
  if (plan.kind === "invalid") {
    return { status: "error", code: "inconsistent_count" };
  }
  if (plan.kind === "empty") {
    return { status: "ok", page: { products: [], total, totalPages } };
  }

  const probeRows =
    !availableResult.error && availableResult.data && availableResult.data.length > 0
      ? availableResult.data
      : null;

  if (plan.kind === "available-only") {
    const rows = probeRows ?? await readGroupRows(
      queryFor,
      options,
      stockColumn,
      "available",
      offset,
      to,
    );
    if (!Array.isArray(rows)) return rows;
    return { status: "ok", page: { products: rows, total, totalPages } };
  }

  if (plan.kind === "exhausted-only") {
    const rows = await readGroupRows(
      queryFor,
      options,
      stockColumn,
      "exhausted",
      plan.from,
      plan.to,
    );
    if (!Array.isArray(rows)) return rows;
    return { status: "ok", page: { products: rows, total, totalPages } };
  }

  const availableSource = probeRows ?? await readGroupRows(
    queryFor,
    options,
    stockColumn,
    "available",
    offset,
    Math.max(offset, availableCount - 1),
  );
  if (!Array.isArray(availableSource)) return availableSource;
  const availableRows = availableSource.slice(0, availableCount - offset);

  const exhaustedRows = await readGroupRows(
    queryFor,
    options,
    stockColumn,
    "exhausted",
    plan.exhaustedFrom,
    plan.exhaustedTo,
  );
  if (!Array.isArray(exhaustedRows)) return exhaustedRows;

  return {
    status: "ok",
    page: { products: [...availableRows, ...exhaustedRows], total, totalPages },
  };
}

async function resolveExactCount(
  first: ProductQueryResult,
  stockColumn: StockColumn,
  recount: () => Promise<ProductQueryResult>,
): Promise<{ status: "ok"; count: number } | Exclude<GroupOutcome, { status: "ok" }>> {
  if (missingSellableColumn(first, stockColumn)) {
    return { status: "missing_column" };
  }
  const decision = decideAvailableCount(countSignals(first));
  if (decision.action === "use") return { status: "ok", count: decision.count };
  if (decision.action === "error") {
    return { status: "error", code: first.error?.code ?? null };
  }

  const second = await recount();
  if (missingSellableColumn(second, stockColumn)) {
    return { status: "missing_column" };
  }
  const retry = decideAvailableCount(countSignals(second));
  if (retry.action === "use") return { status: "ok", count: retry.count };
  return { status: "error", code: second.error?.code ?? first.error?.code ?? null };
}

async function readGroupRows(
  queryFor: (mode: "page" | "count" | "rows") => ProductListQuery,
  options: GetProductsOptions,
  stockColumn: StockColumn,
  group: PurchasableGroup,
  from: number,
  to: number,
): Promise<CatalogProduct[] | Exclude<GroupOutcome, { status: "ok" }>> {
  const result = await readProductQuery(
    orderProductList(
      applyProductListFilters(queryFor("rows"), options, stockColumn, group),
      options.sort,
      true,
    ).range(from, to),
  );

  if (missingSellableColumn(result, stockColumn)) {
    return { status: "missing_column" };
  }
  if (result.error || !result.data) {
    return {
      status: "error",
      code: result.error?.code ?? (result.status === 416 ? "PGRST103" : null),
    };
  }
  return result.data;
}
