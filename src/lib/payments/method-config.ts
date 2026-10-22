/**
 * What a payment-method configuration must look like before BSCJ will use it
 * for Checkout: **cards and card wallets only**, and nothing else.
 *
 * Why a configuration and not a list in code: Stripe's current API refuses
 * `payment_method_types` on a Checkout Session, and `excluded_payment_method_types`
 * is a blocklist that silently admits any method Stripe adds. A *configuration*
 * is an allowlist that the owner controls and Stripe evaluates, and this check
 * makes it fail closed: if anyone turns another method on in that configuration,
 * Checkout stops being offered until it is turned off again.
 *
 * Pure: it reads a configuration object (as returned by
 * `GET /v1/payment_method_configurations/{id}`) and returns what is wrong with
 * it. No network, no database.
 *
 * **Link is not accepted.** Link funds payments from a stored card *or a qualifying
 * bank account* (Stripe's own documentation), so "card plus Link" is not strictly a
 * card payment. It must be off. Apple Pay and Google Pay are card payments (the
 * wallet presents a card) and may be on or off.
 */

/** Methods that may be on. Everything else must be off. */
const MAY_BE_ON = new Set(["card", "apple_pay", "google_pay"]);

type Preference = { display_preference?: { value?: unknown } };

export function cardOnlyProblems(config: unknown): string[] {
  if (typeof config !== "object" || config === null) return ["the configuration could not be read"];
  const c = config as Record<string, unknown>;
  const problems: string[] = [];

  if (c.object !== "payment_method_configuration") problems.push("not a payment method configuration");
  if (c.livemode !== false) problems.push("not a test-mode configuration");
  if (c.active !== true) problems.push("the configuration is not active");

  const methods = Object.entries(c).filter(
    (entry): entry is [string, Preference] =>
      typeof entry[1] === "object" &&
      entry[1] !== null &&
      "display_preference" in (entry[1] as object),
  );

  const card = methods.find(([name]) => name === "card")?.[1];
  if (card?.display_preference?.value !== "on") problems.push("card is not on");

  // Link must be *seen* to be off: a configuration that does not mention it
  // cannot be shown to exclude it.
  const link = methods.find(([name]) => name === "link")?.[1];
  if (!link) problems.push("link is not described, so it cannot be shown to be off");

  for (const [name, method] of methods) {
    if (MAY_BE_ON.has(name)) continue;
    if (method.display_preference?.value !== "off") problems.push(`${name} is not off`);
  }
  return problems;
}
