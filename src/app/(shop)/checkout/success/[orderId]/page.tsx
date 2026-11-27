import { getCheckoutSuccessOrder } from "@/actions/orders/get-checkout-success-order";
import CheckoutSuccessContent from "@/components/checkout/CheckoutSuccessContent";

type Props = {
  params: Promise<{
    orderId: string;
  }>;
};

export default async function CheckoutSuccessPage({
  params,
}: Props) {
  const { orderId } = await params;
  const result = await getCheckoutSuccessOrder(orderId);

  return (
    <CheckoutSuccessContent
      order={result?.order ?? null}
      orderId={orderId}
      isAuthenticated={result?.isAuthenticated ?? false}
      canClaim={result?.canClaim ?? false}
      isOwnedByCurrentUser={result?.isOwnedByCurrentUser ?? false}
    />
  );
}
