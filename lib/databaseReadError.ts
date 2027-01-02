export function databaseReadMessage(error: {code?: string} | null | undefined, subject: string): string {
 if (error?.code === "42501") return `You do not have permission to load ${subject}. Contact your administrator.`;
 if (error?.code === "42P01" || error?.code === "PGRST205") return `${subject} is unavailable because its database table is missing. Contact your administrator.`;
 return `Could not load ${subject}. Please try again or contact your administrator.`;
}
