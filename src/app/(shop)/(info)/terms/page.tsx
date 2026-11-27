import type { Metadata } from "next";

import { TermsPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "წესები და პირობები | Terms & Conditions | Blades.ge",
  description:
    "მოვაჭრის მონაცემები, შეკვეთა, გადახდა და მომხმარებლის უფლებები. Trader information, orders, payment and consumer rights.",
};

export default function TermsPage() {
  return <TermsPageContent />;
}
