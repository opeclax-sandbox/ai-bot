import test from "node:test";
import assert from "node:assert/strict";
import { rightsRecordEligible } from "../functions/api/maccms.js";

const valid = {
  rights_status: "approved",
  rights_holder: "Verified rights holder",
  license_reference: "LIC-EXAMPLE-001",
  rights_evidence_url: "https://rights.example.test/evidence/1",
  performer_age_verified: 1,
  performer_consent_verified: 1,
  rights_expires_at: "2030-01-01T00:00:00.000Z",
  approved_by: "reviewer",
  approved_at: "2026-12-17T00:00:00.000Z",
};

test("rights gate rejects missing approval record", () => {
  assert.equal(rightsRecordEligible(null), false);
});

test("rights gate accepts only a complete, unexpired item-level record", () => {
  assert.equal(rightsRecordEligible(valid, Date.parse("2026-12-17T00:00:00.000Z")), true);
});

for (const [field, value] of [
  ["rights_status", "pending_review"],
  ["rights_holder", ""],
  ["license_reference", ""],
  ["rights_evidence_url", "http://insecure.example.test/evidence"],
  ["performer_age_verified", 0],
  ["performer_consent_verified", 0],
  ["approved_by", ""],
  ["approved_at", null],
  ["rights_expires_at", "2026-01-01T00:00:00.000Z"],
]) {
  test("rights gate rejects invalid " + field, () => {
    assert.equal(rightsRecordEligible({ ...valid, [field]: value }, Date.parse("2026-12-17T00:00:00.000Z")), false);
  });
}
