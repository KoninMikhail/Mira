/** The two core process roles. The model worker runs from its own image, not a ROLE. */
export type Role = 'api' | 'orchestrator';

export function parseRole(value: string | undefined): Role {
  const role = value?.trim();
  switch (role) {
    case 'api':
    case 'orchestrator': {
      return role;
    }
    case 'poller': {
      throw new Error(
        'ROLE=poller was removed: reviews start from webhooks (see MIRA_AUTO_WEBHOOK).',
      );
    }
    case 'worker': {
      throw new Error(
        'ROLE=worker was removed: use ROLE=orchestrator for the core process; the model worker runs from the worker image.',
      );
    }
    default: {
      throw new Error(`Unknown ROLE: ${value ?? ''} (expected api|orchestrator)`);
    }
  }
}
