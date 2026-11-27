"use client";

import { useLanguage } from "@/context/LanguageContext";
import type { PaymentMethod } from "@/lib/orders/payment-rules";
import type { FulfillmentMethod } from "@/lib/orders/validate-order";

type Props = {
  fulfillmentMethod: FulfillmentMethod;
  paymentMethod: PaymentMethod;
};

export default function PaymentMethodSelector({
  fulfillmentMethod,
  paymentMethod,
}: Props) {
  const { t } = useLanguage();
  const historicalPickup = paymentMethod === "pay_at_pickup";

  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">
        {t.paymentMethodLabel}
      </p>
      <p className="text-sm font-medium">
        {historicalPickup ? t.paymentMethodPayAtPickup : t.paymentMethodOnline}
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400" role="status">
        {historicalPickup
          ? t.paymentHistoricalPickupReplay
          : fulfillmentMethod === "pickup"
            ? t.paymentPickupOptionsHint
            : t.paymentDeliveryOnlineOnly}
      </p>
    </div>
  );
}
