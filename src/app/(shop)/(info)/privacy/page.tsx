import type { Metadata } from "next";

import { PrivacyPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "კონფიდენციალურობის პოლიტიკა | Privacy Policy | Blades.ge",
  description:
    "ინფორმაცია ანგარიშებისა და შეკვეთის მონაცემების შესახებ. Information about storefront account and order data.",
};

export default function PrivacyPage() {
  return <PrivacyPageContent />;
}
