import type { Metadata } from "next";

import { ReturnsPageContent } from "@/components/info/info-page-content";

export const metadata: Metadata = {
  title: "დაბრუნება და თანხის ანაზღაურება | Returns & Refunds | Blades.ge",
  description:
    "დისტანციური ნასყიდობა, მაღაზიაში დაბრუნება და ნაკლიანი ნივთის უფლებები. Distance withdrawal, in-store returns and faulty goods.",
};

export default function ReturnsPage() {
  return <ReturnsPageContent />;
}
