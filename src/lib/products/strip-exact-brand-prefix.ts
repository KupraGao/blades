const BRAND_PREFIX_SEPARATOR = /^[\s\-–—:|/]/u;
const BRAND_PREFIX_SEPARATORS = /^[\s\-–—:|/]+/u;

export function stripExactBrandPrefix(
  title: string,
  brandName: string,
): string {
  const cleanTitle = title.trim();
  const cleanBrandName = brandName.trim();

  if (!cleanTitle || !cleanBrandName) {
    return cleanTitle;
  }

  if (
    cleanTitle.slice(0, cleanBrandName.length).toLowerCase() !==
    cleanBrandName.toLowerCase()
  ) {
    return cleanTitle;
  }

  const remainder = cleanTitle.slice(cleanBrandName.length);

  if (remainder && !BRAND_PREFIX_SEPARATOR.test(remainder)) {
    return cleanTitle;
  }

  return remainder.replace(BRAND_PREFIX_SEPARATORS, "").trim();
}
