import type { Metadata } from "next";

import { TermsPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "წესები და პირობები | Terms and Conditions | Blades.ge",
  description:
    "Blades.ge-ს წესები და პირობები. Terms and conditions for using Blades.ge.",
};

export default function TermsPage() {
  return <TermsPageContent />;
}
