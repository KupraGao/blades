// Physical stock stays on products.stock.
// Sellable quantity is physical stock minus active reservations.
// Before the checkout lifecycle migration, sellable_stock is absent and
// the physical column is the only quantity the catalog can read.

type StockRow = {
  stock?: unknown;
  sellable_stock?: unknown;
};

export function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  column: string,
): boolean {
  if (!error) {
    return false;
  }

  if (error.code === "42703" || error.code === "PGRST204") {
    return true;
  }

  return (error.message ?? "").includes(column);
}

export function readAvailableStock(product: StockRow): number {
  if (product.sellable_stock !== undefined && product.sellable_stock !== null) {
    const sellable = Number(product.sellable_stock);

    if (Number.isFinite(sellable)) {
      return sellable;
    }
  }

  const stock = Number(product.stock);

  return Number.isFinite(stock) ? stock : 0;
}
