"use client";

import { useLanguage } from "@/context/LanguageContext";

export default function DeleteProductButton({ disabled, onDelete }: {
  disabled: boolean;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  return (
    <button type="button" disabled={disabled} onClick={() => {
      if (window.confirm(t.deleteProductConfirm)) onDelete();
    }} className="whitespace-nowrap rounded-lg bg-red-500/20 px-2.5 py-2 text-sm text-red-400 transition hover:bg-red-500/30 disabled:opacity-50 sm:px-3">
      {t.delete}
    </button>
  );
}
