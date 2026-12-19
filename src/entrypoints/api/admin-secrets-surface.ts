import type { RotatableKey, SecretPatch, SecretPresence } from '../../config/runtime-secrets.ts';

export interface AdminSecretsSurface {
  apply(patch: SecretPatch): Promise<RotatableKey[]>;
  status(): SecretPresence;
  reload(): Promise<RotatableKey[]>;
}
