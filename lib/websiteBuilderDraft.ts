import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";


const draftCookieName = "servonas_website_builder_draft";
const draftLifetimeSeconds = 60 * 60 * 24 * 14;

type DraftRow = {
  id: string;
  token_hash: string;
  business_id: string;
  source: string;
  acquisition_session_id: string | null;
  email: string | null;
  current_step: "business" | "style" | "preview" | "claimed" | "completed";
  claimed_by_user_id: string | null;
  claimed_at: string | null;
  expires_at: string;
  metadata: Record<string, unknown> | null;
};

export function createWebsiteBuilderDraftToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, tokenHash: hashWebsiteBuilderDraftToken(token) };
}

export function hashWebsiteBuilderDraftToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function setWebsiteBuilderDraftCookie(token: string) {
  const store = await cookies();
  store.set(draftCookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: draftLifetimeSeconds,
  });
}

export async function clearWebsiteBuilderDraftCookie() {
  const store = await cookies();
  store.delete(draftCookieName);
}

export async function getWebsiteBuilderDraftToken() {
  const store = await cookies();
  return store.get(draftCookieName)?.value ?? "";
}

export async function loadWebsiteBuilderDraftByToken(
  db: SupabaseClient,
  token: string,
) {
  if (!token) return null;
  const tokenHash = hashWebsiteBuilderDraftToken(token);
  const { data } = await db
    .from("website_builder_drafts")
    .select("id,token_hash,business_id,source,acquisition_session_id,email,current_step,claimed_by_user_id,claimed_at,expires_at,metadata")
    .eq("token_hash", tokenHash)
    .gt("expires_at", new Date().toISOString())
    .is("claimed_by_user_id", null)
    .maybeSingle<DraftRow>();
  return data ?? null;
}

export async function loadWebsiteBuilderDraftForBusinessSlug(
  db: SupabaseClient,
  businessSlug: string,
) {
  const token = await getWebsiteBuilderDraftToken();
  const draft = await loadWebsiteBuilderDraftByToken(db, token);
  if (!draft) return null;
  const { data: business } = await db
    .from("businesses")
    .select("id,slug")
    .eq("id", draft.business_id)
    .eq("slug", businessSlug)
    .eq("is_deleted", false)
    .maybeSingle<{ id: string; slug: string }>();
  if (!business) return null;
  return draft;
}

export async function claimWebsiteBuilderDraftForUser(
  db: SupabaseClient,
  userId: string,
) {
  if(await isSecureFoundationPaused())return null;
  const token = await getWebsiteBuilderDraftToken();
  if (!token) return null;
  // userId must come from Supabase getUser or a successful auth exchange.
  const {data,error} = await db.rpc("claim_website_builder_draft", {
    p_token_hash: hashWebsiteBuilderDraftToken(token), p_user_id: userId,
  });
  if (error) throw new Error("Website draft claim was denied or could not be saved.");
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  await clearWebsiteBuilderDraftCookie();
  return {businessId:row.business_id as string,businessSlug:row.business_slug as string,source:row.source as string};
}

export const websiteBuilderDraftTestUtils = {
  draftCookieName,
  hashWebsiteBuilderDraftToken,
};
