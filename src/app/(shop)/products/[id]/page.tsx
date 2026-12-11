import { readAvailableStock } from "@/lib/products/sellable-stock";
import ProductGallery from "@/components/product/ProductGallery";
import { ProductPrice } from "@/components/product/ProductPrice";
import { getSingleProduct } from "@/actions/products/get-single-product";
import ProductDetailsContent from "@/components/product/ProductDetailsContent";
import ProductPurchaseActions from "@/components/product/ProductPurchaseActions";
import ProductNotFoundMessage from "@/components/product/ProductNotFoundMessage";
import ProductReviewEmbed from "@/components/product/ProductReviewEmbed";
import { StorefrontHeader } from "@/components/layout/StorefrontHeader";
import { getYoutubeEmbedInfo } from "@/lib/youtube/product-video-embed";
import { stripExactBrandPrefix } from "@/lib/products/strip-exact-brand-prefix";

export default async function ProductDetailsPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const { id } = await params;
  const product = await getSingleProduct(id);

  if (!product) {
    return (
      <>
        <StorefrontHeader />
        <main className="min-h-screen p-10">
          <ProductNotFoundMessage />
        </main>
      </>
    );
  }

  const reviewEmbed = product.review_link
    ? getYoutubeEmbedInfo(product.review_link)
    : null;
  const brandName =
    typeof product.brands?.name === "string" ? product.brands.name.trim() : "";
  const productName = stripExactBrandPrefix(
    typeof product.title === "string" ? product.title.trim() : "",
    brandName,
  );

  return (
    <>
      <StorefrontHeader />
      <main className="min-h-screen bg-zinc-50/50 px-4 py-8 dark:bg-black sm:px-6 md:py-12">
      <div className="mx-auto grid max-w-[1352px] gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">

        {/* ===================================== */}
        {/* LEFT SIDE */}
        {/* ===================================== */}
        <div>
          <ProductGallery
            title={product.title}
            images={product.product_images || []}
          />

          {/* ===================================== */}
          {/* VIDEO REVIEW */}
          {/* ===================================== */}
          {reviewEmbed && (
            <div className="mt-8">
              <h2 className="mb-4 text-2xl font-bold">
                <ProductDetailsContent label="videoReview" />
              </h2>

              <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                <ProductReviewEmbed
                  src={reviewEmbed.src}
                  isShorts={reviewEmbed.isShorts}
                  brandName={brandName}
                  productName={productName}
                />
              </div>
            </div>
          )}
        </div>

        {/* ===================================== */}
        {/* RIGHT SIDE */}
        {/* ===================================== */}
        <div className="lg:sticky lg:top-28 lg:self-start">

          {/* PRODUCT TITLE */}
          <h1 className="text-3xl font-bold leading-tight md:text-5xl">
            {product.title}
          </h1>

          {/* PRICE */}
          <div className="mt-5">
            <ProductPrice product={product} size="detail" />
          </div>

          {/* ===================================== */}
          {/* STOCK */}
          {/* ===================================== */}
          <div className="mt-4">
            {readAvailableStock(product) > 0 ? (
              <div className="inline-flex items-center rounded-full bg-green-500/10 px-4 py-2 text-sm font-medium text-green-500">
                <ProductDetailsContent label="inStock" /> • {readAvailableStock(product)}{" "}
                <ProductDetailsContent label="pieces" />
              </div>
            ) : (
              <div className="inline-flex items-center rounded-full bg-red-500/10 px-4 py-2 text-sm font-medium text-red-500">
                <ProductDetailsContent label="outOfStock" />
              </div>
            )}
          </div>

          {/* ===================================== */}
          {/* QUANTITY + ADD TO CART */}
          {/* ===================================== */}
          <ProductPurchaseActions product={product} />

          {/* ===================================== */}
          {/* DESCRIPTION */}
          {/* ===================================== */}
          <p className="mt-6 leading-7 text-gray-700 dark:text-gray-400">
            {product.description}
          </p>

          {/* ===================================== */}
          {/* SPECIFICATIONS */}
          {/* ===================================== */}
          <div className="mt-10 space-y-4">
            <h2 className="text-2xl font-bold">
              <ProductDetailsContent label="specifications" />
            </h2>

            <div className="grid gap-4">

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="overallLength" />
                </span>
                <span>{product.overall_length || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="bladeLength" />
                </span>
                <span>{product.blade_length || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="bladeThickness" />
                </span>
                <span>{product.blade_thickness || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="bladeSteel" />
                </span>
                <span>{product.blade_steel || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="handleMaterial" />
                </span>
                <span>{product.handle_material || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="lockingType" />
                </span>
                <span>{product.locking_type || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="weight" />
                </span>
                <span>{product.weight || "-"}</span>
              </div>

              <div className="flex justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <span className="font-medium">
                  <ProductDetailsContent label="knifeType" />
                </span>
                <span>{product.knife_type || "-"}</span>
              </div>

            </div>
          </div>
        </div>
      </div>
      </main>
    </>
  );
}