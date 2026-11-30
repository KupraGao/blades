"use server";

import { releaseExpiredHoldsBeforeSellableRead } from "@/lib/orders/checkout-selection-hold";
import { isMissingColumnError } from "@/lib/products/sellable-stock";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { productSearchOrFilter } from "@/lib/products/product-search-filter";
import { PRODUCT_IMAGES_NESTED_ORDER } from "@/lib/products/sort-product-images";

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
};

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
}: GetProductsOptions = {},
  stockColumn: "sellable_stock" | "stock" = "sellable_stock",
) {
  // Expired prepared holds must not shrink sellable until a Checkout RPC runs.
  try {
    await releaseExpiredHoldsBeforeSellableRead(createAdminClient());
  } catch {
    // Catalog read still proceeds; ensure/begin remain a second release path.
  }

  const supabase = await createClient();

  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safeLimit =
    Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 20;

  const applyCategoryJoin = Boolean(categoryId) && !onSale;

  const categoryEmbed = applyCategoryJoin
    ? "product_categories!inner(category_id,categories(id,name_ka,name_en))"
    : "product_categories(category_id,categories(id,name_ka,name_en))";

  let query = supabase
    .from("products")
    .select(
      `
      *,
      brands(id,name,slug,logo),
      product_images(id,image_url,is_main,sort_order,variant_widths),
      ${categoryEmbed}
    `,
      {
        count: "exact",
      },
    );

  if (onSale) {
    query = query.not("sale_price", "is", null);
  } else if (categoryId) {
    query = query.eq("product_categories.category_id", categoryId);
  }

  if (brandId) {
    query = query.eq("brand_id", brandId);
  }

  if (stock === "in-stock") {
    query = query.gt(stockColumn, 0);
  }

  if (stock === "out-of-stock") {
    query = query.eq(stockColumn, 0);
  }

  // Catalog selling price = generated products.effective_price
  // (COALESCE(sale_price, price)). Requires
  // docs/sql/add-products-effective-price.sql in Supabase.
  if (minPrice !== null && minPrice !== undefined && Number.isFinite(minPrice)) {
    query = query.gte("effective_price", minPrice);
  }

  if (maxPrice !== null && maxPrice !== undefined && Number.isFinite(maxPrice)) {
    query = query.lte("effective_price", maxPrice);
  }

  if (search) {
    const searchFilter = productSearchOrFilter(search);
    if (searchFilter) {
      query = query.or(searchFilter);
    }
  }

  switch (sort) {
    case "oldest":
      query = query.order("created_at", { ascending: true });
      break;

    case "price-asc":
      query = query.order("effective_price", { ascending: true });
      break;

    case "price-desc":
      query = query.order("effective_price", { ascending: false });
      break;

    case "name-asc":
      query = query.order("title", { ascending: true });
      break;

    case "name-desc":
      query = query.order("title", { ascending: false });
      break;

    default:
      query = query.order("created_at", { ascending: false });
  }

  query = query.order("sort_order", PRODUCT_IMAGES_NESTED_ORDER);

  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  query = query.range(from, to);

  let { data, error, count } = await query;

  // An offset beyond the last row is a paging issue, e.g. a bookmarked
  // page after products were removed. Read the count for the same filters
  // so the storefront can redirect to the first page.
  if (error?.code === "PGRST103" && safePage > 1) {
    const firstPage = await query.range(0, 0);
    data = [];
    error = firstPage.error;
    count = firstPage.count;
  }

  if (error || !data || count === null) {
    if (stockColumn === "sellable_stock" && isMissingColumnError(error, "sellable_stock")) {
      return getProducts({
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
      }, "stock");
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
