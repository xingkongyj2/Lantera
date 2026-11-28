export const COMMUNITY_MAX_FILES = 200, COMMUNITY_MAX_BYTES = 4 * 1024 * 1024;

export interface CommunitySubmission {
  slug: string;
  files: Record<string, string | { base64: string }>;
}

export type CommunityResult =
  | { ok: true; link: string; prUrl: string }
  | { ok: false; reason: "sign_in" | "unavailable" | "failed"; message: string };

export function createCommunityPublisher(_options: { access?: () => null; notOffered?: () => boolean; selfHosted?: boolean; fetch?: typeof fetch; now?: () => number } = {}) {
  const availability = (): "sign_in" | "unavailable" | null => "unavailable";
  return {
    availability,
    async submit(_submission: CommunitySubmission): Promise<CommunityResult> {
      return { ok: false, reason: "unavailable", message: "Publishing isn't available here." };
    },
  };
}
export type CommunityPublisher = ReturnType<typeof createCommunityPublisher>;
