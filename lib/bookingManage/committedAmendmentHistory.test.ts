import test from "node:test";
import assert from "node:assert/strict";
import {committedAmendmentHistory} from "./committedAmendmentHistory.ts";
test("history contains only unique committed events in chronological order",()=>{
 assert.deepEqual(committedAmendmentHistory([
  {revision_id:"b",to_status:"committed",created_at:"2030-02-01",actor_user_id:"private"},
  {revision_id:"x",to_status:"rejected",created_at:"2030-01-01"},
  {revision_id:"a",to_status:"committed",created_at:"2030-01-01"},
  {revision_id:"b",to_status:"committed",created_at:"2030-02-01"},
  {revision_id:"bad",to_status:"committed",created_at:"invalid"}
 ]),[{revisionId:"a",committedAt:"2030-01-01"},{revisionId:"b",committedAt:"2030-02-01"}]);
});
