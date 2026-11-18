/** Stand-in for `next/navigation` when server actions run outside Next: a redirect or notFound ends the action by throwing, as in Next. */
export function redirect(url) {
  throw new Error(`NEXT_REDIRECT ${url}`);
}
export function notFound() {
  throw new Error("NEXT_NOT_FOUND");
}
