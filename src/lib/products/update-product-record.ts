import { SupabaseClient } from "@supabase/supabase-js";
import { productMapper } from "./product-mapper";

export async function updateProductRecord(
  supabase:SupabaseClient,
  productId:string,
  productData:ReturnType<typeof productMapper>
){

  // =================================================
  // PRODUCT UPDATE
  // =================================================

  const reserved = await supabase
    .from("products")
    .select("reserved_quantity")
    .eq("id", productId)
    .maybeSingle();
  const reservedQuantity = Number(reserved.data?.reserved_quantity ?? 0);

  if (
    !reserved.error
    && Number.isInteger(reservedQuantity)
    && reservedQuantity > 0
    && productData.stock < reservedQuantity
  ) {
    throw new Error("stock_below_reservations");
  }

  const{error}=await supabase
    .from("products")
    .update(productData)
    .eq("id",productId);

  // =================================================
  // UPDATE ERROR
  // =================================================

  if(error){
    console.log("UPDATE ERROR:",error);
    throw error;
  }

}