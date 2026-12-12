"use server";

import { connection } from "next/server";

import { HOME_DISCOVERY_LIMIT } from "@/lib/catalog/catalog-search-params";
import { releaseExpiredHoldsBeforeSellableRead } from "@/lib/orders/release-expired-holds-once";
import { selectAvailabilityFirstIds } from "@/lib/products/public-availability-order";
import { isMissingColumnError } from "@/lib/products/sellable-stock";
import { PRODUCT_IMAGES_NESTED_ORDER } from "@/lib/products/sort-product-images";
import { createClient } from "@/lib/supabase/server";

const PRODUCT_CARD_SELECT = `
  *,
  brands(id,name,slug,logo),
  product_images(id,image_url,is_main,sort_order,variant_widths),
  product_categories(category_id,categories(id,name_ka,name_en))
`;

const ID_PAGE_SIZE = 1000;

function shuffleUniqueIds(ids: string[]): string[] {
  const unique = [...new Set(ids)];

  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = unique[i]!;
    unique[i] = unique[j]!;
    unique[j] = current;
  }

  return unique;
}

async function fetchDiscoveryStockRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  columns: "id, stock, sellable_stock" | "id, stock",
) {
  const rows: Array<{ id?: unknown; stock?: unknown; sellable_stock?: unknown }> = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("products")
      .select(columns)
      .range(from, from + ID_PAGE_SIZE - 1);

    if (error) {
      // A full final batch requires one more request to discover the end.
      if (error.code === "PGRST103" && from > 0) break;
      return { rows: null, error };
    }

    if (!data?.length) break;

    rows.push(
      ...(data as Array<{ id?: unknown; stock?: unknown; sellable_stock?: unknown }>),
    );

    if (data.length < ID_PAGE_SIZE) break;
    from += ID_PAGE_SIZE;
  }

  return { rows, error: null };
}

/**
 * Home discovery: up to 10 unique random storefront products.
 * Purchasable products are drawn first. Exhausted products fill only
 * the remaining slots, still in random order inside that group.
 * `connection()` opts this request into dynamic rendering so the shuffle
 * is not frozen by static/ISR cache.
 * Same function is the server action for Recommended Refresh (no second algorithm).
 */
export async function getHomeDiscoveryProducts(
  previousIds?: string[],
): Promise<{ products: any[]; catalogSize: number } | null> {
  await connection();

  try {
    await releaseExpiredHoldsBeforeSellableRead();
  } catch {
    // Discovery still reads the latest sellable values the catalog can see.
  }

  const supabase = await createClient();
  let stockRows = await fetchDiscoveryStockRows(supabase, "id, stock, sellable_stock");
  if (stockRows.error && isMissingColumnError(stockRows.error, "sellable_stock")) {
    stockRows = await fetchDiscoveryStockRows(supabase, "id, stock");
  }
  if (stockRows.error || !stockRows.rows) {
    console.error("Home discovery ID query failed", {
      code: stockRows.error?.code ?? "incomplete_result",
    });
    return null;
  }

  const catalogSize = new Set(
    stockRows.rows.flatMap((row) => (row?.id ? [String(row.id)] : [])),
  ).size;

  if (stockRows.rows.length === 0) {
    return { products: [], catalogSize: 0 };
  }

  const previous = Array.isArray(previousIds)
    ? previousIds.map((id) => String(id))
    : [];

  let selectedIds = selectAvailabilityFirstIds(
    stockRows.rows,
    HOME_DISCOVERY_LIMIT,
    shuffleUniqueIds,
  );

  if (
    catalogSize > HOME_DISCOVERY_LIMIT &&
    previous.length === selectedIds.length &&
    selectedIds.every((id, index) => id === previous[index])
  ) {
    selectedIds = selectAvailabilityFirstIds(
      stockRows.rows,
      HOME_DISCOVERY_LIMIT,
      shuffleUniqueIds,
    );
  }

  if (selectedIds.length === 0) {
    return { products: [], catalogSize };
  }

  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_CARD_SELECT)
    .in("id", selectedIds)
    .order("sort_order", PRODUCT_IMAGES_NESTED_ORDER);

  if (error) {
    console.error("Home discovery product query failed", { code: error.code });
    return null;
  }

  const byId = new Map(
    (data ?? []).map((product) => [String(product.id), product]),
  );

  const products = selectedIds
    .map((id) => byId.get(id))
    .filter((product): product is NonNullable<typeof product> => Boolean(product));

  return { products, catalogSize };
}
