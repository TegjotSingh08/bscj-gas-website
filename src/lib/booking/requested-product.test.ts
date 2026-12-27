import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { PRODUCT_IDS } from "./products";
import { bookHref, requestedProduct } from "./requested-product";

describe("which service a booking link opens on", () => {
  test("the printed /book address opens on the certificate, tagged or not", () => {
    assert.equal(bookHref(), "/book");
    assert.equal(bookHref("cp12"), "/book");
    for (const search of ["", "?src=qr", "?product=cp12&src=qr"]) {
      assert.equal(requestedProduct(search), "cp12", search);
    }
  });

  test("every service link opens on the service it names", () => {
    for (const id of PRODUCT_IDS) {
      const { search } = new URL(bookHref(id), "https://example.invalid");
      assert.equal(requestedProduct(search), id);
    }
  });

  test("an unknown or tampered value falls back, and cannot carry a price", () => {
    for (const search of [
      "?product=",
      "?product=nonsense",
      "?product=__proto__",
      "?product=constructor",
      "?product=CP12",
      "?price=1",
    ]) {
      assert.equal(requestedProduct(search), "cp12", search);
    }
  });
});
