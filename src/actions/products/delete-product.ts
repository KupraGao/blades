"use server";

import { deleteProductsBulk } from "./delete-products-bulk";

export async function deleteProduct(productId: string) {
  return deleteProductsBulk({ productIds: [productId] });
}
