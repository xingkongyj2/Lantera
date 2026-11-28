import type { RequestAuth } from "../request-auth.ts";
import { TEAM_READER, type VaultReader } from "../vault-store.ts";

export interface VaultReadersDeps {
  team?: boolean;
  personOf?(auth: Extract<RequestAuth, { kind: "session" }>): string;
}

export function createVaultReaders(_deps: VaultReadersDeps = {}) {
  return {
    turn(_threadId: string): VaultReader {
      return TEAM_READER;
    },
    viewer(auth: RequestAuth): VaultReader {
      return { person: null, team: auth.scopes.includes("admin") };
    },
  };
}

export type VaultReaders = ReturnType<typeof createVaultReaders>;
