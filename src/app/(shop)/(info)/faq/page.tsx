import type { Metadata } from "next";

import { FaqPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "ხშირად დასმული კითხვები | FAQ | Blades.ge",
  description:
    "კითხვები შეკვეთებზე, გადახდაზე, თვითგატანასა და დაბრუნებაზე. Answers about orders, payment, pickup and returns.",
};

export default function FaqPage() {
  return <FaqPageContent />;
}
