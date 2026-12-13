import assert from "node:assert/strict";
import test from "node:test";
import { applyGooglePlaceSelection, parseGoogleAddressComponents } from "../lib/googleAddressComponents.ts";

test("selected place replaces stale edited fields and preserves the verified place identity", () => {
  const selected = applyGooglePlaceSelection("place-123", parseGoogleAddressComponents([
    { long_name: "3058", short_name: "3058", types: ["street_number"] },
    { long_name: "East Austin Drive", short_name: "E Austin Dr", types: ["route"] },
    { long_name: "Gilbert", short_name: "Gilbert", types: ["locality"] },
    { long_name: "Arizona", short_name: "AZ", types: ["administrative_area_level_1"] },
    { long_name: "85296", short_name: "85296", types: ["postal_code"] },
    { long_name: "1234", short_name: "1234", types: ["postal_code_suffix"] },
    { long_name: "United States", short_name: "US", types: ["country"] },
  ]));
  assert.deepEqual(selected, {
    streetAddress: "3058 East Austin Drive", unit: "", city: "Gilbert", state: "AZ",
    postalCode: "85296-1234", country: "US", placeId: "place-123",
  });
});
