"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";
import { deleteProduct } from "@/actions/products/delete-product";
import { deleteProductsBulk, type DeleteProductResult } from "@/actions/products/delete-products-bulk";
import ChangeCategoriesModal from "@/components/admin/products/list/ChangeCategoriesModal";
import ProductsTable from "@/components/admin/products/list/ProductsTable";
import { useLanguage } from "@/context/LanguageContext";

type ProductImage = {
  id: number;
  image_url: string;
  is_main: boolean;
};

type ProductCategory = {
  categories: {
    id: string;
    name_ka: string;
    name_en: string;
  } | null;
};

type Product = {
  id: string;
  title: string;
  knife_type: string | null;
  price: number;
  sale_price?: number | null;
  stock: number;
  product_images: ProductImage[];
  product_categories: ProductCategory[];
};

type Category = {
  id: string;
  name_ka: string;
  name_en: string;
};

type Props = {
  products: Product[];
  categories: Category[];
};

export default function ProductBulkTable({
  products,
  categories,
}: Props) {
  const { t } = useLanguage();
  const router = useRouter();
  const [result, setResult] = useState<DeleteProductResult | null>(null);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [isCategoriesModalOpen, setIsCategoriesModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  function toggleProduct(productId: string) {
    setSelectedProducts((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  }

  function toggleAll() {
    setSelectedProducts((prev) =>
      prev.length === products.length
        ? []
        : products.map((product) => product.id),
    );
  }

  function clearSelectedProducts() {
    setSelectedProducts([]);
  }

  async function removeProducts(ids: string[]) {
    if (loading || !ids.length) return;
    try {
      setLoading(true);
      setResult(null);
      const outcome = ids.length === 1 ? await deleteProduct(ids[0]) :
        await deleteProductsBulk({ productIds: ids });
      setResult(outcome);
      if (outcome === "productDeleted" || outcome === "productCleanupPending") {
        setSelectedProducts(previous => previous.filter(id => !ids.includes(id)));
        router.refresh();
      }
    } catch {
      setResult("productDeleteUnconfirmed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {result && <p role="status" className="mb-3">{t[result]}</p>}
      {selectedProducts.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3">

          <span className="text-sm text-zinc-300">
            {t.selectedCount.replace("{count}", String(selectedProducts.length))}
          </span>


          <div className="flex flex-wrap gap-2">

            <button
              type="button"
              onClick={() => setIsCategoriesModalOpen(true)}
              className="rounded-lg bg-zinc-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700"
            >
              {t.changeCategories}
            </button>


            <button
              type="button"
              onClick={() => { if (window.confirm(t.confirmSelectedDelete)) void removeProducts(selectedProducts); }}
              disabled={loading}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? t.deleting : t.deleteSelected}
            </button>

          </div>

        </div>
      )}


      <ProductsTable
        products={products}
        selectedProducts={selectedProducts}
        onToggleProduct={toggleProduct}
        onToggleAll={toggleAll}
        onDelete={id => void removeProducts([id])}
        deleting={loading}
      />


      <ChangeCategoriesModal
        open={isCategoriesModalOpen}
        onClose={() => setIsCategoriesModalOpen(false)}
        categories={categories}
        selectedProducts={selectedProducts}
        onSuccess={clearSelectedProducts}
      />

    </>
  );
}
