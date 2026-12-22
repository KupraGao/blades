import { en } from "@/dictionaries/en";
import { ka } from "@/dictionaries/ka";
import { getStoreAddress, STORE_CONTACT, type StorefrontLanguage } from "./contact";

export function withdrawalNotice(language: StorefrontLanguage, format: "paper" | "email" = "paper"): string {
  const t = language === "ka" ? ka : en;
  // The email already has a recipient. Only the paper copy needs a signature.
  const recipient = format === "paper" ? [
    t.withdrawalRecipientTitle,
    STORE_CONTACT.traderName[language],
    getStoreAddress(language),
    STORE_CONTACT.publicEmail,
    "",
  ] : [];
  const fields = [
    t.withdrawalOrderDate,
    t.withdrawalReceiptDate,
    t.withdrawalConsumerName,
    t.withdrawalConsumerAddress,
    ...(format === "paper" ? [t.withdrawalSignature] : []),
    t.withdrawalFormDate,
  ];

  return [
    ...recipient,
    t.withdrawalNoticeBody,
    "",
    ...fields.map((label) => `${label} __________`),
  ].join(format === "paper" ? "\n" : "\r\n");
}
