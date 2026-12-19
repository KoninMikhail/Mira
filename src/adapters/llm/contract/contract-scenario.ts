export type ContractScenario =
  | 'text-ok'
  | 'json-ok'
  | 'usage'
  | 'auth-401'
  | 'rate-limit-429'
  | 'server-500'
  | 'deadline'
  | 'pre-aborted'
  | 'secret-in-error';
