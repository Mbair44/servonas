import { isServonasPlatformAdmin } from "../platformAccess.ts";

type ProvisioningUser = Parameters<typeof isServonasPlatformAdmin>[0];

export async function canProvisionBusinessTwilioSubaccount(user: ProvisioningUser) {
  return isServonasPlatformAdmin(user);
}
