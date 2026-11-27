import type { Metadata } from "next";

import { PaymentMethodsPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "გადახდის მეთოდები | Payment Methods | Blades.ge",
  description:
    "ახალი შეკვეთის გადახდა ონლაინ ხდება. New orders are paid online.",
};

export default function PaymentMethodsPage() {
  return <PaymentMethodsPageContent />;
}
