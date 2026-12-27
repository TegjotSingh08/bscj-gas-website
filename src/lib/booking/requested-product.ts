import { DEFAULT_PRODUCT_ID, isProductId, type ProductId } from "./products";

/**
 * Which service a link asked for.
 *
 * `/book` on its own opens on the £45 certificate, exactly as it always has:
 * that is the address printed on business cards. A link that names a service
 * opens on that service, so "Book a boiler service" no longer lands on a page
 * with the certificate selected.
 *
 * Only a known product id counts. Anything else is ignored rather than
 * reported, and this never decides a price: the server prices the booking from
 * its own registry whatever the address said.
 */
export function requestedProduct(search: string): ProductId {
  const asked = new URLSearchParams(search).get("product");
  return isProductId(asked) ? asked : DEFAULT_PRODUCT_ID;
}

/** The booking address for a service. The default keeps the bare `/book`. */
export function bookHref(productId: ProductId = DEFAULT_PRODUCT_ID): string {
  return productId === DEFAULT_PRODUCT_ID ? "/book" : `/book?product=${productId}`;
}
