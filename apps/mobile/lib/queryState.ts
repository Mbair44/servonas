type MobileQueryClient = {
  clear: () => void;
  invalidateQueries: (filters: { queryKey: readonly unknown[] }) => Promise<unknown>;
  removeQueries: (filters: { queryKey: readonly unknown[] }) => void;
};

export const mobileMeQueryKey = (userId?: string) => ["me", userId] as const;
export const tenantQueryKey = (userId: string, businessId: string, resource: string, resourceId?: string) =>
  ["tenant", userId, businessId, resource, resourceId] as const;

export function clearForAccountChange(client: Pick<MobileQueryClient, "clear">) {
  client.clear();
}

export function clearForWorkspaceChange(client: Pick<MobileQueryClient, "removeQueries">) {
  // Tenant-scoped data must never survive a workspace switch.
  client.removeQueries({ queryKey: ["tenant"] });
}

export const clearForExperienceChange = clearForWorkspaceChange;

export async function refreshAuthorizedWorkspaces(client: Pick<MobileQueryClient, "invalidateQueries">, userId: string) {
  await client.invalidateQueries({ queryKey: mobileMeQueryKey(userId) });
}

// Remove customer content immediately when the server rejects access.
export function clearCustomerMessaging(client: Pick<import("@tanstack/react-query").QueryClient,"removeQueries">, userId:string, businessId:string) {
  const resources=new Set(["conversations","conversation","message-bookings","message-customer-search"]);
  client.removeQueries({predicate:q=>q.queryKey[0]==="tenant"&&q.queryKey[1]===userId&&q.queryKey[2]===businessId&&resources.has(String(q.queryKey[3]))});
}
export function isAccessDenied(error:unknown) {
  const status=(error as {status?:number}|null)?.status;
  return status===401||status===403;
}
