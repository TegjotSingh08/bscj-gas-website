import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  describeProfileGaps,
  EMPTY_ENGINEER_CERTIFICATE_PROFILE,
  installerFieldsFromProfile,
  isProfileEmpty,
  parseEngineerCertificateProfile,
  PROFILE_LIMITS,
  validateProfile,
  type EngineerCertificateProfile,
} from "./certificate-profile";

/**
 * What BSCJ holds about one engineer, and what it refuses to invent.
 *
 * Most of what matters here is about identifiers staying strings and about a
 * gap staying a gap.
 */

function profile(
  over: Partial<EngineerCertificateProfile> = {},
): EngineerCertificateProfile {
  return {
    ...EMPTY_ENGINEER_CERTIFICATE_PROFILE,
    addressLines: [],
    ...over,
  };
}

describe("identifiers are text and stay text", () => {
  test("a leading zero on a telephone number survives", () => {
    /*
      The failure this prevents is specific and bad: stored or parsed as a
      number, 07512851193 becomes 7512851193 and the certificate carries a
      telephone number nobody can ring.
    */
    const parsed = parseEngineerCertificateProfile({ phone: "07512851193" });
    assert.equal(parsed.phone, "07512851193");
    assert.equal(typeof parsed.phone, "string");
  });

  test("a registration with leading zeros is unchanged", () => {
    const parsed = parseEngineerCertificateProfile({
      gasSafeNumber: "007412",
      idCardNumber: "0060701",
    });
    assert.equal(parsed.gasSafeNumber, "007412");
    assert.equal(parsed.idCardNumber, "0060701");
  });

  test("spacing and punctuation inside an identifier are left alone", () => {
    /*
      Nothing here knows what a correct Gas Safe number looks like, so nothing
      here reformats one. What BSCJ types off the card is what prints.
    */
    const parsed = parseEngineerCertificateProfile({
      phone: "+44 7512 851193",
      gasSafeNumber: "632741",
    });
    assert.equal(parsed.phone, "+44 7512 851193");
    assert.equal(parsed.gasSafeNumber, "632741");
  });

  test("a number is not accepted as an identifier", () => {
    const parsed = parseEngineerCertificateProfile({
      phone: 7512851193,
      gasSafeNumber: 632741,
    });
    assert.equal(parsed.phone, null, "a number is not a telephone number");
    assert.equal(parsed.gasSafeNumber, null);
  });

  test("surrounding whitespace goes, inner spacing stays", () => {
    const parsed = parseEngineerCertificateProfile({
      companyName: "  Fixture Gas Ltd  ",
      postcode: " WV1 1AA ",
    });
    assert.equal(parsed.companyName, "Fixture Gas Ltd");
    assert.equal(parsed.postcode, "WV1 1AA");
  });

  test("a field of spaces is absent, not a value", () => {
    const parsed = parseEngineerCertificateProfile({
      companyName: "   ",
      phone: "",
    });
    assert.equal(parsed.companyName, null);
    assert.equal(parsed.phone, null);
  });
});

describe("the two Gas Safe numbers are different things", () => {
  test("they are separate fields and neither stands in for the other", () => {
    const parsed = parseEngineerCertificateProfile({
      gasSafeNumber: "632741",
      idCardNumber: "6070192",
    });
    assert.equal(parsed.gasSafeNumber, "632741");
    assert.equal(parsed.idCardNumber, "6070192");
  });

  test("a profile with only the business registration leaves the card blank", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({ gasSafeNumber: "632741" }),
      accountName: "Fixture Engineer",
    });
    assert.equal(fields.instGasSafeReg, "632741");
    assert.equal(
      fields.instIdCard,
      undefined,
      "the registration is not reused as a card number",
    );
  });

  test("a profile with only the card leaves the registration blank", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({ idCardNumber: "6070192" }),
      accountName: "Fixture Engineer",
    });
    assert.equal(fields.instIdCard, "6070192");
    assert.equal(fields.instGasSafeReg, undefined);
  });

  test("they land on different lines of the certificate", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({ gasSafeNumber: "632741", idCardNumber: "6070192" }),
      accountName: "Fixture Engineer",
    });
    assert.equal(fields.instGasSafeReg, "632741");
    assert.equal(fields.instIdCard, "6070192");
    assert.notEqual(fields.instGasSafeReg, fields.instIdCard);
  });
});

describe("what reaches the installer block", () => {
  test("a full profile fills every box", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({
        printName: "A. Fixture-Engineer",
        companyName: "Fixture Gas Ltd",
        addressLines: ["Unit 2, Fixture Estate", "Fixture Street"],
        postcode: "WV1 1AA",
        phone: "01900000000",
        gasSafeNumber: "111111",
        idCardNumber: "222222",
      }),
      accountName: "Account Name",
    });

    assert.deepEqual(fields, {
      instEngineer: "A. Fixture-Engineer",
      instCompany: "Fixture Gas Ltd",
      instAddress: "Unit 2, Fixture Estate\nFixture Street",
      instPostcode: "WV1 1AA",
      instTel: "01900000000",
      instGasSafeReg: "111111",
      instIdCard: "222222",
    });
  });

  test("the printed name falls back to the account name, and only that", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({ companyName: "Fixture Gas Ltd" }),
      accountName: "Account Name",
    });
    assert.equal(fields.instEngineer, "Account Name");
    assert.equal(fields.instPostcode, undefined, "nothing else falls back");
    assert.equal(fields.instTel, undefined);
  });

  test("a profile print name wins over the account name", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({ printName: "A. Fixture-Engineer" }),
      accountName: "Account Name",
    });
    assert.equal(fields.instEngineer, "A. Fixture-Engineer");
  });

  test("an absent value is omitted, never sent as an empty string", () => {
    /*
      The difference matters: an empty string is an instruction to clear the
      box, an omission leaves whatever the engineer has already typed.
    */
    const fields = installerFieldsFromProfile({
      profile: profile({ companyName: "Fixture Gas Ltd" }),
      accountName: null,
    });
    for (const value of Object.values(fields)) {
      assert.notEqual(value, "");
    }
    assert.equal("instPostcode" in fields, false);
  });

  test("no finding, date or signature can come from a profile", () => {
    const fields = installerFieldsFromProfile({
      profile: profile({
        printName: "A. Fixture-Engineer",
        companyName: "Fixture Gas Ltd",
        gasSafeNumber: "111111",
        idCardNumber: "222222",
      }),
      accountName: "Account Name",
    });
    for (const forbidden of [
      "certNo",
      "sigDate",
      "nextInspection",
      "coFitted",
      "app_1_location",
      "issuedPrintName",
      "receivedPrintName",
      "defects",
      "comments",
    ]) {
      assert.equal(forbidden in fields, false, `${forbidden} must not appear`);
    }
  });
});

