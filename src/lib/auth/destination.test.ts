import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { destinationFor } from "./destination";
import { APP_ROLES } from "./roles";

describe("where a signed-in person is sent", () => {
  test("each role to its own front page", () => {
    assert.deepEqual(APP_ROLES.map((role) => [role, destinationFor(role)]), [
      ["admin", "/admin"],
      ["engineer", "/engineer"],
      ["agent_owner", "/portal"],
      ["agent_member", "/portal"],
    ]);
  });

  test("back to the page they were heading for, when it is theirs", () => {
    assert.equal(destinationFor("admin", "/admin/jobs?view=today"), "/admin/jobs?view=today");
    assert.equal(destinationFor("admin", "/engineer"), "/engineer");
    assert.equal(destinationFor("engineer", "/engineer/jobs/abc"), "/engineer/jobs/abc");
    assert.equal(destinationFor("agent_member", "/portal/jobs"), "/portal/jobs");
  });

  test("never into somebody else's area", () => {
    assert.equal(destinationFor("engineer", "/admin/invoices"), "/engineer");
    assert.equal(destinationFor("engineer", "/portal"), "/engineer");
    assert.equal(destinationFor("agent_owner", "/admin"), "/portal");
    assert.equal(destinationFor("agent_owner", "/engineer"), "/portal");
    assert.equal(destinationFor("admin", "/portal"), "/admin");
    assert.equal(destinationFor("engineer", "/engineer/../admin"), "/engineer");
    assert.equal(destinationFor("engineer", "/engineering"), "/engineer");
  });

  test("never off this site, whatever the link says", () => {
    for (const next of ["https://evil.example/admin", "//evil.example/admin", "/\\evil.example/admin", "\\\\evil.example", "javascript:alert(1)", "admin", "", " /admin", ["/admin"], null, 7]) {
      assert.equal(destinationFor("admin", next), "/admin", String(next));
    }
  });

  test("never round in a circle to a sign-in page", () => {
    assert.equal(destinationFor("admin", "/admin/login?next=/admin/login"), "/admin");
    assert.equal(destinationFor("agent_owner", "/portal/login"), "/portal");
  });
});
