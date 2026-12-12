import { cache } from "react";

import { releaseExpiredCheckoutHolds } from "@/lib/orders/checkout-selection-hold";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * One release per server request. Callers still await it before reading
 * sellable stock. The RPC and its rules are unchanged.
 * The admin client is created here so distinct client objects do not
 * split the React cache key.
 */
export const releaseExpiredHoldsBeforeSellableRead = cache(async () => {
  return releaseExpiredCheckoutHolds(createAdminClient());
});
