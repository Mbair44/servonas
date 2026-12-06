import assert from "node:assert/strict";
import test from "node:test";
import {formatPhoneInput,isValidPhoneInput,normalizePhoneForContract} from "../src/phone.ts";

test("formats US input while preserving partial edits and paste",()=>{
 assert.equal(formatPhoneInput("4805550123"),"(480) 555-0123");
 assert.equal(formatPhoneInput("+442071838750"),"+442071838750");
 assert.equal(formatPhoneInput("(480) 555-0123"),"(480) 555-0123");
});
test("normalizes phone values for existing contracts",()=>{
 assert.equal(normalizePhoneForContract("(480) 555-0123"),"+14805550123");
 assert.equal(normalizePhoneForContract("+44 20 7183 8750"),"+442071838750");
 assert.equal(isValidPhoneInput("(480) 555-0123"),true);
 assert.equal(isValidPhoneInput("123"),false);
});
