import type { Metadata } from "next";

import { WithdrawalFormContent } from "@/components/info/WithdrawalFormContent";

export const metadata: Metadata = {
  title: "ხელშეკრულებაზე უარის თქმის ფორმა | Withdrawal Form | Blades.ge",
  description:
    "დისტანციურ ხელშეკრულებაზე უარის თქმის დასაბეჭდი ფორმა. Printable notice of withdrawal from a distance contract.",
};

export default function WithdrawalPage() {
  return <WithdrawalFormContent />;
}
