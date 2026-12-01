"use client";

import { Facebook, Instagram } from "lucide-react";

function TikTokIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.9 2.9 0 1 1-2-2.75V9.4a6.34 6.34 0 1 0 5.45 6.27V8.74a8.16 8.16 0 0 0 4.77 1.52V6.81a4.85 4.85 0 0 1-1-.12Z" />
    </svg>
  );
}

export function FeatureStrip() {
  const socials = [
    {
      icon: Facebook,
      title: "Facebook",
      href: "https://www.facebook.com/blades.ge",
      color: "text-[#1877F2]",
      background: "bg-[#1877F2]/10",
    },
    {
      icon: Instagram,
      title: "Instagram",
      href: "https://www.instagram.com/blades.ge/",
      color: "text-[#E1306C]",
      background: "bg-[#E1306C]/10",
    },
    {
      icon: TikTokIcon,
      title: "TikTok",
      href: "https://www.tiktok.com/@blades.ge",
      color: "text-zinc-900 dark:text-white",
      background: "bg-zinc-900/10 dark:bg-white/10",
    },
  ];

  return (
    <section className="border-b border-zinc-200 dark:border-white/10 dark:bg-black/30">
      <div className="container-page grid gap-4 py-6 md:grid-cols-3">
        {socials.map((social) => {
          const Icon = social.icon;

          return (
            <a
              key={social.title}
              href={social.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 rounded-xl border border-zinc-200 bg-white p-5 transition-colors hover:border-brand-gold dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-brand-gold"
            >
              <div
                className={`grid h-12 w-12 shrink-0 place-items-center rounded-lg ${social.background} ${social.color}`}
              >
                <Icon size={24} />
              </div>

              <h3 className="font-bold text-zinc-900 dark:text-white">
                {social.title}
              </h3>
            </a>
          );
        })}
      </div>
    </section>
  );
}