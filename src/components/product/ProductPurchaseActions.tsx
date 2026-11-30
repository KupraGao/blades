"use client";

import { useState } from "react";
import { Minus, Plus, ShoppingBag } from "lucide-react";

import { readAvailableStock } from "@/lib/products/sellable-stock";
import { useCart } from "@/context/CartContext";
import { useLanguage } from "@/context/LanguageContext";

import { AddToCartFloatFeedback } from "@/components/product/AddToCartFloatFeedback";
import ProductDetailsContent from "@/components/product/ProductDetailsContent";
import { useAddToCartFloatFeedback } from "@/components/product/use-add-to-cart-float-feedback";

type ProductPurchaseActionsProps = {
  product: any;
};

export default function ProductPurchaseActions({
  product,
}: ProductPurchaseActionsProps) {

  // =====================================
  // CART
  // =====================================

  const { addToCart, cartItems } = useCart();
  const { t } = useLanguage();
  const floatFeedback = useAddToCartFloatFeedback();

  // =====================================
  // QUANTITY
  // =====================================

  const [requestedQuantity, setRequestedQuantity] = useState(1);

  // =====================================
  // PRODUCT DATA
  // =====================================

  const stock = readAvailableStock(product);
  const inCart = cartItems.find((item) => item.id === product.id)?.quantity ?? 0;
  const remainingStock = Math.max(0, stock - inCart);
  const quantity = Math.min(requestedQuantity, remainingStock);
  const addLabel = stock <= 0
    ? t.addToCartOutOfStock
    : remainingStock === 0
      ? t.stockLimitReached
      : t.addToCart;

  // =====================================
  // DECREASE
  // =====================================

  function decrease() {
    if (quantity <= 1) return;

    setRequestedQuantity(quantity - 1);
  }

  // =====================================
  // INCREASE
  // =====================================

  function increase() {
    if (quantity >= remainingStock) return;

    setRequestedQuantity(quantity + 1);
  }

  // =====================================
  // ADD TO CART
  // =====================================

  function handleAddToCart() {
    let added = 0;
    while (added < quantity) {
      if (!addToCart(product).success) break;
      added += 1;
    }

    if (added > 0) floatFeedback.notifyAdded(added);
  }

  // =====================================
  // RENDER
  // =====================================

  return (
    <div className="mt-8 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-white/[0.04]">

      {/* ===================================== */}
      {/* QUANTITY */}
      {/* ===================================== */}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 p-5 dark:border-white/10">

        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">
            <ProductDetailsContent label="quantity" />
          </p>

          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {t.maxQuantity.replace("{count}", String(remainingStock))}
          </p>
        </div>

        <div className="flex items-center overflow-hidden rounded-xl border border-zinc-300 bg-white dark:border-white/10 dark:bg-black/30">

          {/* MINUS */}

          <button
            type="button"
            aria-label={t.decreaseQuantity}
            onClick={decrease}
            disabled={quantity <= 1}
            className="grid h-11 w-11 place-items-center transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10"
          >
            <Minus size={17} />
          </button>

          {/* QUANTITY */}

          <span className="grid h-11 min-w-12 place-items-center border-x border-zinc-300 px-3 text-sm font-bold dark:border-white/10">
            {quantity}
          </span>

          {/* PLUS */}

          <button
            type="button"
            aria-label={t.increaseQuantity}
            onClick={increase}
            disabled={quantity >= remainingStock}
            className="grid h-11 w-11 place-items-center transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10"
          >
            <Plus size={17} />
          </button>

        </div>

      </div>

      {/* ===================================== */}
      {/* ACTIONS */}
      {/* ===================================== */}

      <div className="flex gap-3 p-5">

        {/* ===================================== */}
        {/* ADD TO CART */}
        {/* ===================================== */}

        <div className="relative min-w-0 flex-1">
          <AddToCartFloatFeedback
            count={floatFeedback.count}
            visible={floatFeedback.visible}
            exiting={floatFeedback.exiting}
            className="bottom-full left-1/2 mb-2 -translate-x-1/2"
          />
          <button
            type="button"
            disabled={remainingStock === 0}
            onClick={handleAddToCart}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-orange px-5 py-4 font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ShoppingBag size={19} />

            {addLabel}
          </button>
        </div>

      </div>

    </div>
  );
}
