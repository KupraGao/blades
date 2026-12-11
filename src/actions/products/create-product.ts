"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/require-admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseProductForm } from "@/lib/products/parse-product-form";
import { validateProduct } from "@/lib/products/validate-product";
import { productMapper } from "@/lib/products/product-mapper";
import { uploadMainImage } from "@/lib/products/upload-main-image";
import { beginProductImageWrite, productImageStorageFileName } from "@/lib/products/product-image-storage-key";
import { uploadGalleryImages } from "@/lib/products/upload-gallery-images";
import { attachProductCategories } from "@/lib/products/attach-product-categories";
import { insertMainImage } from "@/lib/products/insert-main-image";
import { insertProduct } from "@/lib/products/insert-product";

export async function createProduct(formData: FormData) {
  await requireAdmin();

  // =================================================
  // SUPABASE
  // =================================================

  const supabase = createAdminClient();

  // =================================================
  // FORM DATA
  // =================================================

  const {
    product,
    mainImage,
    galleryImages,
  } = parseProductForm(formData);

  // =================================================
  // VALIDATION
  // =================================================

  validateProduct(product);

  // =================================================
  // MAIN IMAGE REQUIRED
  // =================================================

  if (!mainImage) {
    throw new Error("მთავარი ფოტო აუცილებელია.");
  }

  // =================================================
  // PRODUCT
  // =================================================

  const productData = productMapper(product);
  const creatingId = crypto.randomUUID();
  const mainName = productImageStorageFileName();
  const galleryNames = galleryImages.map(productImageStorageFileName);
  const finishWrite = await beginProductImageWrite(supabase, creatingId, [mainName, ...galleryNames], true);

  // =================================================
  // MAIN IMAGE UPLOAD
  // =================================================

  const publicUrl = await uploadMainImage(
    supabase,
    mainImage, mainName
  );

  // =================================================
  // PRODUCT
  // =================================================

  const productId = await insertProduct(
    supabase,
    productData, creatingId
  );

  // =================================================
  // PRODUCT CATEGORIES
  // =================================================

  await attachProductCategories(
    supabase,
    productId,
    product.categories
  );

  // =================================================
  // MAIN IMAGE
  // =================================================

  const savedImages = [
    await insertMainImage(
      supabase,
      productId,
      publicUrl
    ),
  ];

  // =================================================
  // GALLERY IMAGES
  // =================================================

  savedImages.push(
    ...await uploadGalleryImages(
      supabase,
      productId,
      galleryImages, galleryNames
    )
  );

  // =================================================
  // CACHE
  // =================================================

  await finishWrite();
  revalidatePath("/admin/products");

  return {
    productId: String(productId),
    images: savedImages,
  };

}
