import type { SupabaseClient } from "@supabase/supabase-js";

export const PRODUCT_IMAGE_UPLOAD_FAILED = "PRODUCT_IMAGE_UPLOAD_FAILED";

export function productImageStorageFileName() {
  return `${crypto.randomUUID()}-product-image.webp`;
}

// Register object names before any network writes. After an interrupted upload
// deletion can reclaim even a master that never acquired a product_images row.
export async function beginProductImageWrite(
  client: SupabaseClient, productId: string, masterNames: string[], creating = false,
) {
  const token = crypto.randomUUID();
  const { error } = await client.from("product_image_writers").insert({
    token, product_id: creating ? null : productId,
    creating_product_id: creating ? productId : null, master_names: masterNames,
  });
  if (error) throw new Error("WRITES_BLOCKED");
  return async () => {
    // Deleting by token is idempotent, including after a lost HTTP response.
    // The catalog write already succeeded. Reporting a failed create here would
    // invite a duplicate submission. Leave the lease for recovery on failure.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await client.from("product_image_writers").delete().eq("token", token);
        if (!result.error) return;
      } catch {
        // Network errors can arrive after the database committed the release.
      }
    }
    console.warn("Product image writer release unconfirmed", { token, productId });
  };
}
