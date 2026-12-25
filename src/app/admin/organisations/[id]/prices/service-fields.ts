import { productList } from "@/lib/booking/products";
import { formatPence, penceToPounds } from "@/lib/invoices/model";
import { extraApplianceRule } from "@/lib/pricing/agreement-model";
import { listPricePence, type AgreementLine } from "@/lib/pricing/resolve";
import { coversEveryVolume } from "@/lib/pricing/tiers";
import type { ServiceField } from "./AgreementForm";

/** The form's services, holding only what this draft already says. */
export function serviceFields(lines: readonly AgreementLine[]): ServiceField[] {
  return productList.map((product) => {
    const mine = lines.filter((l) => l.productId === product.id);
    const single = mine.find((l) => coversEveryVolume({ minJobs: l.tierMinJobs, maxJobs: l.tierMaxJobs }));
    return {
      productId: product.id,
      name: product.name,
      listPrice: formatPence(listPricePence(product.id)),
      extraAppliances: extraApplianceRule(product.id),
      price: single ? penceToPounds(single.unitPricePence) : "",
      bands: single ? [] : mine.map((l) => ({ from: String(l.tierMinJobs), to: l.tierMaxJobs === null ? "" : String(l.tierMaxJobs), price: penceToPounds(l.unitPricePence) })),
    };
  });
}
