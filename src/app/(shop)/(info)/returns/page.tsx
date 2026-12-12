import type { Metadata } from "next";

import { ReturnsPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "ნივთის შეძენის, მიწოდებისა და დაბრუნების წესი | Blades.ge",
  description:
    "შეძენა, მიწოდება და დაბრუნება Blades.ge-ზე. Purchase, delivery and return rules.",
};

export default function ReturnsPage() {
  return <ReturnsPageContent />;
}
