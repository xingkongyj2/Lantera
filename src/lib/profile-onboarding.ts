import { welcomeDue, type OnboardingStatus, type WelcomeViewer } from "./onboarding";

export interface OwnerProfileSnapshot {
  name?: string;
  email?: string;
  aboutMe?: string;
  avatarUrl?: string;
}

export type RequiredProfileField = "name" | "avatar";

/** Name and avatar are both required before the workspace opens without prompting. */
export function missingProfileFields(profile: OwnerProfileSnapshot | null | undefined): RequiredProfileField[] {
  const missing: RequiredProfileField[] = [];
  if (!profile?.name?.trim()) missing.push("name");
  if (!profile?.avatarUrl?.trim()) missing.push("avatar");
  return missing;
}

export function isProfileComplete(profile: OwnerProfileSnapshot | null | undefined): boolean {
  return missingProfileFields(profile).length === 0;
}

export function profileOnboardingDue(
  config: { profile?: OwnerProfileSnapshot; onboarding?: OnboardingStatus } | null | undefined,
  options: {
    viewer: WelcomeViewer | null;
    remoteClient: boolean;
    welcomeOpen: boolean;
  },
): boolean {
  const { viewer, remoteClient, welcomeOpen } = options;
  if (!viewer || !config) return false;
  if (remoteClient || viewer.cloudHome) return false;
  if (viewer.canSave === false) return false;
  if (viewer.hosted && viewer.canSave !== true) return false;
  if (welcomeOpen) return false;
  if (welcomeDue(config, {
    remoteClient,
    legacyDone: false,
    hosted: viewer.hosted,
    canSave: viewer.canSave,
    cloudHome: viewer.cloudHome,
  })) {
    return false;
  }
  return !isProfileComplete(config.profile);
}
