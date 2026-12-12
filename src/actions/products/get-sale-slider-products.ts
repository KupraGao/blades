"use server";

import { SALE_PRODUCTS_SLIDER_LIMIT } from "@/lib/catalog/catalog-search-params";
import { releaseExpiredHoldsBeforeSellableRead } from "@/lib/orders/release-expired-holds-once";
import {
  publicCatalogOrder,
  purchasableGroupFilter,
  type StockColumn,
} from "@/lib/products/public-availability-order";
import { isMissingColumnError } from "@/lib/products/sellable-stock";
import { createClient } from "@/lib/supabase/server";

export type SaleSliderProduct = {
  id: string;
  title: string;
  price: number;
  sale_price: number | null;
  stock: number;
  sellable_stock?: number | null;
  product_images: {
    id: string;
    image_url: string;
    is_main: boolean;
    variant_widths?: unknown;
  }[];
};

const SALE_IMAGE_SELECT = "product_images(id, image_url, is_main, variant_widths)";

function saleProductSelect(column: StockColumn) {
  const stockFields = column === "sellable_stock" ? "stock, sellable_stock" : "stock";
  return `id, title, price, sale_price, ${stockFields}, ${SALE_IMAGE_SELECT}`;
}

export async function getSaleSliderProducts(): Promise<SaleSliderProduct[]> {
  try {
    await releaseExpiredHoldsBeforeSellableRead();
  } catch {
    // The slider still reads the latest sellable values the catalog can see.
  }

  const supabase = await createClient();
  return loadSaleSliderProducts(supabase, "sellable_stock");
}

async function loadSaleSliderProducts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  column: StockColumn,
): Promise<SaleSliderProduct[]> {
  const limit = SALE_PRODUCTS_SLIDER_LIMIT;
  const available = await fetchSaleGroup(supabase, column, "available", limit);

  if (available.error) {
    if (column === "sellable_stock" && isMissingColumnError(available.error, "sellable_stock")) {
      return loadSaleSliderProducts(supabase, "stock");
    }
    console.log("SALE SLIDER PRODUCTS FETCH ERROR:", available.error);
    return [];
  }

  const availableRows = (available.data ?? []) as unknown as SaleSliderProduct[];
  if (availableRows.length >= limit) return availableRows;

  const exhausted = await fetchSaleGroup(
    supabase,
    column,
    "exhausted",
    limit - availableRows.length,
  );

  if (exhausted.error) {
    if (column === "sellable_stock" && isMissingColumnError(exhausted.error, "sellable_stock")) {
      return loadSaleSliderProducts(supabase, "stock");
    }
    console.log("SALE SLIDER PRODUCTS FETCH ERROR:", exhausted.error);
    return availableRows;
  }

  return [
    ...availableRows,
    ...((exhausted.data ?? []) as unknown as SaleSliderProduct[]),
  ];
}

function fetchSaleGroup(
  supabase: Awaited<ReturnType<typeof createClient>>,
  column: StockColumn,
  group: "available" | "exhausted",
  limit: number,
) {
  const filter = purchasableGroupFilter(column, group);
  let query = supabase
    .from("products")
    .select(saleProductSelect(column))
    .not("sale_price", "is", null);

  query = filter.op === "gt" ? query.gt(filter.column, 0) : query.or(filter.value);

  for (const item of publicCatalogOrder(undefined, true)) {
    query = query.order(item.column, { ascending: item.ascending });
  }

  const to = Math.max(limit - 1, 0);
  return query.range(0, to);
}
