import type { Metadata } from "next";

import { PrivacyPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "უსაფრთხოების პოლიტიკა | Security Policy | Blades.ge",
  description:
    "პერსონალურ მონაცემთა დამუშავების, შენახვისა და კონფიდენციალურობის პოლიტიკა. Personal data processing, storage and confidentiality.",
};

export default function PrivacyPage() {
  return <PrivacyPageContent />;
}
