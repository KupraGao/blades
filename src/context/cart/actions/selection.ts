import type { CartItem } from "../types";

// =================================================
// TOGGLE / SET SELECTION
// =================================================

export function toggleItemSelected({
  currentItems,
  id,
}: {
  currentItems: CartItem[];
  id: string;
}): CartItem[] {
  return currentItems.map((item) =>
    item.id === id
      ? {
          ...item,
          selected: !item.selected,
        }
      : item,
  );
}

export function setAllSelected({
  currentItems,
  selected,
}: {
  currentItems: CartItem[];
  selected: boolean;
}): CartItem[] {
  return currentItems.map((item) => ({
    ...item,
    selected,
  }));
}

export function removePurchasedQuantities({
  currentItems,
  lines,
}: {
  currentItems: CartItem[];
  lines: { productId: string; quantity: number }[];
}): CartItem[] {
  const remaining = new Map<string, number>();

  for (const line of lines) {
    const productId = line.productId.trim();
    const quantity = line.quantity;

    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      continue;
    }

    remaining.set(productId, (remaining.get(productId) ?? 0) + quantity);
  }

  return currentItems.flatMap((item) => {
    const purchased = remaining.get(item.id) ?? 0;

    if (purchased <= 0) {
      return [item];
    }

    remaining.set(item.id, 0);
    const nextQuantity = item.quantity - purchased;

    if (nextQuantity <= 0) {
      return [];
    }

    return [{ ...item, quantity: nextQuantity }];
  });
}

export function removeItemsByIds({
  currentItems,
  ids,
}: {
  currentItems: CartItem[];
  ids: string[];
}): CartItem[] {
  if (ids.length === 0) {
    return currentItems;
  }

  const idSet = new Set(ids);

  return currentItems.filter((item) => !idSet.has(item.id));
}
