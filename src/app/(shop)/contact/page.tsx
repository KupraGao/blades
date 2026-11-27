import type { Metadata } from "next";

import { ContactPageContent } from "@/components/contact/ContactPageContent";
import { Header } from "@/components/layout/Header";
import { getAuthUser } from "@/lib/auth/get-auth-user";
import { getContactMailConfig } from "@/lib/storefront/contact-mail-config";

export const metadata: Metadata = {
  title: "კონტაქტი | Contact | Blades.ge",
  description:
    "მაღაზიის მისამართი, სამუშაო საათები და საკონტაქტო ინფორმაცია. Store address, opening hours and contact information.",
};

export default async function ContactPage() {
  const user = await getAuthUser();

  return (
    <>
      <Header
        categories={[]}
        accountHref={user ? "/account" : "/account/login"}
      />

      <main className="section-pad">
        <div className="container-page">
          <ContactPageContent directMailAvailable={Boolean(getContactMailConfig())} />
        </div>
      </main>
    </>
  );
}
