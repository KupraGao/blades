"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { processProductCleanup } from "@/lib/products/product-image-storage-cleanup";

export type DeleteProductResult =
  | "productDeleted" | "productCleanupPending" | "productDeleteOrder"
  | "productDeletePayment" | "productDeleteBusy" | "productDeletePaused" | "productDeleteFailed" | "productDeleteUnconfirmed";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function deleteProductsBulk({ productIds }: { productIds: string[] }): Promise<DeleteProductResult> {
  await requireAdmin();
  // A rollback build keeps deletion disabled even for existing admin sessions.
  if (process.env.CATALOG_PRODUCT_DELETE_ENABLED !== "true") return "productDeletePaused";
  if (!Array.isArray(productIds) || !productIds.length ||
      !productIds.every(id => typeof id === "string" && id.length === 36 && UUID.test(id))) {
    return "productDeleteFailed";
  }

  const ids = [...new Set(productIds.map(id => id.toLowerCase()))].sort();
  // The same selection must find its committed result after a lost HTTP response.
  const digest = createHash("sha256").update(ids.join(",")).digest("hex");
  const request = [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16),
    digest.slice(16, 20), digest.slice(20, 32)].join("-");
  const client = createAdminClient();
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
  const { data, error } = await client.rpc("delete_catalog_products", {
    p_request: request, p_ids: ids, p_image_base: origin + "/storage/v1/object/public/product-images/",
  });
  if (error) {
    if (error.message === "catalog:order" || (error.code === "23503" &&
        error.message.includes("order_items_product_id_fkey"))) return "productDeleteOrder";
    if (error.message === "catalog:payment" || (error.code === "23503" &&
        error.message.includes("checkout_items_catalog_product_fkey"))) return "productDeletePayment";
    if (["55P03", "40P01", "40001"].includes(error.code) || error.message === "catalog:busy") {
      return "productDeleteBusy";
    }
    if (error.code === "P0001" || error.code === "23503") return "productDeleteFailed";
    return "productDeleteUnconfirmed";
  }
  if (data !== request) return "productDeleteUnconfirmed";

  revalidatePath("/admin/products");
  revalidatePath("/products");
  for (const id of ids) revalidatePath(`/products/${id}`);
  try {
    await processProductCleanup(client, request);
    const pending = await client.from("product_cleanup_files").select("name", { count: "exact", head: true })
      .eq("request_id", request).eq("done", false);
    if (!pending.error && pending.count === 0) return "productDeleted";
  } catch {
    console.warn("Product image cleanup pending", { request });
  }
  return "productCleanupPending";
}
