import CheckoutPageContent from "@/components/checkout/CheckoutPageContent";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { isCheckoutPaymentSimulationEnabled } from "@/lib/payments/bog/checkout-payment-simulation";
import { createClient } from "@/lib/supabase/server";

function contactValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export default async function CheckoutPage() {
  const user = await getAuthUser();
  if (!user) return <CheckoutPageContent paymentSimulation={isCheckoutPaymentSimulationEnabled()} />;

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, phone")
    .eq("id", user.id)
    .maybeSingle();
  const contact = profile ?? user.user_metadata;

  return (
    <CheckoutPageContent
      paymentSimulation={isCheckoutPaymentSimulationEnabled()}
      initialContact={{
        fullName: contactValue(contact?.full_name),
        phone: contactValue(contact?.phone),
        email: contactValue(user.email),
        address: "",
      }}
    />
  );
}
