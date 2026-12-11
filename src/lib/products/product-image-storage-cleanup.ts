import type { SupabaseClient } from "@supabase/supabase-js";
import { PRODUCT_IMAGES_BUCKET } from "./product-image-variant-storage";
import { PRODUCT_IMAGE_VARIANT_WIDTHS } from "./product-image-dimensions";

const FILE_NAME = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}-product-image(?:-w(\d+))?\.webp$/;

export function isExactProductImageObjectName(name: string): boolean {
  const match = FILE_NAME.exec(name);
  return !!match && match[0] === name && (!match[1] ||
    PRODUCT_IMAGE_VARIANT_WIDTHS.some(width => String(width) === match[1]));
}

// Only committed, exclusively owned keys are claimable. A timeout leaves a
// renewable lease in Postgres, including if the process dies after Storage returns.
export async function processProductCleanup(client: SupabaseClient, requestId: string | null) {
  const lease = crypto.randomUUID();
  const claim = await client.rpc("claim_product_cleanup", { p_lease: lease, p_request: requestId });
  if (claim.error) throw new Error("cleanup_claim_failed");

  const names: string[] = (claim.data ?? []).map((row: {name: string}) => row.name);
  if (!names.length) return 0;
  if (!names.every(isExactProductImageObjectName)) throw new Error("cleanup_invalid_key");

  const result = await client.storage.from(PRODUCT_IMAGES_BUCKET).remove(names);
  // Confirm each absence against Storage's metadata, even for a partial/error response.
  const finish = await client.rpc("finish_product_cleanup", { p_lease: lease });
  if (finish.error || result.error) throw new Error("cleanup_incomplete");
  return names.length;
}
