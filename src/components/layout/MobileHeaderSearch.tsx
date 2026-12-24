"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { headerCircleControlClassName } from "@/components/common/LanguageSwitcher";
import { useLanguage } from "@/context/LanguageContext";
import { ProductSearchFrame } from "./ProductSearchSuggestions";
import { useProductSearchSuggestions } from "./use-product-search-suggestions";
import { useStorefrontProductSearch } from "./use-storefront-product-search";

export function MobileHeaderSearch({ onActivate }: { onActivate: () => void }) {
  const { t } = useLanguage();
  const { value, setValue, submit } = useStorefrontProductSearch();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function dismiss() {
    setExpanded(false);
    setEditing(false);
  }

  // A search already in the URL should not open a second results list on load.
  const suggestions = useProductSearchSuggestions(editing ? value : "", dismiss);

  useEffect(() => {
    if (!expanded) return;
    inputRef.current?.focus();

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) dismiss();
    }

    const inline = window.matchMedia("(max-width: 458px), (min-width: 768px)");
    inline.addEventListener("change", dismiss);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      inline.removeEventListener("change", dismiss);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [expanded]);

  return (
    <div
      ref={rootRef}
      className="min-w-10 flex-1 lg:hidden"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          dismiss();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) {
          dismiss();
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`${headerCircleControlClassName} ml-auto max-[458px]:hidden md:hidden`}
        aria-label={t.search}
        aria-controls="mobile-header-search"
        aria-expanded={expanded}
        onClick={() => {
          if (expanded) return dismiss();
          onActivate();
          setExpanded(true);
        }}
      >
        {expanded ? <X size={18} /> : <Search size={18} />}
      </button>

      <div
        id="mobile-header-search"
        className={expanded
          ? "absolute inset-x-0 top-full bg-white px-4 pb-3 pt-2 shadow-md dark:bg-black sm:px-6"
          : "hidden max-[458px]:block md:block"}
      >
        <ProductSearchFrame
          className="relative max-[458px]:static [&_[role=listbox]]:max-h-[55dvh] [&_[role=listbox]]:overflow-y-auto max-[458px]:[&_[role=listbox]]:left-2 max-[458px]:[&_[role=listbox]]:right-14"
          listId={suggestions.listId}
          open={suggestions.open}
          loading={suggestions.loading}
          empty={suggestions.empty}
          suggestions={suggestions.suggestions}
          activeIndex={suggestions.activeIndex}
          seeAllHref={suggestions.seeAllHref}
          onClose={suggestions.close}
          onNavigate={dismiss}
        >
          <form
            className="flex h-10 overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-sm focus-within:border-brand-orange dark:border-white/20"
            onSubmit={(event) => {
              event.preventDefault();
              if (submit()) dismiss();
            }}
          >
            <input
              ref={inputRef}
              type="text"
              enterKeyHint="search"
              role="combobox"
              aria-label={t.search}
              aria-autocomplete="list"
              aria-expanded={suggestions.open}
              aria-controls={suggestions.open ? suggestions.listId : undefined}
              aria-activedescendant={
                suggestions.open && suggestions.activeIndex >= 0
                  ? `${suggestions.listId}-option-${suggestions.activeIndex}`
                  : undefined
              }
              value={value}
              onFocus={() => {
                onActivate();
                setEditing(true);
              }}
              onChange={(event) => {
                setEditing(true);
                setValue(event.target.value);
              }}
              onKeyDown={suggestions.onInputKeyDown}
              placeholder={t.search}
              className="min-w-0 flex-1 bg-white px-3 text-base text-black outline-none placeholder:text-zinc-500 [color-scheme:light] max-[374px]:px-1.5"
            />
            <button
              type="submit"
              aria-label={t.search}
              className="grid w-10 shrink-0 place-items-center bg-black text-white transition hover:text-orange-400"
            >
              <Search size={18} />
            </button>
          </form>
        </ProductSearchFrame>
      </div>
    </div>
  );
}
