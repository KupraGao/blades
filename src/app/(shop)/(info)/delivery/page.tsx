import type { Metadata } from "next";

import { DeliveryPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "მიტანა და თვითგატანა | Delivery & Pickup | Blades.ge",
  description:
    "მიტანის მიმდინარე ხელმისაწვდომობა და მაღაზიიდან თვითგატანის პირობები. Current delivery availability and store pickup options.",
};

export default function DeliveryPage() {
  return <DeliveryPageContent />;
}