describe("a gap stays a gap", () => {
  test("an empty profile is empty, and says so", () => {
    assert.equal(isProfileEmpty(profile()), true);
    assert.equal(isProfileEmpty(profile({ phone: "01900000000" })), false);
    assert.equal(isProfileEmpty(profile({ addressLines: ["X"] })), false);
  });

  test("every unfilled box is reported with something to act on", () => {
    const gaps = describeProfileGaps(profile());
    assert.deepEqual(
      gaps.map((gap) => gap.id).sort(),
      [
        "addressLines",
        "companyName",
        "gasSafeNumber",
        "idCardNumber",
        "phone",
        "postcode",
      ],
    );
    for (const gap of gaps) {
      assert.match(gap.reason, /office/i, "it says who to ask");
      assert.ok(gap.label.length > 0);
    }
  });

  test("the two Gas Safe gaps are told apart in the wording", () => {
    const gaps = describeProfileGaps(profile());
    const registration = gaps.find((g) => g.id === "gasSafeNumber");
    const card = gaps.find((g) => g.id === "idCardNumber");
    assert.ok(registration && card);
    assert.match(registration.label, /business/i);
    assert.match(card.label, /engineer/i);
    assert.notEqual(registration.label, card.label);
  });

  test("a complete profile reports nothing missing", () => {
    const gaps = describeProfileGaps(
      profile({
        companyName: "Fixture Gas Ltd",
        addressLines: ["Fixture Street"],
        postcode: "WV1 1AA",
        phone: "01900000000",
        gasSafeNumber: "111111",
        idCardNumber: "222222",
      }),
    );
    assert.deepEqual(gaps, []);
  });

  test("the printed name is not reported as a gap, because it falls back", () => {
    const gaps = describeProfileGaps(profile());
    assert.equal(
      gaps.some((gap) => gap.id === "printName"),
      false,
    );
  });
});

describe("what an administrator may save", () => {
  test("an empty profile is valid — not knowing yet is a real state", () => {
    assert.deepEqual(validateProfile(profile()), []);
  });

  test("a complete profile is valid", () => {
    assert.deepEqual(
      validateProfile(
        profile({
          printName: "A. Fixture-Engineer",
          companyName: "Fixture Gas Ltd",
          addressLines: ["Fixture Street"],
          postcode: "WV1 1AA",
          phone: "01900000000",
          gasSafeNumber: "111111",
          idCardNumber: "222222",
        }),
      ),
      [],
    );
  });

  test("an over-long value is refused rather than quietly truncated", () => {
    const problems = validateProfile(
      profile({ postcode: "W".repeat(PROFILE_LIMITS.postcode + 1) }),
    );
    assert.equal(problems.length, 1);
    assert.match(problems[0], /Postcode/);
  });

  test("too many address lines is refused", () => {
    const problems = validateProfile(
      profile({
        addressLines: Array.from(
          { length: PROFILE_LIMITS.addressLines + 1 },
          (_, i) => `Line ${i}`,
        ),
      }),
    );
    assert.match(problems[0], /lines/);
  });

  test("each over-long field is named, not just the first", () => {
    const problems = validateProfile(
      profile({
        phone: "0".repeat(PROFILE_LIMITS.phone + 1),
        gasSafeNumber: "1".repeat(PROFILE_LIMITS.gasSafeNumber + 1),
      }),
    );
    assert.equal(problems.length, 2);
  });
});

describe("reading whatever is in the column", () => {
  test("junk reads as an empty profile rather than throwing", () => {
    for (const junk of [null, undefined, "", 7, [], "profile"]) {
      const parsed = parseEngineerCertificateProfile(junk);
      assert.equal(isProfileEmpty(parsed), true);
      assert.deepEqual(parsed.addressLines, []);
    }
  });

  test("a non-array address reads as no address", () => {
    const parsed = parseEngineerCertificateProfile({
      addressLines: "Fixture Street",
    });
    assert.deepEqual(parsed.addressLines, []);
  });

  test("blank address lines are dropped", () => {
    const parsed = parseEngineerCertificateProfile({
      addressLines: ["Fixture Street", "   ", "", "Wolverhampton", 42],
    });
    assert.deepEqual(parsed.addressLines, ["Fixture Street", "Wolverhampton"]);
  });

  test("an unknown key cannot smuggle a value in", () => {
    const parsed = parseEngineerCertificateProfile({
      companyName: "Fixture Gas Ltd",
      instGasSafeReg: "999999",
      certNo: "TEST-NOT-VALID",
    });
    assert.deepEqual(Object.keys(parsed).sort(), [
      "addressLines",
      "companyName",
      "gasSafeNumber",
      "idCardNumber",
      "phone",
      "postcode",
      "printName",
    ]);
  });
});
